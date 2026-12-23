"""Точка входа FastAPI-приложения iChat 3.0 с Anti-Sleep ботом (пинг каждые 10 минут)."""
import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .config import settings
from .routers import admin, auth, chats, stories_polls, support_ai, uploads, users, ws

log = logging.getLogger("ichat.keepalive")
BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

async def _keep_alive_bot() -> None:
    """Фоновый бот, который каждые 10 минут стучится на внешний URL сайта, чтобы Render не засыпал."""
    await asyncio.sleep(30)
    while True:
        ext_url = os.environ.get("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        if not ext_url:
            port = os.environ.get("PORT", "10000")
            ext_url = "https://ichat-revork2.onrender.com"
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.get(f"{ext_url}/api/healthz")
                log.info("Keep-Alive ping %s -> %s", ext_url, r.status_code)
        except Exception as exc:
            log.warning("Keep-Alive ping warning: %s", exc)
        await asyncio.sleep(600)

@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "uploads").mkdir(parents=True, exist_ok=True)
    await db.init()
    ping_task = asyncio.create_task(_keep_alive_bot())
    try:
        yield
    finally:
        ping_task.cancel()
        await db.close()

app = FastAPI(title="iChat 3.0", lifespan=lifespan)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(chats.router)
app.include_router(stories_polls.router)
app.include_router(support_ai.router)
app.include_router(uploads.router)
app.include_router(admin.router)
app.include_router(ws.router)

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

if not settings.use_s3:
    uploads_dir = settings.data_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=str(uploads_dir)), name="uploads")

@app.get("/api/healthz", include_in_schema=False)
async def healthz():
    return {"status": "alive", "version": "3.0"}

@app.get("/", include_in_schema=False)
async def index():
    return FileResponse(
        FRONTEND_DIR / "index.html",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )

@app.get("/{full_path:path}", include_in_schema=False)
async def spa_fallback(full_path: str):
    if full_path.startswith(("api/", "ws", "static/", "uploads/")):
        raise HTTPException(404)
    return FileResponse(
        FRONTEND_DIR / "index.html",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )
