FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt "psycopg[binary]>=3.2,<4"
COPY backend backend
COPY data data
COPY scripts scripts
COPY alembic.ini .
ENV APP_ENV=production
CMD ["sh","-c","python -m alembic upgrade head && python -m uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8177}"]
