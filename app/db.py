"""Подключение к PostgreSQL (пул asyncpg) и схема релиза iChat 1.0."""
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import asyncpg

from .config import settings

pool: asyncpg.Pool = None  # type: ignore[assignment]

def _clean_dsn(dsn: str) -> str:
    """Neon добавляет channel_binding=require, который asyncpg не понимает."""
    parts = urlsplit(dsn)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "channel_binding"]
    return urlunsplit(parts._replace(query=urlencode(query)))

async def init() -> None:
    global pool
    if not settings.database_url:
        raise RuntimeError("Не задана переменная окружения DATABASE_URL (строка подключения к PostgreSQL)")
    pool = await asyncpg.create_pool(
        _clean_dsn(settings.database_url),
        min_size=1,
        max_size=10,
        command_timeout=30,
        statement_cache_size=0,
    )
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    async with pool.acquire() as conn:
        await conn.execute("SELECT pg_advisory_lock(7000)")
        try:
            await conn.execute(schema)
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id BIGINT")
            await conn.execute("""
                UPDATE users
                SET public_id = 10000000 + floor(random() * 89999999)::bigint
                WHERE public_id IS NULL
            """)
            await conn.execute("""
                ALTER TABLE users
                ALTER COLUMN public_id SET DEFAULT (10000000 + floor(random() * 89999999)::bigint)
            """)

            # Поля iChat Premium
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_until TIMESTAMPTZ")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS name_color TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS status_emoji TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS stealth_mode BOOLEAN NOT NULL DEFAULT FALSE")

            # Поля Релиза 1.0: Каналы, Группы, Описание и Закреплённые сообщения
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS username TEXT")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS is_channel BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS pinned_message_id BIGINT")

            # Превращаем глобальный чат в Главный официальный канал @ichat
            await conn.execute("""
                UPDATE chats
                SET is_channel = TRUE,
                    title = CASE WHEN title = 'Общий чат' OR title = '' THEN 'iChat Official' ELSE title END,
                    description = CASE WHEN description = '' THEN 'Главный официальный канал iChat 2027. Новости, обновления и анонсы от создателя.' ELSE description END
                WHERE type = 'global'
            """)

            # Главный администратор @ichat
            await conn.execute("""
                UPDATE users
                SET role = 'admin', status = 'active', verified = TRUE,
                    premium_until = GREATEST(COALESCE(premium_until, '2099-01-01T00:00:00Z'::timestamptz), '2099-01-01T00:00:00Z'::timestamptz)
                WHERE lower(username) = 'ichat'
            """)

            # Таблицы реакций, промокодов, стикеров и подарков
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS message_reactions (
                    message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    emoji TEXT NOT NULL,
                    PRIMARY KEY (message_id, user_id)
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS promo_codes (
                    code TEXT PRIMARY KEY,
                    days INT NOT NULL DEFAULT 30,
                    uses_left INT NOT NULL DEFAULT 1,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS user_stickers (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    image_url TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS user_gifts (
                    id BIGSERIAL PRIMARY KEY,
                    to_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    from_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    gift_emoji TEXT NOT NULL,
                    gift_name TEXT NOT NULL,
                    comment TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
        finally:
            await conn.execute("SELECT pg_advisory_unlock(7000)")

async def close() -> None:
    if pool is not None:
        await pool.close()
"""Общие запросы для каналов, групп, ЛС, закреплённых постов и сообщений (iChat 1.0)."""
from fastapi import HTTPException

from . import db
from .deps import check_is_premium
from .realtime import manager

MESSAGE_SELECT = """
    SELECT m.id, m.chat_id, m.text, m.image_url, m.created_at, m.edited_at, m.deleted_at,
           u.id AS s_id, u.username AS s_username, u.display_name AS s_display,
           u.avatar_url AS s_avatar, COALESCE(u.verified, FALSE) AS s_verified,
           u.premium_until AS s_premium_until,
           COALESCE(u.name_color, '') AS s_name_color,
           COALESCE(u.status_emoji, '') AS s_status_emoji,
           r.id AS r_id, r.text AS r_text, r.image_url AS r_image, r.deleted_at AS r_deleted,
           ru.display_name AS r_display
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN messages r ON r.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = r.sender_id
"""

CHAT_SELECT = """
    SELECT c.id, c.type, c.title, c.avatar_url, COALESCE(c.description, '') AS description,
           c.username AS chat_username, COALESCE(c.is_channel, FALSE) AS is_channel,
           c.pinned_message_id, c.created_at, cm.role AS member_role,
           cm.last_read_message_id,
           pm.text AS pin_text, pm.image_url AS pin_image, pm.deleted_at AS pin_deleted,
           p.id AS p_id, p.username AS p_username, p.display_name AS p_display,
           p.avatar_url AS p_avatar, COALESCE(p.verified, FALSE) AS p_verified,
           p.premium_until AS p_premium_until,
           COALESCE(p.name_color, '') AS p_name_color,
           COALESCE(p.status_emoji, '') AS p_status_emoji,
           COALESCE(p.stealth_mode, FALSE) AS p_stealth_mode,
           p.last_seen_at AS p_last_seen,
           (SELECT last_read_message_id FROM chat_members WHERE chat_id = c.id AND user_id = p.id) AS peer_read,
           m.id AS m_id, m.text AS m_text, m.image_url AS m_image, m.sender_id AS m_sender,
           m.created_at AS m_at, m.deleted_at AS m_deleted,
           (SELECT count(*) FROM (
               SELECT 1 FROM messages x
               WHERE x.chat_id = c.id AND x.id > cm.last_read_message_id
                 AND x.sender_id <> $1 AND x.deleted_at IS NULL
               LIMIT 100) t) AS unread
    FROM chat_members cm
    JOIN chats c ON c.id = cm.chat_id
    LEFT JOIN messages pm ON pm.id = c.pinned_message_id
    LEFT JOIN LATERAL (SELECT * FROM messages WHERE chat_id = c.id ORDER BY id DESC LIMIT 1) m ON true
    LEFT JOIN LATERAL (
        SELECT u.id, u.username, u.display_name, u.avatar_url, u.verified,
               u.premium_until, u.name_color, u.status_emoji, u.stealth_mode, u.last_seen_at
        FROM chat_members o JOIN users u ON u.id = o.user_id
        WHERE c.type = 'dm' AND o.chat_id = c.id AND o.user_id <> $1
        LIMIT 1) p ON true
    WHERE cm.user_id = $1
      AND ($2::bigint IS NULL OR c.id = $2)
      AND ($2::bigint IS NOT NULL OR c.type <> 'dm' OR m.id IS NOT NULL OR c.created_by = $1)
    ORDER BY (c.type = 'global') DESC, COALESCE(m.created_at, c.created_at) DESC
"""

def _is_verified(username: str | None, flag: bool | None) -> bool:
    return bool(flag) or (username or "").lower() == "ichat"

def msg_out(row) -> dict:
    deleted = row["deleted_at"] is not None
    s_prem = check_is_premium({"username": row["s_username"], "premium_until": row["s_premium_until"]})
    reply = None
    if row["r_id"] is not None:
        reply = {
            "id": row["r_id"],
            "text": "" if row["r_deleted"] else (row["r_text"] or "")[:120],
            "has_image": bool(row["r_image"]) and not row["r_deleted"],
            "sender_display": row["r_display"],
            "deleted": row["r_deleted"] is not None,
        }
    return {
        "id": row["id"],
        "chat_id": row["chat_id"],
        "sender": {
            "id": row["s_id"],
            "username": row["s_username"],
            "display_name": row["s_display"],
            "avatar_url": row["s_avatar"],
            "verified": _is_verified(row["s_username"], row["s_verified"]),
            "is_premium": s_prem,
            "name_color": row["s_name_color"] if s_prem else "",
            "status_emoji": row["s_status_emoji"] if s_prem else "",
        },
        "text": "" if deleted else row["text"],
        "image_url": "" if deleted else row["image_url"],
        "reply_to": reply,
        "created_at": row["created_at"],
        "edited_at": row["edited_at"],
        "deleted": deleted,
    }

async def fetch_message(message_id: int) -> dict | None:
    row = await db.pool.fetchrow(MESSAGE_SELECT + " WHERE m.id = $1", message_id)
    return msg_out(row) if row else None

def chat_out(row) -> dict:
    is_dm = row["type"] == "dm"
    is_global = row["type"] == "global"
    is_channel = bool(row["is_channel"]) or is_global
    peer_verified = _is_verified(row["p_username"], row["p_verified"]) if is_dm else False
    peer_prem = check_is_premium({"username": row["p_username"], "premium_until": row["p_premium_until"]}) if is_dm else False

    pinned = None
    if row["pinned_message_id"] and not row["pin_deleted"]:
        pinned = {
            "id": row["pinned_message_id"],
            "text": (row["pin_text"] or ("📷 Медиафайл" if row["pin_image"] else ""))[:120],
        }

    last = None
    if row["m_id"] is not None:
        deleted = row["m_deleted"] is not None
        last = {
            "id": row["m_id"],
            "text": "" if deleted else row["m_text"][:120],
            "has_image": bool(row["m_image"]) and not deleted,
            "sender_id": row["m_sender"],
            "created_at": row["m_at"],
            "deleted": deleted,
        }

    peer_obj = None
    if is_dm and row["p_id"] is not None:
        is_online = manager.is_online(row["p_id"])
        stealth = bool(row["p_stealth_mode"]) and peer_prem
        peer_obj = {
            "id": row["p_id"],
            "username": row["p_username"],
            "display_name": row["p_display"],
            "avatar_url": row["p_avatar"],
            "verified": peer_verified,
            "is_premium": peer_prem,
            "name_color": row["p_name_color"] if peer_prem else "",
            "status_emoji": row["p_status_emoji"] if peer_prem else "",
            "online": False if stealth else is_online,
            "last_seen_at": None if stealth else (row["p_last_seen"].isoformat() if row["p_last_seen"] else None),
            "stealth": stealth,
            "last_read_message_id": row["peer_read"] or 0,
        }

    return {
        "id": row["id"],
        "type": row["type"],
        "is_channel": is_channel,
        "title": (row["p_display"] if is_dm else row["title"]) or "",
        "description": row["description"] or "",
        "chat_username": row["chat_username"] or "",
        "avatar_url": (row["p_avatar"] if is_dm else row["avatar_url"]) or "",
        "verified": peer_verified if is_dm else is_global,
        "is_premium": peer_prem,
        "name_color": (row["p_name_color"] if peer_prem else "") if is_dm else "",
        "status_emoji": (row["p_status_emoji"] if peer_prem else "") if is_dm else "",
        "peer": peer_obj,
        "member_role": row["member_role"],
        "pinned_message": pinned,
        "last_read_message_id": row["last_read_message_id"],
        "unread": row["unread"],
        "last_message": last,
    }

async def chat_list(user_id: int, chat_id: int | None = None) -> list[dict]:
    rows = await db.pool.fetch(CHAT_SELECT, user_id, chat_id)
    return [chat_out(r) for r in rows]

async def require_member(chat_id: int, user_id: int):
    row = await db.pool.fetchrow(
        """SELECT c.id, c.type, c.title, c.description, c.username,
                  COALESCE(c.is_channel, FALSE) AS is_channel, c.pinned_message_id,
                  c.created_by, cm.role AS member_role
           FROM chats c JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = $2
           WHERE c.id = $1""",
        chat_id, user_id,
    )
    if not row:
        raise HTTPException(404, "Чат не найден")
    return row

async def member_ids(chat_id: int) -> list[int]:
    rows = await db.pool.fetch("SELECT user_id FROM chat_members WHERE chat_id = $1", chat_id)
    return [r["user_id"] for r in rows]

async def fanout(chat_type: str, chat_id: int, event: dict) -> None:
    """Рассылает событие участникам чата или подписчикам Главного канала."""
    if chat_type == "global":
        await manager.broadcast(event)
    else:
        await manager.send_users(await member_ids(chat_id), event)
