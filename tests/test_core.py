"""Проверки модулей без FastAPI и БД: пароли, проверочный пример, лимиты."""
import time

from app import ratelimit, security


def test_username_normalization():
    assert security.normalize_username("  @Alex_Dev ") == "alex_dev"
    assert security.normalize_username("ab") is None
    assert security.normalize_username("привет") is None
    assert security.normalize_username("a b c") is None
    assert security.normalize_username("x" * 33) is None


def test_password_roundtrip():
    stored = security.hash_password("секрет123")
    assert security.verify_password("секрет123", stored)
    assert not security.verify_password("секрет124", stored)
    assert not security.verify_password("x", "мусор")
    assert security.hash_password("a") != security.hash_password("a")  # соль разная


def _solve(question: str) -> str:
    a, b = [int(t) for t in question.replace("?", "").split() if t.isdigit()]
    return str(a + b)


def test_captcha_ok_and_single_use():
    c = security.make_captcha()
    answer = _solve(c["question"])
    assert security.check_captcha(c["captcha_id"], answer)
    assert not security.check_captcha(c["captcha_id"], answer)  # повтор запрещён


def test_captcha_wrong_answer_burns_it():
    c = security.make_captcha()
    answer = _solve(c["question"])
    assert not security.check_captcha(c["captcha_id"], str(int(answer) + 1))
    assert not security.check_captcha(c["captcha_id"], answer)  # после ошибки пример недействителен


def test_captcha_tampering_and_garbage():
    c = security.make_captcha()
    exp, nonce, sig = c["captcha_id"].split(".")
    assert not security.check_captcha(f"{exp}.{nonce}.{'0' * 32}", _solve(c["question"]))
    assert not security.check_captcha("мусор", "5")
    assert not security.check_captcha("", "")
    expired = f"{int(time.time()) - 1}.abc.{'0' * 32}"
    assert not security.check_captcha(expired, "5")


def test_captcha_non_numeric_answers():
    c = security.make_captcha()
    assert not security.check_captcha(c["captcha_id"], "пять")
    c = security.make_captcha()
    assert not security.check_captcha(c["captcha_id"], "")


def test_token_hash_stable_and_unique():
    t1, t2 = security.new_token(), security.new_token()
    assert t1 != t2
    assert security.token_hash(t1) == security.token_hash(t1)
    assert security.token_hash(t1) != t1


def test_rate_limiter():
    rl = ratelimit.RateLimiter()
    assert all(rl.allow("k", 3, 60) for _ in range(3))
    assert not rl.allow("k", 3, 60)
    assert rl.allow("other", 3, 60)
    rl2 = ratelimit.RateLimiter()
    assert rl2.allow("k", 1, 0.05)
    assert not rl2.allow("k", 1, 0.05)
    time.sleep(0.06)
    assert rl2.allow("k", 1, 0.05)
