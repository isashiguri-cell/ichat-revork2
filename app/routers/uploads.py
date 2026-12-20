"""Загрузка картинок, голосовых сообщений и видеокружочков."""
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from .. import storage
from ..deps import active_user
from ..ratelimit import limits

router = APIRouter(prefix="/api/upload", tags=["uploads"])


@router.post("/image")
async def upload_image(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"img:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком много загрузок, подождите минуту")
    url = await storage.save_upload(file, "images")
    return {"url": url}


@router.post("/voice")
async def upload_voice(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"voice:{user['id']}", 20, 60):
        raise HTTPException(429, "Слишком много голосовых сообщений, подождите минуту")
    url = await storage.save_upload(file, "voices")
    return {"url": url}


@router.post("/round")
async def upload_round_video(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"round:{user['id']}", 15, 60):
        raise HTTPException(429, "Слишком много видеокружочков, подождите минуту")
    url = await storage.save_upload(file, "rounds")
    return {"url": url}
