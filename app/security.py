"""Пароли, токены сессий, проверочный пример. Без зависимостей от FastAPI."""
import asyncio
import hashlib
import hmac
import os
import re
import secrets
import time

from .config import settings

USERNAME_RE = re.compile(r"^[a-z0-9_]{3,32}$")


def normalize_username(raw: str) -> str | None:
    """Приводит к нижнему регистру и проверяет. Возвращает None, если имя некорректно."""
    name = raw.strip().lower().lstrip("@")
    return name if USERNAME_RE.fullmatch(name) else None


# ---------- пароли (scrypt из стандартной библиотеки) ----------
_N, _R, _P = 2**14, 8, 1
_slots = asyncio.Semaphore(4)  # не даём одновременно считать много хешей (каждый ~16 МБ памяти)


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32, maxmem=64 * 1024 * 1024)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.scrypt(
            password.encode(), salt=bytes.fromhex(salt_hex), n=int(n), r=int(r), p=int(p),
            dklen=len(digest_hex) // 2, maxmem=64 * 1024 * 1024,
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except Exception:
        return False


_DUMMY_HASH = hash_password("dummy-password-for-timing")


async def hash_password_async(password: str) -> str:
    async with _slots:
        return await asyncio.to_thread(hash_password, password)


async def verify_password_async(password: str, stored: str | None) -> bool:
    """Если пользователя нет, всё равно считаем хеш, чтобы нельзя было узнать это по времени ответа."""
    async with _slots:
        ok = await asyncio.to_thread(verify_password, password, stored or _DUMMY_HASH)
    return ok and stored is not None


# ---------- токены сессий ----------
def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------- проверочный пример без хранения на сервере ----------
_CAPTCHA_TTL = 300
_used_captchas: dict[str, int] = {}


def _sign(payload: str) -> str:
    return hmac.new(settings.secret_key, payload.encode(), hashlib.sha256).hexdigest()[:32]


def make_captcha() -> dict:
    a, b = secrets.randbelow(14) + 2, secrets.randbelow(14) + 2
    exp = int(time.time()) + _CAPTCHA_TTL
    nonce = secrets.token_hex(6)
    sig = _sign(f"{exp}.{nonce}.{a + b}")
    return {"captcha_id": f"{exp}.{nonce}.{sig}", "question": f"Сколько будет {a} + {b}?"}


def check_captcha(captcha_id: str, answer: str) -> bool:
    now = int(time.time())
    for nonce, exp in [(n, e) for n, e in _used_captchas.items() if e < now]:
        del _used_captchas[nonce]
    try:
        exp_s, nonce, sig = captcha_id.split(".")
        exp = int(exp_s)
    except ValueError:
        return False
    if exp < now or nonce in _used_captchas:
        return False
    _used_captchas[nonce] = exp  # пример одноразовый: сгорает при любой попытке, иначе ответ можно подобрать
    answer = answer.strip()
    if not re.fullmatch(r"[0-9]{1,3}", answer):
        return False
    return hmac.compare_digest(sig, _sign(f"{exp}.{nonce}.{int(answer)}"))
