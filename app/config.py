"""Настройки приложения. Всё берётся из переменных окружения."""
import logging
import os
import secrets
from pathlib import Path

log = logging.getLogger("ichat")


def _flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    return default if raw is None else raw.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    def __init__(self) -> None:
        self.database_url = os.getenv("DATABASE_URL", "").strip()

        secret = os.getenv("SECRET_KEY", "").strip()
        if not secret:
            secret = secrets.token_urlsafe(32)
            log.warning("SECRET_KEY не задан: сгенерирован временный (проверочные примеры сбросятся при перезапуске)")
        self.secret_key = secret.encode()

        self.debug = _flag("DEBUG", False)
        # На Render всегда https, поэтому cookie по умолчанию только по https.
        # Для локального запуска по http поставь COOKIE_SECURE=0.
        self.cookie_secure = _flag("COOKIE_SECURE", True)
        self.session_days = int(os.getenv("SESSION_DAYS", "30"))
        self.max_upload_bytes = int(float(os.getenv("MAX_UPLOAD_MB", "5")) * 1024 * 1024)

        # Локальные загрузки (если S3 не настроен). На Render без диска они пропадают.
        self.data_dir = Path(os.getenv("DATA_DIR", "data"))

        # S3-совместимое хранилище: Cloudflare R2, Backblaze B2, Supabase Storage и т.д.
        self.s3_bucket = os.getenv("S3_BUCKET", "").strip()
        self.s3_endpoint = os.getenv("S3_ENDPOINT_URL", "").strip()
        self.s3_region = os.getenv("S3_REGION", "auto").strip()
        self.s3_key_id = os.getenv("S3_ACCESS_KEY_ID", "").strip()
        self.s3_secret = os.getenv("S3_SECRET_ACCESS_KEY", "").strip()
        # Публичный адрес бакета, по которому браузер получает картинки
        self.s3_public_url = os.getenv("S3_PUBLIC_URL", "").strip()

    @property
    def use_s3(self) -> bool:
        return bool(self.s3_bucket and self.s3_key_id and self.s3_secret and self.s3_public_url)


settings = Settings()
