"""Хранение картинок, голосовых сообщений и видеокружочков: внешний медиа-сервер iChat, S3 или диск."""
import asyncio
import io
import logging
import os
import re
import secrets

import httpx
from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from .config import settings

log = logging.getLogger("ichat")

FORMATS = {
    "PNG": (".png", "image/png"),
    "JPEG": (".jpg", "image/jpeg"),
    "GIF": (".gif", "image/gif"),
    "WEBP": (".webp", "image/webp"),
}
MAX_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS

MEDIA_URL = os.environ.get("MEDIA_SERVER_URL", "").strip().rstrip("/")
MEDIA_KEY = os.environ.get("MEDIA_SERVER_KEY", "").strip()
USE_MEDIA = bool(MEDIA_URL and MEDIA_KEY)

BASE_URL = settings.s3_public_url.rstrip("/") if settings.use_s3 else "/uploads"
_OWN_URL = re.compile(rf"^{re.escape(BASE_URL)}/(images|avatars|voices|rounds)/[0-9a-f]{{24}}\.(png|jpg|gif|webp|webm|ogg|mp3|m4a|wav|mp4)$")
_MEDIA_URL_RE = re.compile(r"^/api/media/([0-9a-f]{32})$")

_client = None


def is_own_url(url: str) -> bool:
    """Принимаем в сообщениях только файлы из нашего хранилища."""
    if not url:
        return True
    return bool(_MEDIA_URL_RE.fullmatch(url)) or bool(_OWN_URL.fullmatch(url))


def _inspect_audio(data: bytes) -> tuple[str, str]:
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return ".webm", "audio/webm"
    if data.startswith(b"OggS"):
        return ".ogg", "audio/ogg"
    if data.startswith(b"RIFF") and data[8:12] == b"WAVE":
        return ".wav", "audio/wav"
    if data.startswith(b"ID3") or (len(data) > 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):
        return ".mp3", "audio/mpeg"
    if len(data) > 12 and data[4:8] == b"ftyp":
        return ".m4a", "audio/mp4"
    raise HTTPException(400, "Неподдерживаемый формат голосового сообщения")


def _inspect_video(data: bytes) -> tuple[str, str]:
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return ".webm", "video/webm"
    if len(data) > 12 and data[4:8] == b"ftyp":
        return ".mp4", "video/mp4"
    raise HTTPException(400, "Поддерживаются видеокружочки WEBM и MP4")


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
    """kind: 'images', 'avatars', 'voices' или 'rounds'. Возвращает публичный URL."""
    limit_bytes = max(settings.max_upload_bytes, 16 * 1024 * 1024) if kind == "rounds" else settings.max_upload_bytes
    data = await file.read(limit_bytes + 1)
    if not data:
        raise HTTPException(400, "Пустой файл")
    if len(data) > limit_bytes:
        raise HTTPException(413, f"Максимум {limit_bytes // (1024 * 1024)} МБ")

    if kind == "voices":
        ext, content_type = _inspect_audio(data)
    elif kind == "rounds":
        ext, content_type = _inspect_video(data)
    else:
        ext, content_type = await asyncio.to_thread(_inspect, data)

    # 1. Отправка на внешний медиа-сервер ichat-media
    if USE_MEDIA:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.post(
                    f"{MEDIA_URL}/api/gw/upload",
                    headers={"X-Gw-Key": MEDIA_KEY},
                    files={"file": (f"{kind}{ext}", data, content_type)},
                )
            payload = res.json()
            if res.status_code == 200 and payload.get("ok") and payload.get("id"):
                return f"/api/media/{payload['id']}"
        except Exception:
            log.exception("Не удалось отправить файл на медиа-сервер")
            if kind != "rounds":
                raise HTTPException(502, "Не удалось сохранить файл на медиа-сервере")
        if kind != "rounds":
            raise HTTPException(502, "Медиа-сервер отклонил загрузку")

    # 2. Запасной вариант — S3 или локальный диск
    key = f"{kind}/{secrets.token_hex(12)}{ext}"
    try:
        await asyncio.to_thread(_write, key, data, content_type)
    except Exception:
        log.exception("Не удалось сохранить файл")
        raise HTTPException(502, "Не удалось сохранить файл, попробуйте позже")
    return f"{BASE_URL}/{key}"


async def delete_file(url: str) -> None:
    if not url:
        return
    m = _MEDIA_URL_RE.fullmatch(url)
    if m and USE_MEDIA:
        fid = m.group(1)
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                await client.delete(
                    f"{MEDIA_URL}/api/gw/file/{fid}",
                    headers={"X-Gw-Key": MEDIA_KEY},
                )
        except Exception:
            log.warning("Не удалось удалить файл %s с медиа-сервера", url)
        return

    if not _OWN_URL.fullmatch(url):
        return
    try:
        await asyncio.to_thread(_remove, url[len(BASE_URL) + 1:])
    except Exception:
        log.warning("Не удалось удалить файл %s", url)
