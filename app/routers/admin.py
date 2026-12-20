"""Админ-панель: главный админ @ichat, пользователи, галочки верификации, заморозка, баны."""
import ipaddress
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..deps import admin_user
from ..realtime import manager

router = APIRouter(prefix="/api/admin", tags=["admin"])
SUPER_ADMIN = "ichat"


class StatusIn(BaseModel):
    status: Literal["active", "frozen", "banned"]


class RoleIn(BaseModel):
    role: Literal["user", "admin"]


class VerifyIn(BaseModel):
    verified: bool


class IpIn(BaseModel):
    ip: str = Field(max_length=64)
    reason: str = Field("", max_length=200)


@router.get("/users")
async def list_users(q: str = "", admin: dict = Depends(admin_user)):
    rows = await db.pool.fetch(
        """SELECT id, username, display_name, avatar_url, role, status, verified, last_ip, created_at, last_seen_at
           FROM users
           WHERE $1::text = '' OR username ILIKE '%' || $1 || '%' OR display_name ILIKE '%' || $1 || '%'
           ORDER BY (username = 'ichat') DESC, id DESC LIMIT 200""",
        q.strip()[:64],
    )
    res = []
    for r in rows:
        item = {**dict(r), "online": manager.is_online(r["id"])}
        if item["username"].lower() == SUPER_ADMIN:
            item["role"] = "admin"
            item["verified"] = True
        res.append(item)
    return res


async def _target(user_id: int, admin: dict):
    row = await db.pool.fetchrow("SELECT id, username, role FROM users WHERE id = $1", user_id)
    if not row:
        raise HTTPException(404, "Пользователь не найден")
    if row["id"] == admin["id"]:
        raise HTTPException(400, "Нельзя менять собственный аккаунт")
    if row["username"].lower() == SUPER_ADMIN:
        raise HTTPException(403, "Нельзя изменять главного администратора @ichat")
    return row


@router.post("/users/{user_id}/status")
async def set_status(user_id: int, data: StatusIn, admin: dict = Depends(admin_user)):
    target = await _target(user_id, admin)
    if target["role"] == "admin" and admin["username"].lower() != SUPER_ADMIN:
        raise HTTPException(400, "Сначала снимите с пользователя права админа")
    await db.pool.execute("UPDATE users SET status = $2 WHERE id = $1", user_id, data.status)
    if data.status == "banned":
        await db.pool.execute("DELETE FROM sessions WHERE user_id = $1", user_id)
    await manager.send_users([user_id], {"type": "account_status", "status": data.status})
    if data.status == "banned":
        await manager.close_user(user_id)
    return {"status": "ok"}


@router.post("/users/{user_id}/role")
async def set_role(user_id: int, data: RoleIn, admin: dict = Depends(admin_user)):
    await _target(user_id, admin)
    await db.pool.execute("UPDATE users SET role = $2 WHERE id = $1", user_id, data.role)
    await manager.send_users([user_id], {"type": "role_changed", "role": data.role})
    return {"status": "ok"}


@router.post("/users/{user_id}/verify")
async def set_verified(user_id: int, data: VerifyIn, admin: dict = Depends(admin_user)):
    if admin["username"].lower() != SUPER_ADMIN:
        raise HTTPException(403, "Выдавать галочки может только главный администратор @ichat")
    await _target(user_id, admin)
    await db.pool.execute("UPDATE users SET verified = $2 WHERE id = $1", user_id, data.verified)
    await manager.send_users([user_id], {"type": "verified_changed", "verified": data.verified})
    return {"status": "ok"}


@router.get("/ips")
async def list_ips(admin: dict = Depends(admin_user)):
    rows = await db.pool.fetch("SELECT ip, reason, banned_at FROM banned_ips ORDER BY banned_at DESC")
    return [dict(r) for r in rows]


@router.post("/ips")
async def ban_ip(data: IpIn, admin: dict = Depends(admin_user)):
    try:
        ip = str(ipaddress.ip_address(data.ip.strip()))
    except ValueError:
        raise HTTPException(400, "Некорректный IP-адрес")
    await db.pool.execute(
        "INSERT INTO banned_ips (ip, reason, banned_by) VALUES ($1, $2, $3) ON CONFLICT (ip) DO NOTHING",
        ip, data.reason.strip(), admin["id"],
    )
    return {"status": "ok"}


@router.delete("/ips/{ip}")
async def unban_ip(ip: str, admin: dict = Depends(admin_user)):
    await db.pool.execute("DELETE FROM banned_ips WHERE ip = $1", ip)
    return {"status": "ok"}
