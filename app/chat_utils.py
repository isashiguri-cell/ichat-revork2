"""Общие запросы для чатов и сообщений."""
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
    SELECT c.id, c.type, c.title, c.avatar_url, c.created_at, cm.role AS member_role,
           cm.last_read_message_id,
           p.id AS p_id, p.username AS p_username, p.display_name AS p_display,
           p.avatar_url AS p_avatar, COALESCE(p.verified, FALSE) AS p_verified,
           p.premium_until AS p_premium_until,
           COALESCE(p.name_color, '') AS p_name_color,
           COALESCE(p.status_emoji, '') AS p_status_emoji,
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
    LEFT JOIN LATERAL (SELECT * FROM messages WHERE chat_id = c.id ORDER BY id DESC LIMIT 1) m ON true
    LEFT JOIN LATERAL (
        SELECT u.id, u.username, u.display_name, u.avatar_url, u.verified,
               u.premium_until, u.name_color, u.status_emoji
        FROM chat_members o JOIN users u ON u.id = o.user_id
        WHERE c.type = 'dm' AND o.chat_id = c.id AND o.user_id <> $1
        LIMIT 1) p ON true
    WHERE cm.user_id = $1
      AND ($2::bigint IS NULL OR c.id = $2)
      AND ($2::bigint IS NOT NULL OR c.type <> 'dm' OR m.id IS NOT NULL OR c.created_by = $1)
    ORDER BY COALESCE(m.created_at, c.created_at) DESC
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
    peer_verified = _is_verified(row["p_username"], row["p_verified"]) if is_dm else False
    peer_prem = check_is_premium({"username": row["p_username"], "premium_until": row["p_premium_until"]}) if is_dm else False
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
    return {
        "id": row["id"],
        "type": row["type"],
        "title": (row["p_display"] if is_dm else row["title"]) or "",
        "avatar_url": (row["p_avatar"] if is_dm else row["avatar_url"]) or "",
        "verified": peer_verified if is_dm else is_global,
        "is_premium": peer_prem,
        "name_color": (row["p_name_color"] if peer_prem else "") if is_dm else "",
        "status_emoji": (row["p_status_emoji"] if peer_prem else "") if is_dm else "",
        "peer": {
            "id": row["p_id"],
            "username": row["p_username"],
            "display_name": row["p_display"],
            "avatar_url": row["p_avatar"],
            "verified": peer_verified,
            "is_premium": peer_prem,
            "name_color": row["p_name_color"] if peer_prem else "",
            "status_emoji": row["p_status_emoji"] if peer_prem else "",
            "online": manager.is_online(row["p_id"]),
            "last_read_message_id": row["peer_read"] or 0,
        } if is_dm and row["p_id"] is not None else None,
        "member_role": row["member_role"],
        "last_read_message_id": row["last_read_message_id"],
        "unread": row["unread"],
        "last_message": last,
    }


async def chat_list(user_id: int, chat_id: int | None = None) -> list[dict]:
    rows = await db.pool.fetch(CHAT_SELECT, user_id, chat_id)
    return [chat_out(r) for r in rows]


async def require_member(chat_id: int, user_id: int):
    row = await db.pool.fetchrow(
        """SELECT c.id, c.type, c.title, c.created_by, cm.role AS member_role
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
    """Рассылает событие участникам чата. В общий чат попадают все, кто онлайн."""
    if chat_type == "global":
        await manager.broadcast(event)
    else:
        await manager.send_users(await member_ids(chat_id), event)
