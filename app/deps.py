"""Зависимости FastAPI: кто сейчас вошёл и какие у него права."""
from fastapi import Depends, HTTPException, Request

from . import db
from .security import token_hash

COOKIE = "ichat_session"

_USER_BY_TOKEN = """
    SELECT u.id, u.username, u.display_name, u.avatar_url, u.role, u.status
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > now()
"""


def client_ip(request) -> str:
    # За прокси Render настоящий адрес подставляет uvicorn (--proxy-headers)
    return request.client.host if request.client else "unknown"


async def user_by_token(token: str | None) -> dict | None:
    if not token:
        return None
    row = await db.pool.fetchrow(_USER_BY_TOKEN, token_hash(token))
    return dict(row) if row else None


async def current_user(request: Request) -> dict:
    user = await user_by_token(request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, "Требуется вход")
    if user["status"] == "banned":
        raise HTTPException(403, "Аккаунт заблокирован администратором")
    return user


async def active_user(user: dict = Depends(current_user)) -> dict:
    """Для действий, которые меняют данные: замороженным аккаунтам они недоступны."""
    if user["status"] == "frozen":
        raise HTTPException(403, "Аккаунт заморожен администратором: можно только читать")
    return user


async def admin_user(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Нет прав администратора")
    return user


def public_user(user: dict) -> dict:
    return {k: user[k] for k in ("id", "username", "display_name", "avatar_url", "role", "status")}
