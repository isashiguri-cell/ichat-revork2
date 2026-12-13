"""WebSocket: сервер присылает события, клиент отправляет только «печатает».

Сообщения, правки, удаления и «прочитано» идут через обычные REST-запросы, а сюда
приходят уже готовыми событиями. Так все проверки прав лежат в одном месте.
"""
import json
from urllib.parse import urlsplit

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .. import db
from ..chat_utils import member_ids
from ..deps import COOKIE, client_ip, user_by_token
from ..ratelimit import limits
from ..realtime import manager

router = APIRouter()


def _origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return True  # не браузер
    return urlsplit(origin).netloc == ws.headers.get("host")


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    if not _origin_ok(ws):
        await ws.close(code=1008)
        return
    user = await user_by_token(ws.cookies.get(COOKIE))
    if not user or user["status"] == "banned":
        await ws.close(code=4401)
        return
    if await db.pool.fetchval("SELECT 1 FROM banned_ips WHERE ip = $1", client_ip(ws)):
        await ws.close(code=4403)
        return

    uid = user["id"]
    await manager.connect(uid, ws)
    try:
        while True:
            raw = await ws.receive_text()
            try:
                event = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(event, dict):
                continue
            if event.get("type") == "ping":
                await ws.send_text('{"type":"pong"}')
            elif event.get("type") == "typing":
                chat_id = event.get("chat_id")
                if not isinstance(chat_id, int) or not limits.allow(f"typing:{uid}", 3, 3):
                    continue
                members = await member_ids(chat_id)
                if uid in members:
                    await manager.send_users(
                        [m for m in members if m != uid],
                        {"type": "typing", "chat_id": chat_id, "user_id": uid},
                    )
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(uid, ws)
