"""WebSocket-менеджер: кто онлайн и доставка событий."""
import asyncio
import json

from fastapi import WebSocket

from . import db


class ConnectionManager:
    def __init__(self) -> None:
        self.sockets: dict[int, set[WebSocket]] = {}

    def online_ids(self) -> list[int]:
        return list(self.sockets)

    def is_online(self, user_id: int) -> bool:
        return user_id in self.sockets

    async def connect(self, user_id: int, ws: WebSocket) -> None:
        await ws.accept()
        first = user_id not in self.sockets
        self.sockets.setdefault(user_id, set()).add(ws)
        await ws.send_text(json.dumps({"type": "online", "user_ids": self.online_ids()}))
        if first:
            await self.broadcast({"type": "presence", "user_id": user_id, "online": True})

    async def disconnect(self, user_id: int, ws: WebSocket) -> None:
        conns = self.sockets.get(user_id)
        if not conns:
            return
        conns.discard(ws)
        if not conns:
            del self.sockets[user_id]
            try:
                await db.pool.execute("UPDATE users SET last_seen_at = now() WHERE id = $1", user_id)
            except Exception:
                pass
            await self.broadcast({"type": "presence", "user_id": user_id, "online": False})

    async def _send(self, ws: WebSocket, text: str) -> None:
        try:
            await ws.send_text(text)
        except Exception:
            pass  # оборвавшееся соединение уберёт цикл чтения в ws-обработчике

    async def send_users(self, user_ids, event: dict) -> None:
        text = json.dumps(event, default=str, ensure_ascii=False)
        targets = [ws for uid in set(user_ids) for ws in list(self.sockets.get(uid, ()))]
        if targets:
            await asyncio.gather(*(self._send(ws, text) for ws in targets))

    async def broadcast(self, event: dict) -> None:
        await self.send_users(list(self.sockets), event)

    async def close_user(self, user_id: int, code: int = 4403) -> None:
        for ws in list(self.sockets.get(user_id, ())):
            try:
                await ws.close(code=code)
            except Exception:
                pass


manager = ConnectionManager()
