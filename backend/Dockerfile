FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_SETTINGS_MODULE=config.settings \
    DEBUG=false \
    SERVE_STATIC=true

WORKDIR /app
COPY requirements.txt requirements-deploy.txt ./
RUN python -m pip install --no-cache-dir -r requirements-deploy.txt \
    && groupadd --gid 10001 study \
    && useradd --uid 10001 --gid study --no-create-home study

COPY config ./config
COPY study ./study
COPY manage.py ./
# Static collection requires no database connection, AWS access, or persisted secret.
RUN DEBUG=true USE_S3=false DATABASE_URL=sqlite:///:memory: python manage.py collectstatic --noinput

USER 10001:10001
EXPOSE 8000
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "2", "--timeout", "60", "--access-logfile", "-", "--error-logfile", "-"]
