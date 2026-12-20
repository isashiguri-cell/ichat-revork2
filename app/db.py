"""Подключение к PostgreSQL (пул asyncpg) и создание схемы."""
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import asyncpg

from .config import settings

pool: asyncpg.Pool = None  # type: ignore[assignment]


def _clean_dsn(dsn: str) -> str:
    """Neon добавляет channel_binding=require, который asyncpg не понимает."""
    parts = urlsplit(dsn)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "channel_binding"]
    return urlunsplit(parts._replace(query=urlencode(query)))


async def init() -> None:
    global pool
    if not settings.database_url:
        raise RuntimeError("Не задана переменная окружения DATABASE_URL (строка подключения к PostgreSQL)")
    pool = await asyncpg.create_pool(
        _clean_dsn(settings.database_url),
        min_size=1,
        max_size=10,
        command_timeout=30,
        statement_cache_size=0,
    )
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    async with pool.acquire() as conn:
        await conn.execute("SELECT pg_advisory_lock(7000)")
        try:
            await conn.execute(schema)
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id BIGINT")
            await conn.execute("""
                UPDATE users
                SET public_id = 10000000 + floor(random() * 89999999)::bigint
                WHERE public_id IS NULL
            """)
            await conn.execute("""
                ALTER TABLE users
                ALTER COLUMN public_id SET DEFAULT (10000000 + floor(random() * 89999999)::bigint)
            """)
            await conn.execute(
                "UPDATE users SET role = 'admin', status = 'active', verified = TRUE WHERE lower(username) = 'ichat'"
            )
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS message_reactions (
                    message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    emoji TEXT NOT NULL,
                    PRIMARY KEY (message_id, user_id)
                )
            """)
        finally:
            await conn.execute("SELECT pg_advisory_unlock(7000)")


async def close() -> None:
    if pool is not None:
        await pool.close()
