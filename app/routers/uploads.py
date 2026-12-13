"""Загрузка картинок для сообщений."""
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from .. import storage
from ..deps import active_user
from ..ratelimit import limits

router = APIRouter(prefix="/api", tags=["uploads"])


@router.post("/upload/image")
async def upload_image(file: UploadFile = File(...), user: dict = Depends(active_user)):
    if not limits.allow(f"upload:{user['id']}", 12, 60):
        raise HTTPException(429, "Слишком часто, подождите минуту")
    return {"image_url": await storage.save_upload(file, "images")}
