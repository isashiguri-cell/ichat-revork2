"""Загрузка и отдача картинок и голосовых сообщений через медиа-сервер."""
import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile

from .. import storage
from ..deps import active_user
from ..ratelimit import limits

router = APIRouter(prefix="/api", tags=["uploads"])


@router.post("/upload/image")
async def upload_image(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"upload:{user['id']}", 12, 60):
        raise HTTPException(429, "Слишком часто, подождите минуту")
    return {"image_url": await storage.save_upload(file, "images")}


@router.post("/upload/voice")
async def upload_voice(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"upload:{user['id']}", 15, 60):
        raise HTTPException(429, "Слишком часто, подождите минуту")
    url = await storage.save_upload(file, "voices")
    return {"voice_url": url}


@router.get("/media/{fid}")
async def get_media_file(fid: str):
    if not storage._MEDIA_URL_RE.fullmatch(f"/api/media/{fid}") or not storage.USE_MEDIA:
        raise HTTPException(404, "Файл не найден")
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.get(
            f"{storage.MEDIA_URL}/api/gw/file/{fid}",
            headers={"X-Gw-Key": storage.MEDIA_KEY},
        )
    if res.status_code != 200:
        raise HTTPException(404, "Файл не найден на медиа-сервере")
    return Response(
        content=res.content,
        media_type=res.headers.get("content-type", "application/octet-stream"),
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
