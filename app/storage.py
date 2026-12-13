"""Хранение картинок: S3-совместимое хранилище, а если оно не настроено, то локальная папка."""
import asyncio
import io
import logging
import re
import secrets

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from .config import settings

log = logging.getLogger("ichat")

# Формат определяется по содержимому файла, а не по имени и заголовку, которые присылает клиент
FORMATS = {
    "PNG": (".png", "image/png"),
    "JPEG": (".jpg", "image/jpeg"),
    "GIF": (".gif", "image/gif"),
    "WEBP": (".webp", "image/webp"),
}
MAX_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS

BASE_URL = settings.s3_public_url.rstrip("/") if settings.use_s3 else "/uploads"
_OWN_URL = re.compile(rf"^{re.escape(BASE_URL)}/(images|avatars)/[0-9a-f]{{24}}\.(png|jpg|gif|webp)$")

_client = None


def is_own_url(url: str) -> bool:
    """Принимаем в сообщениях только картинки, которые лежат в нашем хранилище."""
    return bool(_OWN_URL.fullmatch(url))


def _inspect(data: bytes) -> tuple[str, str]:
    try:
        with Image.open(io.BytesIO(data)) as img:
            fmt = img.format
            width, height = img.size
            img.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise HTTPException(400, "Файл не является картинкой")
    if fmt not in FORMATS:
        raise HTTPException(400, "Поддерживаются PNG, JPG, GIF и WEBP")
    if width * height > MAX_PIXELS:
        raise HTTPException(400, "Слишком большое разрешение картинки")
    return FORMATS[fmt]


def _s3():
    global _client
    if _client is None:
        import boto3
        from botocore.config import Config

        _client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint or None,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_key_id,
            aws_secret_access_key=settings.s3_secret,
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
        )
    return _client


def _write(key: str, data: bytes, content_type: str) -> None:
    if settings.use_s3:
        _s3().put_object(
            Bucket=settings.s3_bucket, Key=key, Body=data, ContentType=content_type,
            CacheControl="public, max-age=31536000, immutable",
        )
    else:
        path = settings.data_dir / "uploads" / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def _remove(key: str) -> None:
    if settings.use_s3:
        _s3().delete_object(Bucket=settings.s3_bucket, Key=key)
    else:
        (settings.data_dir / "uploads" / key).unlink(missing_ok=True)


async def save_upload(file: UploadFile, kind: str) -> str:
    """kind: 'images' или 'avatars'. Возвращает публичный URL."""
    data = await file.read(settings.max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "Пустой файл")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, f"Максимум {settings.max_upload_bytes // (1024 * 1024)} МБ")
    ext, content_type = await asyncio.to_thread(_inspect, data)
    key = f"{kind}/{secrets.token_hex(12)}{ext}"
    try:
        await asyncio.to_thread(_write, key, data, content_type)
    except Exception:
        log.exception("Не удалось сохранить файл")
        raise HTTPException(502, "Не удалось сохранить файл, попробуйте позже")
    return f"{BASE_URL}/{key}"


async def delete_file(url: str) -> None:
    if not url or not is_own_url(url):
        return
    try:
        await asyncio.to_thread(_remove, url[len(BASE_URL) + 1:])
    except Exception:
        log.warning("Не удалось удалить файл %s", url)
