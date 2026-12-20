"""Профиль, поиск пользователей, iChat Premium, промокоды и стикерпак."""
from datetime import datetime, timedelta, timezone

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import db, storage
from ..chat_utils import fanout, fetch_message
from ..deps import active_user, check_is_premium, current_user, public_user
from ..ratelimit import limits
from ..realtime import manager
from ..routers.auth import USERNAME_HINT
from ..security import normalize_username

router = APIRouter(prefix="/api", tags=["users"])

ALLOWED_NAME_COLORS = {"", "gold", "cyber", "emerald", "ruby"}
ALLOWED_STATUS_EMOJIS = {"", "👑", "💎", "🔥", "🚀", "⚡", "🎄", "✨", "🦊"}


class ProfileIn(BaseModel):
    display_name: str | None = Field(None, max_length=64)
    username: str | None = Field(None, max_length=64)
    name_color: str | None = Field(None, max_length=24)
    status_emoji: str | None = Field(None, max_length=16)
    stealth_mode: bool | None = None


class RedeemIn(BaseModel):
    code: str = Field(min_length=2, max_length=40)


class NotifyBuyIn(BaseModel):
    plan: str = Field("1 месяц (149 ₽)", max_length=80)


async def _announce(user: dict) -> None:
    await manager.broadcast({
        "type": "user_updated",
        "user": public_user(user),
    })


@router.patch("/me")
async def update_me(data: ProfileIn, user: dict = Depends(active_user)):
    is_prem = check_is_premium(user)
    username, display = user["username"], user["display_name"]
    name_color = user.get("name_color", "") if is_prem else ""
    status_emoji = user.get("status_emoji", "") if is_prem else ""
    stealth_mode = bool(user.get("stealth_mode", False)) if is_prem else False

    if data.username is not None:
        new_name = normalize_username(data.username)
        if not new_name:
            raise HTTPException(400, USERNAME_HINT)
        username = new_name
    if data.display_name is not None:
        display = data.display_name.strip()[:40] or username

    if data.name_color is not None:
        if not is_prem and data.name_color != "":
            raise HTTPException(403, "Градиентный цвет ника доступен только с iChat Premium")
        if data.name_color not in ALLOWED_NAME_COLORS:
            raise HTTPException(400, "Недопустимый цвет ника")
        name_color = data.name_color

    if data.status_emoji is not None:
        if not is_prem and data.status_emoji != "":
            raise HTTPException(403, "Статус-эмодзи возле имени доступен только с iChat Premium")
        if data.status_emoji not in ALLOWED_STATUS_EMOJIS:
            raise HTTPException(400, "Недопустимый эмодзи статуса")
        status_emoji = data.status_emoji

    if data.stealth_mode is not None:
        if not is_prem and data.stealth_mode:
            raise HTTPException(403, "Режим «Невидимка» доступен только с iChat Premium")
        stealth_mode = bool(data.stealth_mode)

    try:
        row = await db.pool.fetchrow(
            """UPDATE users
               SET username = $2, display_name = $3, name_color = $4, status_emoji = $5, stealth_mode = $6
               WHERE id = $1
               RETURNING id, public_id, username, display_name, avatar_url, role, status,
                         verified, premium_until, name_color, status_emoji, stealth_mode""",
            user["id"], username, display, name_color, status_emoji, stealth_mode,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Этот @username уже занят")
    result = dict(row)
    await _announce(result)
    return public_user(result)


@router.post("/me/avatar")
async def upload_avatar(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"avatar:{user['id']}", 10, 600):
        raise HTTPException(429, "Слишком часто")
    is_prem = check_is_premium(user)
    fname = (file.filename or "").lower()
    if (file.content_type == "image/gif" or fname.endswith(".gif")) and not is_prem:
        raise HTTPException(403, "Анимированные GIF-аватарки доступны только подписчикам iChat Premium")

    url = await storage.save_upload(file, "avatars")
    old = await db.pool.fetchval("SELECT avatar_url FROM users WHERE id = $1", user["id"])
    row = await db.pool.fetchrow(
        """UPDATE users SET avatar_url = $2 WHERE id = $1
           RETURNING id, public_id, username, display_name, avatar_url, role, status,
                     verified, premium_until, name_color, status_emoji, stealth_mode""",
        user["id"], url,
    )
    await storage.delete_file(old)
    result = dict(row)
    await _announce(result)
    return public_user(result)
@router.post("/premium/redeem")
async def redeem_promo(data: RedeemIn, user: dict = Depends(active_user)):
    code = data.code.strip().upper()
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            promo = await conn.fetchrow(
                "SELECT code, days, uses_left FROM promo_codes WHERE upper(code) = $1 FOR UPDATE",
                code,
            )
            if not promo or promo["uses_left"] <= 0:
                raise HTTPException(404, "Промокод не найден или уже исчерпан")

            await conn.execute("UPDATE promo_codes SET uses_left = uses_left - 1 WHERE code = $1", promo["code"])
            now = datetime.now(timezone.utc)
            cur_pu = user.get("premium_until")
            base = cur_pu if (cur_pu and cur_pu > now) else now
            new_pu = base + timedelta(days=promo["days"])

            row = await conn.fetchrow(
                """UPDATE users SET premium_until = $2 WHERE id = $1
                   RETURNING id, public_id, username, display_name, avatar_url, role, status,
                             verified, premium_until, name_color, status_emoji, stealth_mode""",
                user["id"], new_pu,
            )
    result = dict(row)
    await _announce(result)
    return {"status": "ok", "days": promo["days"], "user": public_user(result)}


@router.post("/premium/notify-buy")
async def notify_admin_buy(data: NotifyBuyIn, user: dict = Depends(active_user)):
    """Отправляет уведомление главному админу @ichat прямо на сайте при нажатии 'Оплатить в Telegram'."""
    if not limits.allow(f"prembuy:{user['id']}", 3, 300):
        return {"status": "throttled"}
    admin_row = await db.pool.fetchrow("SELECT id FROM users WHERE lower(username) = 'ichat' LIMIT 1")
    if not admin_row or admin_row["id"] == user["id"]:
        return {"status": "ok"}

    admin_id = admin_row["id"]
    a, b = sorted((user["id"], admin_id))
    key = f"{a}:{b}"
    pub_id = user.get("public_id") or user["id"]
    msg_text = (
        f"💎 Заявка на iChat Premium!\n"
        f"Пользователь: {user['display_name']} (@{user['username']}, ID: {pub_id})\n"
        f"Тариф: {data.plan}\n"
        f"Перешёл в Telegram (@moggerasik) для оплаты."
    )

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
                    chat_id, user["id"], admin_id,
                )
            message_id = await conn.fetchval(
                "INSERT INTO messages (chat_id, sender_id, text) VALUES ($1, $2, $3) RETURNING id",
                chat_id, user["id"], msg_text,
            )
    message = await fetch_message(message_id)
    await manager.send_users([admin_id], {"type": "chat_new", "chat_id": chat_id})
    await fanout("dm", chat_id, {"type": "message_new", "message": message})
    return {"status": "ok"}


@router.get("/stickers")
async def list_stickers(user: dict = Depends(current_user)):
    rows = await db.pool.fetch(
        "SELECT id, image_url FROM user_stickers WHERE user_id = $1 ORDER BY id DESC LIMIT 60",
        user["id"],
    )
    return [dict(r) for r in rows]


@router.post("/stickers")
async def upload_sticker(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not check_is_premium(user):
        raise HTTPException(403, "Свой стикерпак доступен только подписчикам iChat Premium")
    if not limits.allow(f"sticker:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком часто")
    url = await storage.save_upload(file, "images")
    row = await db.pool.fetchrow(
        "INSERT INTO user_stickers (user_id, image_url) VALUES ($1, $2) RETURNING id, image_url",
        user["id"], url,
    )
    return dict(row)


@router.delete("/stickers/{sticker_id}")
async def delete_sticker(sticker_id: int, user: dict = Depends(active_user)):
    row = await db.pool.fetchrow(
        "DELETE FROM user_stickers WHERE id = $1 AND user_id = $2 RETURNING image_url",
        sticker_id, user["id"],
    )
    if row:
        await storage.delete_file(row["image_url"])
    return {"status": "ok"}


@router.get("/users/search")
async def search_users(q: str = "", user: dict = Depends(current_user)):
    query = q.strip().lstrip("@").lower()[:64]
    if not query:
        return []
    pattern = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = await db.pool.fetch(
        """SELECT id, public_id, username, display_name, avatar_url,
                  COALESCE(verified, FALSE) AS verified, premium_until,
                  COALESCE(name_color, '') AS name_color, COALESCE(status_emoji, '') AS status_emoji
           FROM users
           WHERE (username LIKE $1 OR lower(display_name) LIKE $1)
             AND id <> $2 AND status <> 'banned'
           ORDER BY (username = $3) DESC, username LIMIT 15""",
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

class GiftIn(BaseModel):
    emoji: str = Field(max_length=16)
    comment: str = Field("", max_length=120)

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
