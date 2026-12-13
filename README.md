# iChat

FastAPI + PostgreSQL + S3-совместимое хранилище. Интерфейс: обычные HTML/CSS/JS в `frontend/`.

## Запуск на Render
1. Создай бесплатную базу PostgreSQL (Neon или Supabase) и скопируй строку подключения в `DATABASE_URL`.
2. Создай бакет в Cloudflare R2 или Backblaze B2, включи публичный доступ и заполни `S3_*` (см. `.env.example`).
3. В Render добавь переменные окружения: `DATABASE_URL`, `SECRET_KEY`, `S3_*`.
4. Тип сервиса Docker, порт Render задаёт сам. Health check path: `/healthz`.
5. **Первый зарегистрированный пользователь автоматически становится админом.** Зарегистрируйся сразу после деплоя.

## Локально
```
pip install -r requirements.txt
export DATABASE_URL=postgresql://... COOKIE_SECURE=0 DEBUG=1
uvicorn app.main:app --reload
```
С `DEBUG=1` документация API доступна на `/docs`. Тесты: `python -m pytest tests`.

## Ограничения
- Лимиты частоты и проверочные примеры хранятся в памяти, поэтому запускай один процесс (по умолчанию так и есть).
- Старая база `messenger.db` не переносится: начинаем с чистой.
