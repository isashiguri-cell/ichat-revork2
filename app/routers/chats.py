"""Каналы (включая Главный канал), группы как в Telegram, ЛС, закрепление и реакции (iChat 1.0)."""
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from .. import db, storage
from ..chat_utils import (
    MESSAGE_SELECT, chat_list, fanout, fetch_message, member_ids, msg_out, require_member,
)
from ..deps import active_user, check_is_premium, current_user
from ..ratelimit import limits
from ..realtime import manager

router = APIRouter(prefix="/api", tags=["chats"])

BASE_REACTIONS = {"🎄", "❤️", "🔥", "🥂", "😂", "👍", "❄️", "✨"}
PREMIUM_REACTIONS = {"👑", "💎", "🚀", "⚡", "🤯", "💯"}
ALLOWED_REACTIONS = BASE_REACTIONS | PREMIUM_REACTIONS

class DmIn(BaseModel):
    username: str = Field(max_length=64)

class GroupIn(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    description: str = Field("", max_length=250)
    username: str = Field("", max_length=40)
    is_channel: bool = False
    usernames: list[str] = Field(default_factory=list, max_length=50)

class GroupUpdateIn(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=60)
    description: str | None = Field(None, max_length=250)

class MemberRoleIn(BaseModel):
    role: Literal["member", "admin"]

class PinIn(BaseModel):
    message_id: int | None = None

class MembersIn(BaseModel):
    usernames: list[str] = Field(min_length=1, max_length=50)

class SendIn(BaseModel):
    text: str = Field("", max_length=8000)
    image_url: str = Field("", max_length=1000)
    reply_to_id: int | None = None

class EditIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)

class ReadIn(BaseModel):
    message_id: int

class ReactIn(BaseModel):
    emoji: str = Field(max_length=16)

async def _usernames_to_ids(usernames: list[str], exclude: int) -> list[int]:
    clean = list({u.strip().lower().lstrip("@") for u in usernames if u.strip()})
    if not clean:
        return []
    rows = await db.pool.fetch(
        "SELECT id FROM users WHERE lower(username) = ANY($1::text[]) AND status <> 'banned' AND id <> $2",
        clean, exclude,
    )
    return [r["id"] for r in rows]

def _can_manage_chat(chat, user: dict) -> bool:
    if chat["type"] == "global":
        return user["username"].lower() == "ichat" or user["role"] == "admin"
    return chat["member_role"] in ("owner", "admin")

def _require_chat_manager(chat, user: dict) -> None:
    if chat["type"] == "dm":
        raise HTTPException(400, "Это действие недоступно в личных сообщениях")
    if not _can_manage_chat(chat, user):
        raise HTTPException(403, "Нужны права владельца или администратора")

async def _enrich_chat(item: dict, viewer_id: int) -> dict:
    cid = item["id"]
    ctype = item.get("type")
    if ctype == "global":
        rows = await db.pool.fetch("SELECT id FROM users WHERE status <> 'banned'")
        item["member_count"] = len(rows)
        item["online_count"] = sum(1 for r in rows if manager.is_online(r["id"]))
        item["peer_last_read_id"] = 0
        return item

    rows = await db.pool.fetch(
        "SELECT user_id, last_read_message_id FROM chat_members WHERE chat_id = $1", cid
    )
    item["member_count"] = len(rows)
    item["online_count"] = sum(1 for r in rows if manager.is_online(r["user_id"]))
    others_read = [r["last_read_message_id"] or 0 for r in rows if r["user_id"] != viewer_id]
    item["peer_last_read_id"] = max(others_read) if others_read else 0
    return item

@router.get("/chats")
async def list_chats(user: dict = Depends(current_user)):
    items = await chat_list(user["id"])
    return [await _enrich_chat(dict(c), user["id"]) for c in items]

@router.get("/channels/search")
async def search_channels(q: str = "", user: dict = Depends(current_user)):
    query = q.strip().lstrip("@").lower()[:64]
    if not query:
        return []
    pattern = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = await db.pool.fetch(
        """SELECT c.id, c.type, c.title, c.avatar_url, COALESCE(c.description, '') AS description,
                  c.username, COALESCE(c.is_channel, FALSE) AS is_channel,
                  (SELECT count(*)::int FROM chat_members WHERE chat_id = c.id) AS member_count,
                  EXISTS(SELECT 1 FROM chat_members WHERE chat_id = c.id AND user_id = $2) AS joined
           FROM chats c
           WHERE c.type = 'group' AND c.username IS NOT NULL AND c.username <> ''
             AND (lower(c.username) LIKE $1 OR lower(c.title) LIKE $1)
           ORDER BY member_count DESC LIMIT 15""",
        pattern, user["id"],
    )
    return [dict(r) for r in rows]

@router.post("/chats/{chat_id}/join")
async def join_public_chat(chat_id: int, user: dict = Depends(active_user)):
    chat = await db.pool.fetchrow("SELECT id, type, username FROM chats WHERE id = $1", chat_id)
    if not chat or chat["type"] != "group" or not chat["username"]:
        raise HTTPException(404, "Публичный канал или группа не найдены")
    await db.pool.execute(
        """INSERT INTO chat_members (chat_id, user_id, role, last_read_message_id)
           VALUES ($1, $2, 'member', COALESCE((SELECT max(id) FROM messages WHERE chat_id = $1), 0))
           ON CONFLICT DO NOTHING""",
        chat_id, user["id"],
    )
    await fanout("group", chat_id, {"type": "chat_updated", "chat_id": chat_id})
    items = await chat_list(user["id"], chat_id)
    return await _enrich_chat(dict(items[0]), user["id"])

@router.post("/chats/dm")
async def open_dm(data: DmIn, user: dict = Depends(active_user)):
    target_name = data.username.strip().lower().lstrip("@")
    other = await db.pool.fetchrow(
        "SELECT id FROM users WHERE lower(username) = $1 AND status <> 'banned'", target_name
    )
    if not other:
        raise HTTPException(404, "Пользователь не найден")
    if other["id"] == user["id"]:
        raise HTTPException(400, "Нельзя написать самому себе")

    a, b = sorted((user["id"], other["id"]))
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
                    chat_id, user["id"], other["id"],
                )
    await manager.send_users([other["id"]], {"type": "chat_new", "chat_id": chat_id})
    items = await chat_list(user["id"], chat_id)
    return await _enrich_chat(dict(items[0]), user["id"])

@router.post("/chats/group")
async def create_group(data: GroupIn, user: dict = Depends(active_user)):
    ids = await _usernames_to_ids(data.usernames, user["id"])
    clean_un = data.username.strip().lower().lstrip("@")
    if clean_un:
        exists = await db.pool.fetchval(
            "SELECT 1 FROM chats WHERE lower(username) = $1 UNION SELECT 1 FROM users WHERE lower(username) = $1",
            clean_un,
        )
        if exists:
            raise HTTPException(409, "Этот @username уже занят")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            chat_id = await conn.fetchval(
                """INSERT INTO chats (type, title, description, username, is_channel, created_by)
                   VALUES ('group', $1, $2, $3, $4, $5) RETURNING id""",
                data.title.strip(), data.description.strip(), clean_un or None, data.is_channel, user["id"],
            )
            await conn.execute(
                "INSERT INTO chat_members (chat_id, user_id, role) VALUES ($1, $2, 'owner')", chat_id, user["id"]
            )
            if ids:
                await conn.execute(
                    "INSERT INTO chat_members (chat_id, user_id) SELECT $1::bigint, u FROM unnest($2::bigint[]) AS u ON CONFLICT DO NOTHING",
                    chat_id, ids,
                )
    if ids:
        await manager.send_users(ids, {"type": "chat_new", "chat_id": chat_id})
    items = await chat_list(user["id"], chat_id)
    return await _enrich_chat(dict(items[0]), user["id"])
@router.get("/chats/{chat_id}")
async def chat_info(chat_id: int, user: dict = Depends(current_user)):
    chat = await require_member(chat_id, user["id"])
    items = await chat_list(user["id"], chat_id)
    info = await _enrich_chat(dict(items[0]), user["id"])
    members = []
    if chat["type"] == "global":
        rows = await db.pool.fetch(
            """SELECT id, username, display_name, avatar_url, role,
                      COALESCE(verified, FALSE) AS verified, premium_until,
                      COALESCE(name_color, '') AS name_color, COALESCE(status_emoji, '') AS status_emoji
               FROM users WHERE status <> 'banned'
               ORDER BY (lower(username) = 'ichat') DESC, (role = 'admin') DESC, id ASC LIMIT 300"""
        )
        for r in rows:
            m = dict(r)
            is_prem = check_is_premium(m)
            m["verified"] = bool(m["verified"]) or m["username"].lower() == "ichat"
            m["is_premium"] = is_prem
            m["name_color"] = m["name_color"] if is_prem else ""
            m["status_emoji"] = m["status_emoji"] if is_prem else ""
            m["online"] = manager.is_online(r["id"])
            m.pop("premium_until", None)
            members.append(m)
        members.sort(key=lambda x: (x["username"].lower() != "ichat", not x["online"], x["display_name"].lower()))
    else:
        rows = await db.pool.fetch(
            """SELECT u.id, u.username, u.display_name, u.avatar_url,
                      COALESCE(u.verified, FALSE) AS verified, u.premium_until,
                      COALESCE(u.name_color, '') AS name_color, COALESCE(u.status_emoji, '') AS status_emoji,
                      cm.role, cm.last_read_message_id
               FROM chat_members cm JOIN users u ON u.id = cm.user_id
               WHERE cm.chat_id = $1
               ORDER BY (cm.role = 'owner') DESC, (cm.role = 'admin') DESC, cm.joined_at""",
            chat_id,
        )
        for r in rows:
            m = dict(r)
            is_prem = check_is_premium(m)
            m["verified"] = bool(m["verified"]) or m["username"].lower() == "ichat"
            m["is_premium"] = is_prem
            m["name_color"] = m["name_color"] if is_prem else ""
            m["status_emoji"] = m["status_emoji"] if is_prem else ""
            m["online"] = manager.is_online(r["id"])
            m.pop("premium_until", None)
            members.append(m)
    return {**info, "members": members}

@router.patch("/chats/{chat_id}")
async def update_chat_meta(chat_id: int, data: GroupUpdateIn, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    _require_chat_manager(chat, user)
    title = data.title.strip() if data.title is not None else chat["title"]
    desc = data.description.strip() if data.description is not None else chat["description"]
    await db.pool.execute("UPDATE chats SET title = $2, description = $3 WHERE id = $1", chat_id, title, desc)
    await fanout(chat["type"], chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"status": "ok"}

@router.post("/chats/{chat_id}/avatar")
async def upload_chat_avatar(chat_id: int, file: UploadFile = File(...), user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    _require_chat_manager(chat, user)
    url = await storage.save_upload(file, "avatars")
    old = await db.pool.fetchval("SELECT avatar_url FROM chats WHERE id = $1", chat_id)
    await db.pool.execute("UPDATE chats SET avatar_url = $2 WHERE id = $1", chat_id, url)
    await storage.delete_file(old)
    await fanout(chat["type"], chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"avatar_url": url}

@router.post("/chats/{chat_id}/pin")
async def pin_message(chat_id: int, data: PinIn, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    if chat["type"] != "dm":
        _require_chat_manager(chat, user)
    if data.message_id is not None:
        exists = await db.pool.fetchval("SELECT 1 FROM messages WHERE id = $1 AND chat_id = $2", data.message_id, chat_id)
        if not exists:
            raise HTTPException(404, "Сообщение не найдено")
    await db.pool.execute("UPDATE chats SET pinned_message_id = $2 WHERE id = $1", chat_id, data.message_id)
    await fanout(chat["type"], chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"status": "ok"}

@router.delete("/chats/{chat_id}/messages")
async def clear_chat_history(chat_id: int, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    _require_chat_manager(chat, user)
    await db.pool.execute("DELETE FROM messages WHERE chat_id = $1", chat_id)
    await db.pool.execute("UPDATE chats SET pinned_message_id = NULL WHERE id = $1", chat_id)
    await fanout(chat["type"], chat_id, {"type": "chat_cleared", "chat_id": chat_id})
    return {"status": "ok"}

@router.post("/chats/{chat_id}/members/{member_id}/role")
async def set_member_role(chat_id: int, member_id: int, data: MemberRoleIn, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    if chat["type"] != "group" or chat["member_role"] != "owner":
        raise HTTPException(403, "Назначать администраторов может только владелец")
    if member_id == user["id"]:
        raise HTTPException(400, "Нельзя изменить свою роль")
    await db.pool.execute(
        "UPDATE chat_members SET role = $3 WHERE chat_id = $1 AND user_id = $2",
        chat_id, member_id, data.role,
    )
    await fanout("group", chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"status": "ok"}

@router.post("/chats/{chat_id}/members")
async def add_members(chat_id: int, data: MembersIn, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    _require_chat_manager(chat, user)
    ids = await _usernames_to_ids(data.usernames, user["id"])
    if not ids:
        return {"added": 0}
    rows = await db.pool.fetch(
        """INSERT INTO chat_members (chat_id, user_id, last_read_message_id)
           SELECT $1::bigint, u, COALESCE((SELECT max(id) FROM messages WHERE chat_id = $1::bigint), 0)
           FROM unnest($2::bigint[]) AS u
           ON CONFLICT DO NOTHING RETURNING user_id""",
        chat_id, ids,
    )
    added = [r["user_id"] for r in rows]
    if added:
        await manager.send_users(added, {"type": "chat_new", "chat_id": chat_id})
        await fanout("group", chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"added": len(added)}

@router.delete("/chats/{chat_id}/members/me")
async def leave_group(chat_id: int, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    if chat["type"] != "group":
        raise HTTPException(400, "Выйти можно только из группы или канала")
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2", chat_id, user["id"])
            heir = await conn.fetchval(
                "SELECT user_id FROM chat_members WHERE chat_id = $1 ORDER BY (role = 'admin') DESC, joined_at LIMIT 1",
                chat_id,
            )
            if heir is None:
                await conn.execute("DELETE FROM chats WHERE id = $1", chat_id)
            elif chat["member_role"] == "owner":
                await conn.execute(
                    "UPDATE chat_members SET role = 'owner' WHERE chat_id = $1 AND user_id = $2", chat_id, heir
                )
    await manager.send_users([user["id"]], {"type": "chat_removed", "chat_id": chat_id})
    await fanout("group", chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"status": "ok"}

@router.delete("/chats/{chat_id}/members/{member_id}")
async def kick_member(chat_id: int, member_id: int, user: dict = Depends(active_user)):
    chat = await require_member(chat_id, user["id"])
    _require_chat_manager(chat, user)
    target = await db.pool.fetchval(
        "SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2", chat_id, member_id
    )
    if target is None:
        raise HTTPException(404, "Участник не найден")
    if member_id == user["id"] or target == "owner" or (target == "admin" and chat["member_role"] != "owner"):
        raise HTTPException(403, "Нельзя исключить этого участника")
    await db.pool.execute("DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2", chat_id, member_id)
    await manager.send_users([member_id], {"type": "chat_removed", "chat_id": chat_id})
    await fanout("group", chat_id, {"type": "chat_updated", "chat_id": chat_id})
    return {"status": "ok"}
@router.get("/chats/{chat_id}/messages")
async def history(
    chat_id: int,
    before: int | None = None,
    limit: int = Query(50, ge=1, le=100),
    user: dict = Depends(current_user),
):
    chat = await require_member(chat_id, user["id"])
    rows = await db.pool.fetch(
        MESSAGE_SELECT + " WHERE m.chat_id = $1 AND ($2::bigint IS NULL OR m.id < $2) ORDER BY m.id DESC LIMIT $3",
        chat_id, before, limit + 1,
    )
    msgs = [msg_out(r) for r in reversed(rows[:limit])]
    if msgs:
        msg_ids = [m["id"] for m in msgs]
        r_rows = await db.pool.fetch(
            "SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id = ANY($1::bigint[])",
            msg_ids,
        )
        by_msg: dict[int, dict[str, int]] = {}
        my_by_msg: dict[int, str] = {}
        for rr in r_rows:
            mid = rr["message_id"]
            em = rr["emoji"]
            by_msg.setdefault(mid, {})[em] = by_msg.get(mid, {}).get(em, 0) + 1
            if rr["user_id"] == user["id"]:
                my_by_msg[mid] = em
        for m in msgs:
            m["_reactions"] = by_msg.get(m["id"], {})
            m["_my_reaction"] = my_by_msg.get(m["id"])

    peer_read = 0
    if chat["type"] != "global":
        val = await db.pool.fetchval(
            "SELECT COALESCE(max(last_read_message_id), 0) FROM chat_members WHERE chat_id = $1 AND user_id <> $2",
            chat_id, user["id"],
        )
        peer_read = val or 0
    return {
        "messages": msgs,
        "has_more": len(rows) > limit,
        "peer_last_read_id": peer_read,
    }

@router.post("/chats/{chat_id}/messages")
async def send_message(chat_id: int, data: SendIn, user: dict = Depends(active_user)):
    is_prem = check_is_premium(user)
    if not limits.allow(f"send:{user['id']}", 20 if is_prem else 10, 5):
        raise HTTPException(429, "Слишком быстро, подождите секунду")
    chat = await require_member(chat_id, user["id"])

    if bool(chat["is_channel"]) or chat["type"] == "global":
        if not _can_manage_chat(chat, user):
            raise HTTPException(403, "Публиковать посты в канале может только владелец или администратор")

    text = data.text.strip()
    image = data.image_url.strip()
    if not is_prem and len(text) > 4000:
        raise HTTPException(400, "Сообщения длиннее 4000 символов доступны только с iChat Premium")
    if not text and not image:
        raise HTTPException(400, "Пустое сообщение")
    if image and not (image.startswith("http://") or image.startswith("https://") or image.startswith("/")):
        raise HTTPException(400, "Недопустимая ссылка на картинку")
    if data.reply_to_id is not None and not await db.pool.fetchval(
        "SELECT 1 FROM messages WHERE id = $1 AND chat_id = $2", data.reply_to_id, chat_id
    ):
        raise HTTPException(400, "Сообщение для ответа не найдено в этом чате")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            message_id = await conn.fetchval(
                """INSERT INTO messages (chat_id, sender_id, text, image_url, reply_to_id)
                   VALUES ($1, $2, $3, $4, $5) RETURNING id""",
                chat_id, user["id"], text, image, data.reply_to_id,
            )
            await conn.execute(
                """UPDATE chat_members SET last_read_message_id = GREATEST(last_read_message_id, $3)
                   WHERE chat_id = $1 AND user_id = $2""",
                chat_id, user["id"], message_id,
            )
    message = await fetch_message(message_id)
    await fanout(chat["type"], chat_id, {"type": "message_new", "message": message})
    return message

@router.patch("/messages/{message_id}")
async def edit_message(message_id: int, data: EditIn, user: dict = Depends(active_user)):
    is_prem = check_is_premium(user)
    if not is_prem and len(data.text.strip()) > 4000:
        raise HTTPException(400, "Сообщения длиннее 4000 символов доступны только с iChat Premium")
    row = await db.pool.fetchrow(
        """SELECT m.chat_id, m.sender_id, m.deleted_at, c.type
           FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1""",
        message_id,
    )
    if not row:
        raise HTTPException(404, "Сообщение не найдено")
    await require_member(row["chat_id"], user["id"])
    if row["sender_id"] != user["id"]:
        raise HTTPException(403, "Редактировать можно только свои сообщения")
    if row["deleted_at"] is not None:
        raise HTTPException(400, "Сообщение удалено")
    await db.pool.execute(
        "UPDATE messages SET text = $2, edited_at = now() WHERE id = $1", message_id, data.text.strip()
    )
    message = await fetch_message(message_id)
    await fanout(row["type"], row["chat_id"], {"type": "message_edited", "message": message})
    return message

@router.delete("/messages/{message_id}")
async def delete_message(message_id: int, user: dict = Depends(active_user)):
    row = await db.pool.fetchrow(
        """SELECT m.chat_id, m.sender_id, m.deleted_at, c.type
           FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1""",
        message_id,
    )
    if not row:
        raise HTTPException(404, "Сообщение не найдено")
    chat = await require_member(row["chat_id"], user["id"])
    allowed = (
        row["sender_id"] == user["id"]
        or user["role"] == "admin"
        or (chat["type"] == "group" and chat["member_role"] in ("owner", "admin"))
    )
    if not allowed:
        raise HTTPException(403, "Нет прав на удаление")
    if row["deleted_at"] is None:
        await db.pool.execute("UPDATE messages SET deleted_at = now() WHERE id = $1", message_id)
    await fanout(row["type"], row["chat_id"], {"type": "message_deleted", "chat_id": row["chat_id"], "id": message_id})
    return {"status": "ok"}

@router.post("/chats/{chat_id}/read")
async def mark_read(chat_id: int, data: ReadIn, user: dict = Depends(current_user)):
    chat = await require_member(chat_id, user["id"])
    upto = await db.pool.fetchval(
        "SELECT max(id) FROM messages WHERE chat_id = $1 AND id <= $2", chat_id, data.message_id
    )
    if upto is None:
        return {"status": "ok"}
    await db.pool.execute(
        """UPDATE chat_members SET last_read_message_id = GREATEST(last_read_message_id, $3)
           WHERE chat_id = $1 AND user_id = $2""",
        chat_id, user["id"], upto,
    )
    if chat["type"] != "global":
        await manager.send_users(
            await member_ids(chat_id),
            {"type": "read", "chat_id": chat_id, "user_id": user["id"], "message_id": upto},
        )
    return {"status": "ok"}

@router.post("/messages/{message_id}/react")
async def react_message(message_id: int, data: ReactIn, user: dict = Depends(active_user)):
    emoji = data.emoji.strip()
    if emoji not in ALLOWED_REACTIONS:
        raise HTTPException(400, "Недопустимая реакция")
    if emoji in PREMIUM_REACTIONS and not check_is_premium(user):
        raise HTTPException(403, "Эта эксклюзивная реакция доступна только с iChat Premium")

    row = await db.pool.fetchrow(
        "SELECT m.chat_id, c.type FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1",
        message_id,
    )
    if not row:
        raise HTTPException(404, "Сообщение не найдено")
    await require_member(row["chat_id"], user["id"])

    async with db.pool.acquire() as conn:
        existing = await conn.fetchval(
            "SELECT emoji FROM message_reactions WHERE message_id = $1 AND user_id = $2",
            message_id, user["id"],
        )
        if existing == emoji:
            await conn.execute(
                "DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2",
                message_id, user["id"],
            )
            my_emoji = None
        else:
            await conn.execute(
                """INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
                   ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji""",
                message_id, user["id"], emoji,
            )
            my_emoji = emoji

        counts = await conn.fetch(
            "SELECT emoji, count(*)::int AS cnt FROM message_reactions WHERE message_id = $1 GROUP BY emoji",
            message_id,
        )
    reactions_map = {r["emoji"]: r["cnt"] for r in counts}

    await fanout(
        row["type"],
        row["chat_id"],
        {
            "type": "message_react",
            "chat_id": row["chat_id"],
            "message_id": message_id,
            "reactions": reactions_map,
        },
    )
    return {"status": "ok", "reactions": reactions_map, "my_reaction": my_emoji}
@router.post("/upload/video")
async def upload_gallery_video(file: UploadFile = File(...), user: dict = Depends(active_user)):
    url = await storage.save_upload(file, "videos")
    return {"url": url}
