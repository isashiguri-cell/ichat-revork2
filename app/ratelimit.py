"""Простой ограничитель частоты в памяти (подходит для одного процесса)."""
import time
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, limit: int, window: float) -> bool:
        now = time.monotonic()
        hits = self._hits[key]
        while hits and now - hits[0] > window:
            hits.popleft()
        if len(hits) >= limit:
            return False
        hits.append(now)
        if len(self._hits) > 20000:
            self._gc(now)
        return True

    def _gc(self, now: float) -> None:
        for key in [k for k, h in self._hits.items() if not h or now - h[-1] > 3600]:
            del self._hits[key]


limits = RateLimiter()
