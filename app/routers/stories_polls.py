"""Истории (Stories 24ч), Опросы (Polls) и чат «Избранное» для iChat 1.5."""
import base64
import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import db
from ..chat_utils import chat_list, fanout, fetch_message, require_member
from ..deps import active_user, check_is_premium, current_user
from ..ratelimit import limits
from ..realtime import manager

router = APIRouter(prefix="/api", tags=["stories_polls"])

class PollCreateIn(BaseModel):
    chat_id: int
    question: str = Field(min_length=1, max_length=200)
    options: list[str] = Field(min_length=2, max_length=6)
    is_anonymous: bool = True

class PollVoteIn(BaseModel):
    option_idx: int = Field(ge=0, le=5)

@router.get("/stories")
async def list_active_stories(user: dict = Depends(current_user)):
    rows = await db.pool.fetch(
        """SELECT s.id, s.user_id, s.media_url, s.caption, s.created_at, s.expires_at,
                  u.username, u.display_name, u.avatar_url,
                  COALESCE(u.verified, FALSE) AS verified, u.premium_until,
                  COALESCE(u.name_color, '') AS name_color, COALESCE(u.status_emoji, '') AS status_emoji,
                  EXISTS(SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.user_id = $1) AS viewed,
                  (SELECT count(*)::int FROM story_views v WHERE v.story_id = s.id) AS views_count
           FROM user_stories s
           JOIN users u ON u.id = s.user_id
           WHERE s.expires_at > now() AND u.status <> 'banned'
           ORDER BY (s.user_id = $1) DESC, s.id ASC""",
        user["id"],
    )
    grouped: dict[int, dict] = {}
    for r in rows:
        uid = r["user_id"]
        if uid not in grouped:
            is_prem = check_is_premium(dict(r)) or r["username"].lower() == "ichat"
            grouped[uid] = {
                "user_id": uid,
                "username": r["username"],
                "display_name": r["display_name"],
                "avatar_url": r["avatar_url"],
                "verified": bool(r["verified"]) or r["username"].lower() == "ichat",
                "is_premium": is_prem,
                "name_color": r["name_color"] if is_prem else "",
                "status_emoji": r["status_emoji"] if is_prem else "",
                "has_unseen": False,
                "items": [],
            }
        item = {
            "id": r["id"],
            "media_url": r["media_url"],
            "caption": r["caption"],
            "created_at": r["created_at"].isoformat(),
            "viewed": bool(r["viewed"]),
            "views_count": r["views_count"],
        }
        if not item["viewed"]:
            grouped[uid]["has_unseen"] = True
        grouped[uid]["items"].append(item)
    return list(grouped.values())

@router.post("/stories")
async def create_story(
    file: UploadFile = File(...),
    caption: str = Form(""),
    user: dict = Depends(active_user),
):
    if not limits.allow(f"story:{user['id']}", 10, 3600):
        raise HTTPException(429, "Максимум 10 историй в час")
    raw = await file.read(900 * 1024 + 1)
    if not raw:
        raise HTTPException(400, "Пустой файл")
    if len(raw) > 900 * 1024:
        raise HTTPException(413, "Слишком тяжёлое фото для истории (максимум 900 КБ)")

    mime = file.content_type if (file.content_type or "").startswith("image/") else "image/jpeg"
    data_url = f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"
    row = await db.pool.fetchrow(
        """INSERT INTO user_stories (user_id, media_url, caption)
           VALUES ($1, $2, $3)
           RETURNING id, created_at, expires_at""",
        user["id"], data_url, caption.strip()[:160],
    )
    await db.pool.execute(
        "INSERT INTO story_views (story_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        row["id"], user["id"],
    )
    await manager.broadcast({"type": "stories_updated"})
    return {"id": row["id"], "status": "ok"}

@router.post("/stories/{story_id}/view")
async def mark_story_viewed(story_id: int, user: dict = Depends(current_user)):
    await db.pool.execute(
        "INSERT INTO story_views (story_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        story_id, user["id"],
    )
    return {"status": "ok"}

@router.delete("/stories/{story_id}")
async def delete_story(story_id: int, user: dict = Depends(active_user)):
    deleted = await db.pool.fetchval(
        "DELETE FROM user_stories WHERE id = $1 AND (user_id = $2 OR $3 = 'admin') RETURNING id",
        story_id, user["id"], user["role"],
    )
    if not deleted:
        raise HTTPException(404, "История не найдена")
    await manager.broadcast({"type": "stories_updated"})
    return {"status": "ok"}

@router.post("/chats/saved")
async def open_saved_messages(user: dict = Depends(active_user)):
    """Открывает или создаёт личное облако «Избранное» (Saved Messages)."""
    key = f"saved:{user['id']}"
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            chat_id = await conn.fetchval(
                """INSERT INTO chats (type, title, dm_key, created_by)
                   VALUES ('group', 'Избранное', $1, $2)
                   ON CONFLICT (dm_key) DO NOTHING RETURNING id""",
                key, user["id"],
            )
            if chat_id is None:
                chat_id = await conn.fetchval("SELECT id FROM chats WHERE dm_key = $1", key)
            await conn.execute(
                "INSERT INTO chat_members (chat_id, user_id, role) VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING",
                chat_id, user["id"],
            )
    items = await chat_list(user["id"], chat_id)
    return dict(items[0])

@router.post("/polls")
async def create_poll(data: PollCreateIn, user: dict = Depends(active_user)):
    chat = await require_member(data.chat_id, user["id"])
    if (bool(chat["is_channel"]) or chat["type"] == "global") and not (
        user["username"].lower() == "ichat" or user["role"] == "admin" or chat["member_role"] in ("owner", "admin")
    ):
        raise HTTPException(403, "Создавать опросы в канале могут только администраторы")

    clean_opts = [o.strip() for o in data.options if o.strip()]
    if len(clean_opts) < 2:
        raise HTTPException(400, "Нужно минимум 2 варианта ответа")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            poll_id = await conn.fetchval(
                """INSERT INTO polls (chat_id, creator_id, question, options, is_anonymous)
                   VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id""",
                data.chat_id, user["id"], data.question.strip(), json.dumps(clean_opts, ensure_ascii=False), data.is_anonymous,
            )
            msg_id = await conn.fetchval(
                "INSERT INTO messages (chat_id, sender_id, text) VALUES ($1, $2, $3) RETURNING id",
                data.chat_id, user["id"], f"[poll]{poll_id}",
            )
            await conn.execute(
                "UPDATE chat_members SET last_read_message_id = GREATEST(last_read_message_id, $3) WHERE chat_id = $1 AND user_id = $2",
                data.chat_id, user["id"], msg_id,
            )
    message = await fetch_message(msg_id)
    await fanout(chat["type"], data.chat_id, {"type": "message_new", "message": message})
    return message

@router.get("/polls/{poll_id}")
async def get_poll_state(poll_id: int, user: dict = Depends(current_user)):
    poll = await db.pool.fetchrow("SELECT * FROM polls WHERE id = $1", poll_id)
    if not poll:
        raise HTTPException(404, "Опрос не найден")
    await require_member(poll["chat_id"], user["id"])
    opts = json.loads(poll["options"]) if isinstance(poll["options"], str) else list(poll["options"])
    votes = await db.pool.fetch("SELECT user_id, option_idx FROM poll_votes WHERE poll_id = $1", poll_id)
    counts = [0] * len(opts)
    my_vote = None
    for v in votes:
        idx = v["option_idx"]
        if 0 <= idx < len(counts):
            counts[idx] += 1
        if v["user_id"] == user["id"]:
            my_vote = idx
    return {
        "id": poll["id"],
        "question": poll["question"],
        "options": opts,
        "counts": counts,
        "total": sum(counts),
        "my_vote": my_vote,
        "is_anonymous": poll["is_anonymous"],
    }

@router.post("/polls/{poll_id}/vote")
async def vote_poll(poll_id: int, data: PollVoteIn, user: dict = Depends(active_user)):
    poll = await db.pool.fetchrow("SELECT * FROM polls WHERE id = $1", poll_id)
    if not poll:
        raise HTTPException(404, "Опрос не найден")
    chat = await require_member(poll["chat_id"], user["id"])
    opts = json.loads(poll["options"]) if isinstance(poll["options"], str) else list(poll["options"])
    if data.option_idx >= len(opts):
        raise HTTPException(400, "Неверный вариант ответа")

    await db.pool.execute(
        """INSERT INTO poll_votes (poll_id, user_id, option_idx)
           VALUES ($1, $2, $3)
           ON CONFLICT (poll_id, user_id) DO UPDATE SET option_idx = EXCLUDED.option_idx""",
        poll_id, user["id"], data.option_idx,
    )
    state = await get_poll_state(poll_id, user)
    await fanout(chat["type"], poll["chat_id"], {"type": "poll_updated", "poll_id": poll_id, "state": state})
    return state
