"""Зависимости FastAPI: кто сейчас вошёл и какие у него права."""
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request

from . import db
from .security import token_hash

COOKIE = "ichat_session"

_USER_BY_TOKEN = """
    SELECT u.id, u.username, u.display_name, u.avatar_url, u.role, u.status,
           COALESCE(u.verified, FALSE) AS verified, u.public_id,
           u.premium_until, COALESCE(u.name_color, '') AS name_color,
           COALESCE(u.status_emoji, '') AS status_emoji,
           COALESCE(u.stealth_mode, FALSE) AS stealth_mode
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > now()
"""

def check_is_premium(user: dict) -> bool:
    if (user.get("username") or "").lower() == "ichat":
        return True
    pu = user.get("premium_until")
    if not pu:
        return False
    if isinstance(pu, str):
        try:
            pu = datetime.fromisoformat(pu.replace("Z", "+00:00"))
        except ValueError:
            return False
    if pu.tzinfo is None:
        pu = pu.replace(tzinfo=timezone.utc)
    return pu > datetime.now(timezone.utc)

def client_ip(request) -> str:
    return request.client.host if request.client else "unknown"

async def user_by_token(token: str | None) -> dict | None:
    if not token:
        return None
    row = await db.pool.fetchrow(_USER_BY_TOKEN, token_hash(token))
    if not row:
        return None
    data = dict(row)
    data["is_premium"] = check_is_premium(data)
    return data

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
    is_prem = check_is_premium(user)
    is_ver = bool(user.get("verified")) or (user.get("username") or "").lower() == "ichat"
    pu = user.get("premium_until")
    return {
        "id": user["id"],
        "public_id": user.get("public_id"),
        "username": user["username"],
        "display_name": user["display_name"],
        "avatar_url": user["avatar_url"],
        "role": user["role"],
        "status": user["status"],
        "verified": is_ver,
        "is_premium": is_prem,
        "premium_until": pu.isoformat() if hasattr(pu, "isoformat") else pu,
        "name_color": user.get("name_color", "") if is_prem else "",
        "status_emoji": user.get("status_emoji", "") if is_prem else "",
        "stealth_mode": bool(user.get("stealth_mode", False)) if is_prem else False,
    }
