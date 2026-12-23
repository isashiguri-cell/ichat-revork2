"""Подключение к PostgreSQL (пул asyncpg) и схема релиза iChat 3.0."""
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

            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_until TIMESTAMPTZ")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS name_color TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS status_emoji TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS stealth_mode BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_cover TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by BIGINT")

            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS username TEXT")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS is_channel BOOLEAN NOT NULL DEFAULT FALSE")
            await conn.execute("ALTER TABLE chats ADD COLUMN IF NOT EXISTS pinned_message_id BIGINT")

            await conn.execute("""
                DELETE FROM messages
                WHERE chat_id IN (SELECT id FROM chats WHERE type = 'global' AND COALESCE(is_channel, FALSE) = FALSE)
            """)
            await conn.execute("""
                UPDATE chats
                SET is_channel = TRUE,
                    pinned_message_id = NULL,
                    title = CASE WHEN title = 'Общий чат' OR title = '' THEN 'iChat Official' ELSE title END,
                    description = CASE WHEN description = '' THEN 'Главный официальный канал iChat. Новости, обновления и анонсы от создателя.' ELSE description END
                WHERE type = 'global'
            """)

            await conn.execute("""
                UPDATE users
                SET role = 'admin', status = 'active', verified = TRUE,
                    premium_until = GREATEST(COALESCE(premium_until, '2099-01-01T00:00:00Z'::timestamptz), '2099-01-01T00:00:00Z'::timestamptz)
                WHERE lower(username) = 'ichat'
            """)
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS message_reactions (
                    message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    emoji TEXT NOT NULL,
                    PRIMARY KEY (message_id, user_id)
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS promo_codes (
                    code TEXT PRIMARY KEY,
                    days INT NOT NULL DEFAULT 30,
                    uses_left INT NOT NULL DEFAULT 1,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS promo_redemptions (
                    code TEXT NOT NULL REFERENCES promo_codes(code) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    ip TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (code, user_id)
                )
            """)
            await conn.execute("""
                CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_redemptions_code_ip
                ON promo_redemptions (code, ip) WHERE ip <> ''
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS user_stickers (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    image_url TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS user_gifts (
                    id BIGSERIAL PRIMARY KEY,
                    to_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    from_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    gift_emoji TEXT NOT NULL,
                    gift_name TEXT NOT NULL,
                    comment TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS user_stories (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    media_url TEXT NOT NULL,
                    caption TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours')
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS story_views (
                    story_id BIGINT NOT NULL REFERENCES user_stories(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    PRIMARY KEY (story_id, user_id)
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS polls (
                    id BIGSERIAL PRIMARY KEY,
                    chat_id BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
                    creator_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    question TEXT NOT NULL,
                    options JSONB NOT NULL,
                    is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS poll_votes (
                    poll_id BIGINT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    option_idx INT NOT NULL,
                    PRIMARY KEY (poll_id, user_id)
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS support_tickets (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    category TEXT NOT NULL DEFAULT 'general',
                    subject TEXT NOT NULL DEFAULT 'Обращение в поддержку',
                    status TEXT NOT NULL DEFAULT 'ai',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

            await conn.execute("""
                CREATE TABLE IF NOT EXISTS support_messages (
                    id BIGSERIAL PRIMARY KEY,
                    ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
                    sender_type TEXT NOT NULL DEFAULT 'user',
                    sender_name TEXT NOT NULL DEFAULT '',
                    text TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
        finally:
            await conn.execute("SELECT pg_advisory_unlock(7000)")

async def close() -> None:
    if pool is not None:
        await pool.close()
