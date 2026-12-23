"""Точка входа FastAPI-приложения iChat 1.5."""
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .config import settings
from .routers import admin, auth, chats, stories_polls, uploads, users, ws

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "uploads").mkdir(parents=True, exist_ok=True)
    await db.init()
    yield
    await db.close()

app = FastAPI(title="iChat 1.5", lifespan=lifespan)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(chats.router)
app.include_router(stories_polls.router)
app.include_router(uploads.router)
app.include_router(admin.router)
app.include_router(ws.router)

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

if not settings.use_s3:
    uploads_dir = settings.data_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=str(uploads_dir)), name="uploads")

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
