"""Регистрация, вход, выход."""
import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import db
from ..config import settings
from ..deps import COOKIE, client_ip, current_user, public_user, user_by_token
from ..ratelimit import limits
from ..security import (
    check_captcha, hash_password_async, make_captcha, new_token,
    normalize_username, token_hash, verify_password_async,
)

router = APIRouter(prefix="/api", tags=["auth"])

USERNAME_HINT = "Юзернейм: 3–32 символа, латиница, цифры и _"


class RegisterIn(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)
    display_name: str = Field("", max_length=64)
    captcha_id: str = Field("", max_length=100)
    captcha_answer: str = Field("", max_length=10)
    website: str = Field("", max_length=200)  # ловушка для ботов: человек это поле не видит


class LoginIn(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)


async def _ensure_ip_allowed(ip: str) -> None:
    if await db.pool.fetchval("SELECT 1 FROM banned_ips WHERE ip = $1", ip):
        raise HTTPException(403, "Ваш IP заблокирован")


async def _start_session(conn, user_id: int, request: Request, response: Response) -> None:
    token = new_token()
    await conn.execute("DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()", user_id)
    await conn.execute(
        """INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent)
           VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)""",
        token_hash(token), user_id, settings.session_days, client_ip(request),
        request.headers.get("user-agent", "")[:300],
    )
    response.set_cookie(
        COOKIE, token, max_age=settings.session_days * 86400, httponly=True,
        secure=settings.cookie_secure, samesite="lax", path="/",
    )


@router.get("/captcha")
async def captcha(request: Request):
    if not limits.allow(f"captcha:{client_ip(request)}", 30, 60):
        raise HTTPException(429, "Слишком часто")
    return make_captcha()


@router.get("/auth/check-username")
async def check_username(request: Request, u: str = ""):
    if not limits.allow(f"check:{client_ip(request)}", 60, 60):
        raise HTTPException(429, "Слишком часто")
    name = normalize_username(u)
    if not name:
        return {"available": False, "message": USERNAME_HINT}
    me = await user_by_token(request.cookies.get(COOKIE))
    if me and me["username"] == name:
        return {"available": True, "message": f"@{name}: ваш текущий юзернейм"}
    taken = await db.pool.fetchval("SELECT 1 FROM users WHERE username = $1", name)
    return {"available": not taken, "message": f"@{name} уже занят" if taken else f"@{name} свободен"}


@router.post("/auth/register")
async def register(data: RegisterIn, request: Request, response: Response):
    ip = client_ip(request)
    await _ensure_ip_allowed(ip)
    if data.website.strip():
        raise HTTPException(403, "Запрос отклонён")
    if not limits.allow(f"register:{ip}", 8, 600):
        raise HTTPException(429, "Слишком много регистраций. Подождите 10 минут")
    if not check_captcha(data.captcha_id, data.captcha_answer):
        raise HTTPException(400, "Неверный ответ на проверочный пример")

    username = normalize_username(data.username)
    if not username:
        raise HTTPException(400, USERNAME_HINT)
    if len(data.password) < 6:
        raise HTTPException(400, "Пароль от 6 символов")
    display_name = data.display_name.strip()[:40] or username
    pwd_hash = await hash_password_async(data.password)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            # Блокировка, чтобы два первых пользователя одновременно не стали админами
            await conn.execute("SELECT pg_advisory_xact_lock(7001)")
            role = "admin" if await conn.fetchval("SELECT count(*) FROM users") == 0 else "user"
            try:
                user = await conn.fetchrow(
                    """INSERT INTO users (username, display_name, password_hash, role, last_ip)
                       VALUES ($1, $2, $3, $4, $5)
                       RETURNING id, username, display_name, avatar_url, role, status""",
                    username, display_name, pwd_hash, role, ip,
                )
            except asyncpg.UniqueViolationError:
                raise HTTPException(409, "Этот @username уже занят")
            await conn.execute(
                """INSERT INTO chat_members (chat_id, user_id, last_read_message_id)
                   SELECT c.id, $1, COALESCE((SELECT max(id) FROM messages WHERE chat_id = c.id), 0)
                   FROM chats c WHERE c.type = 'global'""",
                user["id"],
            )
            await _start_session(conn, user["id"], request, response)
    return public_user(dict(user))


@router.post("/auth/login")
async def login(data: LoginIn, request: Request, response: Response):
    ip = client_ip(request)
    await _ensure_ip_allowed(ip)
    username = normalize_username(data.username) or ""
    if not limits.allow(f"login-ip:{ip}", 20, 600) or not limits.allow(f"login-user:{username}", 10, 600):
        raise HTTPException(429, "Слишком много попыток входа. Подождите 10 минут")

    row = await db.pool.fetchrow(
        """SELECT id, username, display_name, avatar_url, role, status, password_hash
           FROM users WHERE username = $1""",
        username,
    )
    ok = await verify_password_async(data.password, row["password_hash"] if row else None)
    if not row or not ok:
        raise HTTPException(400, "Неверный логин или пароль")
    if row["status"] == "banned":
        raise HTTPException(403, "Аккаунт заблокирован администратором")

    async with db.pool.acquire() as conn:
        await conn.execute("UPDATE users SET last_ip = $2, last_seen_at = now() WHERE id = $1", row["id"], ip)
        await _start_session(conn, row["id"], request, response)
    user = dict(row)
    user.pop("password_hash")
    return public_user(user)


@router.post("/auth/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    if token:
        await db.pool.execute("DELETE FROM sessions WHERE token_hash = $1", token_hash(token))
    response.delete_cookie(COOKIE, path="/")
    return {"status": "ok"}


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    return public_user(user)
