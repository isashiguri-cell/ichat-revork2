"""Загрузка картинок, голосовых, видеокружочков и проксирование медиа-сервера с очисткой 404."""
import re
import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response

from .. import db, storage
from ..deps import active_user
from ..ratelimit import limits

router = APIRouter(prefix="/api", tags=["uploads"])

_HEX_ID = re.compile(r"^[0-9a-f]{32}$")

@router.post("/upload/image")
async def upload_image(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"up_img:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком частая загрузка файлов")
    url = await storage.save_upload(file, "images")
    return {"url": url}

@router.post("/upload/voice")
async def upload_voice(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"up_voice:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком частая отправка голосовых")
    url = await storage.save_upload(file, "voices")
    return {"url": url}

@router.post("/upload/round")
async def upload_round(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"up_round:{user['id']}", 15, 60):
        raise HTTPException(429, "Слишком частая отправка кружочков")
    url = await storage.save_upload(file, "rounds")
    return {"url": url}

@router.post("/upload/video")
async def upload_video(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"up_vid:{user['id']}", 15, 60):
        raise HTTPException(429, "Слишком частая отправка видео")
    url = await storage.save_upload(file, "videos")
    return {"url": url}

@router.get("/media/{file_id}")
async def proxy_media_file(file_id: str):
    if not _HEX_ID.fullmatch(file_id):
        raise HTTPException(404)
    if not storage.USE_MEDIA:
        await db.pool.execute("UPDATE users SET avatar_url = '' WHERE avatar_url = $1", f"/api/media/{file_id}")
        raise HTTPException(404)

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.get(
                f"{storage.MEDIA_URL}/api/gw/file/{file_id}",
                headers={"X-Gw-Key": storage.MEDIA_KEY},
            )
        if res.status_code == 200:
            ct = res.headers.get("content-type", "application/octet-stream")
            return Response(
                content=res.content,
                media_type=ct,
                headers={"Cache-Control": "public, max-age=31536000, immutable"},
            )
    except Exception:
        pass

    await db.pool.execute("UPDATE users SET avatar_url = '' WHERE avatar_url = $1", f"/api/media/{file_id}")
    raise HTTPException(404, "Файл не найден")
