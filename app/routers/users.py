"""Профиль и поиск пользователей."""
import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import db, storage
from ..deps import active_user, current_user, public_user
from ..ratelimit import limits
from ..realtime import manager
from ..routers.auth import USERNAME_HINT
from ..security import normalize_username

router = APIRouter(prefix="/api", tags=["users"])


class ProfileIn(BaseModel):
    display_name: str | None = Field(None, max_length=64)
    username: str | None = Field(None, max_length=64)


def _with_verified(user_dict: dict) -> dict:
    out = public_user(user_dict)
    out["verified"] = bool(user_dict.get("verified")) or (user_dict.get("username") or "").lower() == "ichat"
    return out


async def _announce(user: dict) -> None:
    """Сообщаем всем онлайн, что профиль изменился."""
    await manager.broadcast({
        "type": "user_updated",
        "user": {k: user[k] for k in ("id", "username", "display_name", "avatar_url")},
    })


@router.patch("/me")
async def update_me(data: ProfileIn, user: dict = Depends(active_user)):
    username, display = user["username"], user["display_name"]
    if data.username is not None:
        new_name = normalize_username(data.username)
        if not new_name:
            raise HTTPException(400, USERNAME_HINT)
        username = new_name
    if data.display_name is not None:
        display = data.display_name.strip()[:40] or username
    try:
        row = await db.pool.fetchrow(
            """UPDATE users SET username = $2, display_name = $3 WHERE id = $1
               RETURNING id, username, display_name, avatar_url, role, status, verified""",
            user["id"], username, display,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Этот @username уже занят")
    result = dict(row)
    await _announce(result)
    return _with_verified(result)


@router.post("/me/avatar")
async def upload_avatar(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"avatar:{user['id']}", 10, 600):
        raise HTTPException(429, "Слишком часто")
    url = await storage.save_upload(file, "avatars")
    old = await db.pool.fetchval("SELECT avatar_url FROM users WHERE id = $1", user["id"])
    row = await db.pool.fetchrow(
        """UPDATE users SET avatar_url = $2 WHERE id = $1
           RETURNING id, username, display_name, avatar_url, role, status, verified""",
        user["id"], url,
    )
    await storage.delete_file(old)
    result = dict(row)
    await _announce(result)
    return _with_verified(result)


@router.get("/users/search")
async def search_users(q: str = "", user: dict = Depends(current_user)):
    query = q.strip().lstrip("@").lower()[:64]
    if not query:
        return []
    pattern = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = await db.pool.fetch(
        """SELECT id, username, display_name, avatar_url, COALESCE(verified, FALSE) AS verified FROM users
           WHERE (username LIKE $1 OR lower(display_name) LIKE $1)
             AND id <> $2 AND status <> 'banned'
           ORDER BY (username = $3) DESC, username LIMIT 15""",
        pattern, user["id"], query,
    )
    res = []
    for r in rows:
        item = dict(r)
        item["verified"] = bool(item["verified"]) or item["username"].lower() == "ichat"
        item["online"] = manager.is_online(r["id"])
        res.append(item)
    return res
