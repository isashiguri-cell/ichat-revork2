"""Профиль пользователя (как в Telegram), вечные аватарки/обложки в БД, промокоды и подарки."""
import base64
import re

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from .. import db, storage
from ..chat_utils import fanout, fetch_message
from ..deps import active_user, check_is_premium, current_user
from ..ratelimit import limits
from ..realtime import manager

router = APIRouter(prefix="/api", tags=["users"])

USERNAME_RE = re.compile(r"^[a-z0-9_]{3,24}$")
ALLOWED_COLORS = {"", "gold", "cyber", "emerald", "ruby"}
ALLOWED_EMOJIS = {"", "👑", "💎", "🔥", "🚀", "⚡", "🎄", "✨", "❄️", "😎", "💯"}

GIFT_CATALOG = {
    "🎄": ("Новогодняя ёлка", False),
    "🧸": ("Плюшевый мишка", False),
    "🎂": ("Праздничный торт", False),
    "🌹": ("Алая роза", False),
    "👑": ("Золотая корона", True),
    "💎": ("Бриллиант iChat", True),
    "🚀": ("Звёздная ракета", True),
    "🏆": ("Кубок легенды", True),
}

def _format_user(row) -> dict:
    item = dict(row)
    item.pop("password_hash", None)
    is_super = (item.get("username") or "").lower() == "ichat"
    is_prem = check_is_premium(item) or is_super
    item["role"] = "admin" if is_super else item.get("role", "user")
    item["verified"] = bool(item.get("verified")) or is_super
    item["is_premium"] = is_prem
    item["name_color"] = item.get("name_color", "") if is_prem else ""
    item["status_emoji"] = item.get("status_emoji", "") if is_prem else ""
    item["stealth_mode"] = bool(item.get("stealth_mode", False)) if is_prem else False
    item["bio"] = item.get("bio") or ""
    item["birthday"] = item.get("birthday") or ""
    item["profile_cover"] = item.get("profile_cover") or ""
    return item

class ProfileIn(BaseModel):
    display_name: str | None = Field(None, max_length=40)
    username: str | None = Field(None, max_length=24)
    name_color: str | None = Field(None, max_length=16)
    status_emoji: str | None = Field(None, max_length=16)
    stealth_mode: bool | None = None
    bio: str | None = Field(None, max_length=140)
    birthday: str | None = Field(None, max_length=20)
    profile_cover: str | None = Field(None, max_length=600000)

class PromoRedeemIn(BaseModel):
    code: str = Field(min_length=1, max_length=32)

class PremiumNotifyIn(BaseModel):
    plan: str = Field(max_length=80)

class GiftIn(BaseModel):
    emoji: str = Field(max_length=16)
    comment: str = Field("", max_length=120)

@router.get("/me")
async def get_me(user: dict = Depends(current_user)):
    row = await db.pool.fetchrow("SELECT * FROM users WHERE id = $1", user["id"])
    return _format_user(row) if row else user

@router.patch("/me")
async def update_me(data: ProfileIn, user: dict = Depends(active_user)):
    is_prem = check_is_premium(user)
    display = user["display_name"]
    username = user["username"]
    name_color = user.get("name_color", "")
    status_emoji = user.get("status_emoji", "")
    stealth_mode = bool(user.get("stealth_mode", False))
    bio = user.get("bio", "")
    birthday = user.get("birthday", "")
    profile_cover = user.get("profile_cover", "")

    if data.display_name is not None:
        display = data.display_name.strip()
        if not display:
            raise HTTPException(400, "Имя не может быть пустым")

    if data.username is not None:
        username = data.username.strip().lower().lstrip("@")
        if not USERNAME_RE.fullmatch(username):
            raise HTTPException(400, "Юзернейм: 3-24 символа (a-z, 0-9, _)")

    if data.name_color is not None:
        if not is_prem and data.name_color != "":
            raise HTTPException(403, "Градиентный ник доступен только с iChat Premium")
        if data.name_color not in ALLOWED_COLORS:
            raise HTTPException(400, "Недопустимый цвет ника")
        name_color = data.name_color

    if data.status_emoji is not None:
        if not is_prem and data.status_emoji != "":
            raise HTTPException(403, "Статус-эмодзи доступен только с iChat Premium")
        if data.status_emoji not in ALLOWED_EMOJIS:
            raise HTTPException(400, "Недопустимый статус-эмодзи")
        status_emoji = data.status_emoji

    if data.stealth_mode is not None:
        if not is_prem and data.stealth_mode:
            raise HTTPException(403, "Режим «Невидимка» доступен только с iChat Premium")
        stealth_mode = data.stealth_mode

    if data.bio is not None:
        bio = data.bio.strip()

    if data.birthday is not None:
        birthday = data.birthday.strip()

    if data.profile_cover is not None:
        profile_cover = data.profile_cover.strip()

    try:
        row = await db.pool.fetchrow(
            """UPDATE users
               SET display_name = $2, username = $3, name_color = $4, status_emoji = $5,
                   stealth_mode = $6, bio = $7, birthday = $8, profile_cover = $9
               WHERE id = $1
               RETURNING *""",
            user["id"], display, username, name_color, status_emoji, stealth_mode, bio, birthday, profile_cover,
        )
    except Exception as exc:
        if "unique" in str(exc).lower():
            raise HTTPException(409, "Этот юзернейм уже занят")
        raise
    return _format_user(row)

@router.post("/me/avatar")
async def upload_avatar(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"ava:{user['id']}", 10, 60):
        raise HTTPException(429, "Слишком частая смена аватара")
    is_prem = check_is_premium(user)
    is_gif = file.content_type == "image/gif" or (file.filename or "").lower().endswith(".gif")
    if is_gif and not is_prem:
        raise HTTPException(403, "Анимированные GIF-аватарки доступны только с iChat Premium")

    raw = await file.read(1024 * 1024 + 1)
    if not raw:
        raise HTTPException(400, "Пустой файл")
    max_ava_bytes = 900 * 1024 if is_gif else 350 * 1024
    if len(raw) > max_ava_bytes:
        raise HTTPException(413, f"Слишком большой файл аватара (максимум {max_ava_bytes // 1024} КБ)")

    mime = "image/gif" if is_gif else (file.content_type if (file.content_type or "").startswith("image/") else "image/jpeg")
    b64 = base64.b64encode(raw).decode("ascii")
    data_url = f"data:{mime};base64,{b64}"

    old = await db.pool.fetchval("SELECT avatar_url FROM users WHERE id = $1", user["id"])
    row = await db.pool.fetchrow("UPDATE users SET avatar_url = $2 WHERE id = $1 RETURNING *", user["id"], data_url)
    if old and old.startswith("/"):
        await storage.delete_file(old)
    return _format_user(row)

@router.get("/users/search")
async def search_users(q: str = "", user: dict = Depends(current_user)):
    query = q.strip().lstrip("@").lower()[:64]
    if not query:
        return []
    pattern = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = await db.pool.fetch(
        """SELECT id, username, display_name, avatar_url, COALESCE(verified, FALSE) AS verified,
                  premium_until, COALESCE(name_color, '') AS name_color, COALESCE(status_emoji, '') AS status_emoji
           FROM users WHERE status <> 'banned' AND id <> $2
             AND (lower(username) LIKE $1 OR lower(display_name) LIKE $1)
           ORDER BY (lower(username) = $3) DESC, username LIMIT 20""",
        pattern, user["id"], query,
    )
    res = []
    for r in rows:
        item = dict(r)
        is_prem = check_is_premium(item)
        item["verified"] = bool(item["verified"]) or item["username"].lower() == "ichat"
        item["is_premium"] = is_prem
        item["name_color"] = item["name_color"] if is_prem else ""
        item["status_emoji"] = item["status_emoji"] if is_prem else ""
        item["online"] = manager.is_online(r["id"])
        item.pop("premium_until", None)
        res.append(item)
    return res
@router.get("/users/{username}/profile")
async def get_public_user_profile(username: str, user: dict = Depends(current_user)):
    clean = username.strip().lower().lstrip("@")
    row = await db.pool.fetchrow("SELECT * FROM users WHERE lower(username) = $1 AND status <> 'banned'", clean)
    if not row:
        raise HTTPException(404, "Пользователь не найден")
    info = _format_user(row)
    is_online = manager.is_online(row["id"])
    stealth = bool(info.get("stealth_mode")) and info["is_premium"]
    info["online"] = False if stealth else is_online
    info["last_seen_at"] = None if stealth else (row["last_seen_at"].isoformat() if row.get("last_seen_at") else None)
    info["stealth"] = stealth
    gifts = await db.pool.fetch(
        """SELECT g.id, g.gift_emoji, g.gift_name, g.comment, g.created_at,
                  u.id AS from_id, u.username AS from_username, u.display_name AS from_display
           FROM user_gifts g JOIN users u ON u.id = g.from_user_id
           WHERE g.to_user_id = $1 ORDER BY g.id DESC LIMIT 20""",
        row["id"],
    )
    info["gifts"] = [dict(g) for g in gifts]
    return info

@router.post("/premium/redeem")
async def redeem_promo(data: PromoRedeemIn, request: Request, user: dict = Depends(active_user)):
    code = data.code.strip().upper()
    if not code:
        raise HTTPException(400, "Введите промокод")

    xff = request.headers.get("x-forwarded-for", "")
    client_ip = (xff.split(",")[0].strip() if xff else "") or (request.client.host if request.client else "")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            promo = await conn.fetchrow(
                "SELECT code, days, uses_left FROM promo_codes WHERE upper(code) = $1 FOR UPDATE",
                code,
            )
            if not promo or promo["uses_left"] <= 0:
                raise HTTPException(404, "Промокод не найден или уже закончился")

            already_user = await conn.fetchval(
                "SELECT 1 FROM promo_redemptions WHERE code = $1 AND user_id = $2",
                promo["code"], user["id"],
            )
            if already_user:
                raise HTTPException(400, "Вы уже активировали этот промокод")

            if client_ip:
                already_ip = await conn.fetchval(
                    "SELECT 1 FROM promo_redemptions WHERE code = $1 AND ip = $2",
                    promo["code"], client_ip,
                )
                if already_ip:
                    raise HTTPException(400, "С вашего IP-адреса этот промокод уже был активирован")

            await conn.execute(
                "INSERT INTO promo_redemptions (code, user_id, ip) VALUES ($1, $2, $3)",
                promo["code"], user["id"], client_ip,
            )
            await conn.execute(
                "UPDATE promo_codes SET uses_left = uses_left - 1 WHERE code = $1",
                promo["code"],
            )
            row = await conn.fetchrow(
                """UPDATE users
                   SET premium_until = GREATEST(COALESCE(premium_until, now()), now()) + make_interval(days => $2)
                   WHERE id = $1
                   RETURNING *""",
                user["id"], promo["days"],
            )

    await manager.send_users([user["id"]], {"type": "premium_changed"})
    return {"status": "ok", "days": promo["days"], "user": _format_user(row)}

@router.post("/premium/notify-buy")
async def notify_premium_buy(data: PremiumNotifyIn, user: dict = Depends(active_user)):
    if not limits.allow(f"prembuy:{user['id']}", 3, 60):
        return {"status": "ok"}
    admin_row = await db.pool.fetchrow("SELECT id FROM users WHERE lower(username) = 'ichat'")
    if not admin_row or admin_row["id"] == user["id"]:
        return {"status": "ok"}

    a, b = sorted((user["id"], admin_row["id"]))
    key = f"{a}:{b}"
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            chat_id = await conn.fetchval(
                """INSERT INTO chats (type, dm_key, created_by) VALUES ('dm', $1, $2)
                   ON CONFLICT (dm_key) DO NOTHING RETURNING id""",
                key, user["id"],
            )
            if chat_id is None:
                chat_id = await conn.fetchval("SELECT id FROM chats WHERE dm_key = $1", key)
            else:
                await conn.execute(
                    "INSERT INTO chat_members (chat_id, user_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING",
                    chat_id, user["id"], admin_row["id"],
                )
            msg_text = (
                f"👑 Заявка на iChat Premium\n"
                f"Тариф: {data.plan}\n"
                f"Пользователь: {user['display_name']} (@{user['username']})\n"
                f"ID: {user.get('public_id', user['id'])}"
            )
            msg_id = await conn.fetchval(
                "INSERT INTO messages (chat_id, sender_id, text) VALUES ($1, $2, $3) RETURNING id",
                chat_id, user["id"], msg_text,
            )

    message = await fetch_message(msg_id)
    await fanout("dm", chat_id, {"type": "message_new", "message": message})
    return {"status": "ok"}

@router.get("/stickers")
async def get_my_stickers(user: dict = Depends(current_user)):
    rows = await db.pool.fetch(
        "SELECT id, image_url FROM user_stickers WHERE user_id = $1 ORDER BY id DESC LIMIT 60",
        user["id"],
    )
    return [dict(r) for r in rows]

@router.post("/stickers")
async def add_sticker(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not check_is_premium(user):
        raise HTTPException(403, "Личный стикерпак доступен только с iChat Premium")
    cnt = await db.pool.fetchval("SELECT count(*) FROM user_stickers WHERE user_id = $1", user["id"])
    if cnt >= 60:
        raise HTTPException(400, "Максимум 60 стикеров в паке")
    url = await storage.save_upload(file, "images")
    row = await db.pool.fetchrow(
        "INSERT INTO user_stickers (user_id, image_url) VALUES ($1, $2) RETURNING id, image_url",
        user["id"], url,
    )
    return dict(row)

@router.delete("/stickers/{sticker_id}")
async def delete_sticker(sticker_id: int, user: dict = Depends(active_user)):
    url = await db.pool.fetchval(
        "DELETE FROM user_stickers WHERE id = $1 AND user_id = $2 RETURNING image_url",
        sticker_id, user["id"],
    )
    if url:
        await storage.delete_file(url)
    return {"status": "ok"}

@router.get("/users/{user_id}/gifts")
async def get_user_gifts(user_id: int, user: dict = Depends(current_user)):
    rows = await db.pool.fetch(
        """SELECT g.id, g.gift_emoji, g.gift_name, g.comment, g.created_at,
                  u.id AS from_id, u.username AS from_username, u.display_name AS from_display
           FROM user_gifts g JOIN users u ON u.id = g.from_user_id
           WHERE g.to_user_id = $1
           ORDER BY g.id DESC LIMIT 30""",
        user_id,
    )
    return [dict(r) for r in rows]

@router.post("/users/{user_id}/gift")
async def send_user_gift(user_id: int, data: GiftIn, user: dict = Depends(active_user)):
    if user_id == user["id"]:
        raise HTTPException(400, "Нельзя подарить подарок самому себе")
    em = data.emoji.strip()
    if em not in GIFT_CATALOG:
        raise HTTPException(400, "Неизвестный подарок")
    gift_name, prem_only = GIFT_CATALOG[em]
    if prem_only and not check_is_premium(user):
        raise HTTPException(403, "Этот эксклюзивный подарок доступен только с iChat Premium")
    if not limits.allow(f"gift:{user['id']}", 10, 60):
        raise HTTPException(429, "Слишком много подарков за минуту")

    target = await db.pool.fetchrow("SELECT id, username FROM users WHERE id = $1 AND status <> 'banned'", user_id)
    if not target:
        raise HTTPException(404, "Пользователь не найден")

    row = await db.pool.fetchrow(
        """INSERT INTO user_gifts (to_user_id, from_user_id, gift_emoji, gift_name, comment)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, gift_emoji, gift_name, comment, created_at""",
        user_id, user["id"], em, gift_name, data.comment.strip(),
    )
    await manager.send_users([user_id], {
        "type": "gift_received",
        "from_display": user["display_name"],
        "gift_emoji": em,
        "gift_name": gift_name,
    })
    return dict(row)
