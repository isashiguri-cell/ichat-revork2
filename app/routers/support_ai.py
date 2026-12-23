"""ИИ-агент iChat AI, Служба поддержки с ИИ-оператором и Реферальная система (iChat 3.0)."""
import os
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..deps import active_user, current_user
from ..ratelimit import limits
from ..realtime import manager

router = APIRouter(prefix="/api", tags=["support_ai"])

AI_API_KEY = os.environ.get("OPENAI_API_KEY", "").strip() or os.environ.get("AI_API_KEY", "").strip()
AI_BASE_URL = os.environ.get("AI_BASE_URL", "https://openai.com").strip().rstrip("/")
AI_MODEL = os.environ.get("AI_MODEL", "gpt-4o-mini").strip()

SYSTEM_PROMPT = (
    "Ты — официальный ИИ-агент мессенджера iChat 3.0. Отвечай кратко, дружелюбно и по делу на русском языке. "
    "Знания о iChat: есть Главный канал iChat Official, создание каналов и групп с @ссылками, видеокружочки, "
    "голосовые сообщения, опросы, истории на 24 часа, подарки на профиль, обложки профиля, 4-значный PIN-код, "
    "подписка iChat Premium (градиентные ники, стикерпаки, GIF-аватарки, режим Невидимка, активация промокодом в Профиле). "
    "Если пользователь просит позвать человека/админа или вопрос касается оплаты/разбана — подскажи нажать кнопку «Позвать оператора»."
)

class AiAskIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    history: list[dict] = Field(default_factory=list, max_length=12)

class TicketCreateIn(BaseModel):
    category: str = Field("general", max_length=40)
    subject: str = Field(min_length=1, max_length=120)
    text: str = Field(min_length=1, max_length=2000)

class TicketReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)

def _local_smart_reply(text: str) -> str:
    q = text.lower()
    if any(w in q for w in ("премиум", "premium", "промокод", "подписк")):
        return (
            "iChat Premium открывает градиентные ники, статус-эмодзи, свой стикерпак, GIF-аватарки, "
            "эксклюзивные темы и режим «Невидимка».\n\n"
            "Активировать промокод можно в разделе Профиль -> iChat Premium в самом низу окна."
        )
    if any(w in q for w in ("кружоч", "видео", "камер", "гс", "голосов")):
        return (
            "Чтобы записать видеокружочек или голосовое, нажмите на иконку микрофона справа от поля ввода "
            "(короткое нажатие меняет режим ГС / Кружочек), а затем зажмите её для записи."
        )
    if any(w in q for w in ("канал", "групп", "опрос")):
        return (
            "Создать свой канал или группу можно через иконку карандаша вверху списка чатов. "
            "Опросы создаются через кнопку скрепки внутри любого чата или канала."
        )
    if any(w in q for w in ("пин", "pin", "парол", "защит")):
        return "Установить 4-значный код-пароль на вход можно во вкладке Дизайн и Защита -> Настроить PIN."
    if any(w in q for w in ("бан", "замороз", "админ", "человек", "оператор")):
        return (
            "Вопросы по блокировкам, оплате и сложным техническим сбоям решает главный администратор @ichat. "
            "Нажмите кнопку «Позвать оператора», и ваше обращение сразу передадут создателю."
        )
    return (
        "Привет! Я ИИ-агент iChat 3.0.\n"
        "Я могу помочь с настройкой профиля, каналов, опросов, кружочков, PIN-кода и iChat Premium, "
        "а также придумать текст или пост. Опишите ваш вопрос подробнее!"
    )

async def generate_ai_response(prompt: str, history: list[dict] | None = None) -> str:
    if not AI_API_KEY:
        return _local_smart_reply(prompt)
    msgs = [{"role": "system", "content": SYSTEM_PROMPT}]
    for h in (history or [])[-8:]:
        role = h.get("role")
        content = str(h.get("content", ""))[:1000]
        if role in ("user", "assistant") and content:
            msgs.append({"role": role, "content": content})
    msgs.append({"role": "user", "content": prompt})
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(
                f"{AI_BASE_URL}/chat/completions",
                headers={"Authorization": f"Bearer {AI_API_KEY}"},
                json={"model": AI_MODEL, "messages": msgs, "max_tokens": 500, "temperature": 0.7},
            )
        if res.status_code == 200:
            data = res.json()
            reply = data["choices"][0]["message"]["content"].strip()
            if reply:
                return reply
    except Exception:
        pass
    return _local_smart_reply(prompt)
@router.post("/ai/chat")
async def ask_local_ai(data: AiAskIn, user: dict = Depends(active_user)):
    if not limits.allow(f"ai:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком много запросов к ИИ, подождите минуту")
    reply = await generate_ai_response(data.prompt, data.history)
    return {"reply": reply}

@router.get("/support/tickets")
async def list_support_tickets(user: dict = Depends(current_user)):
    is_admin = user["role"] == "admin" or user["username"].lower() == "ichat"
    if is_admin:
        rows = await db.pool.fetch(
            """SELECT t.*, u.username, u.display_name, u.avatar_url
               FROM support_tickets t JOIN users u ON u.id = t.user_id
               ORDER BY (t.status = 'human') DESC, (t.status = 'ai') DESC, t.updated_at DESC LIMIT 100"""
        )
    else:
        rows = await db.pool.fetch(
            """SELECT t.*, $2::text AS username, $3::text AS display_name, ''::text AS avatar_url
               FROM support_tickets t WHERE t.user_id = $1
               ORDER BY t.updated_at DESC LIMIT 30""",
            user["id"], user["username"], user["display_name"],
        )
    return [dict(r) for r in rows]

@router.post("/support/tickets")
async def create_support_ticket(data: TicketCreateIn, user: dict = Depends(active_user)):
    if not limits.allow(f"ticket:{user['id']}", 5, 300):
        raise HTTPException(429, "Нельзя создавать больше 5 обращений за 5 минут")
    ai_answer = await generate_ai_response(f"[{data.category}] {data.subject}: {data.text}")
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            tid = await conn.fetchval(
                """INSERT INTO support_tickets (user_id, category, subject, status)
                   VALUES ($1, $2, $3, 'ai') RETURNING id""",
                user["id"], data.category.strip(), data.subject.strip(),
            )
            await conn.execute(
                """INSERT INTO support_messages (ticket_id, sender_type, sender_name, text)
                   VALUES ($1, 'user', $2, $3)""",
                tid, user["display_name"], data.text.strip(),
            )
            await conn.execute(
                """INSERT INTO support_messages (ticket_id, sender_type, sender_name, text)
                   VALUES ($1, 'ai', 'iChat AI Support', $2)""",
                tid, ai_answer,
            )
    return {"id": tid, "status": "ai"}

@router.get("/support/tickets/{ticket_id}")
async def get_ticket_details(ticket_id: int, user: dict = Depends(current_user)):
    t = await db.pool.fetchrow(
        """SELECT t.*, u.username, u.display_name
           FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = $1""",
        ticket_id,
    )
    if not t:
        raise HTTPException(404, "Обращение не найдено")
    is_admin = user["role"] == "admin" or user["username"].lower() == "ichat"
    if not is_admin and t["user_id"] != user["id"]:
        raise HTTPException(403, "Нет доступа")
    msgs = await db.pool.fetch(
        "SELECT id, sender_type, sender_name, text, created_at FROM support_messages WHERE ticket_id = $1 ORDER BY id ASC",
        ticket_id,
    )
    return {"ticket": dict(t), "messages": [dict(m) for m in msgs]}

@router.post("/support/tickets/{ticket_id}/reply")
async def reply_ticket(ticket_id: int, data: TicketReplyIn, user: dict = Depends(active_user)):
    t = await db.pool.fetchrow("SELECT * FROM support_tickets WHERE id = $1", ticket_id)
    if not t:
        raise HTTPException(404, "Обращение не найдено")
    is_admin = user["role"] == "admin" or user["username"].lower() == "ichat"
    if not is_admin and t["user_id"] != user["id"]:
        raise HTTPException(403, "Нет доступа")

    sender_type = "admin" if is_admin else "user"
    sender_name = "Поддержка iChat" if is_admin else user["display_name"]
    await db.pool.execute(
        """INSERT INTO support_messages (ticket_id, sender_type, sender_name, text)
           VALUES ($1, $2, $3, $4)""",
        ticket_id, sender_type, sender_name, data.text.strip(),
    )
    await db.pool.execute("UPDATE support_tickets SET updated_at = now() WHERE id = $1", ticket_id)

    if is_admin:
        await manager.send_users([t["user_id"]], {"type": "support_updated", "ticket_id": ticket_id})
    elif t["status"] == "ai":
        ai_answer = await generate_ai_response(data.text.strip())
        await db.pool.execute(
            """INSERT INTO support_messages (ticket_id, sender_type, sender_name, text)
               VALUES ($1, 'ai', 'iChat AI Support', $2)""",
            ticket_id, ai_answer,
        )
    return {"status": "ok"}

@router.post("/support/tickets/{ticket_id}/escalate")
async def escalate_ticket_to_human(ticket_id: int, user: dict = Depends(active_user)):
    t = await db.pool.fetchrow("SELECT * FROM support_tickets WHERE id = $1", ticket_id)
    if not t or t["user_id"] != user["id"]:
        raise HTTPException(404, "Обращение не найдено")
    await db.pool.execute("UPDATE support_tickets SET status = 'human', updated_at = now() WHERE id = $1", ticket_id)
    await db.pool.execute(
        """INSERT INTO support_messages (ticket_id, sender_type, sender_name, text)
           VALUES ($1, 'system', 'Система', 'Обращение передано живому оператору (@ichat). Ожидайте ответа.')""",
        ticket_id,
    )
    admin_row = await db.pool.fetchrow("SELECT id FROM users WHERE lower(username) = 'ichat'")
    if admin_row:
        await manager.send_users([admin_row["id"]], {"type": "support_updated", "ticket_id": ticket_id})
    return {"status": "human"}

@router.post("/support/tickets/{ticket_id}/close")
async def close_support_ticket(ticket_id: int, user: dict = Depends(active_user)):
    t = await db.pool.fetchrow("SELECT * FROM support_tickets WHERE id = $1", ticket_id)
    if not t:
        raise HTTPException(404, "Обращение не найдено")
    is_admin = user["role"] == "admin" or user["username"].lower() == "ichat"
    if not is_admin and t["user_id"] != user["id"]:
        raise HTTPException(403, "Нет доступа")
    await db.pool.execute("UPDATE support_tickets SET status = 'closed', updated_at = now() WHERE id = $1", ticket_id)
    return {"status": "closed"}

@router.get("/referrals/me")
async def my_referrals_stats(user: dict = Depends(current_user)):
    cnt = await db.pool.fetchval("SELECT count(*)::int FROM users WHERE referred_by = $1", user["id"])
    return {"count": cnt or 0, "bonus_days_per_friend": 3}
