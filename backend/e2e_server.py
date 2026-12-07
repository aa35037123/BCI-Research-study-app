"""Disposable backend for Playwright; no credentials or test records enter the repository."""
import io
import os
import secrets
import tempfile
from pathlib import Path

with tempfile.TemporaryDirectory(prefix='motor-study-e2e-') as directory:
    root = Path(directory)
    os.environ.update({
        'DJANGO_SETTINGS_MODULE': 'config.settings', 'DATABASE_URL': f'sqlite:///{root / "test.sqlite3"}',
        'MEDIA_ROOT': str(root / 'media'), 'DEBUG': 'true', 'SECRET_KEY': secrets.token_urlsafe(50),
        'ALLOWED_HOSTS': '127.0.0.1,localhost', 'CORS_ALLOWED_ORIGINS': 'http://127.0.0.1:8082',
    })
    import django
    django.setup()
    from django.core.management import call_command
    call_command('migrate', verbosity=0)
    codes = io.StringIO()
    call_command('seed_demo', stdout=codes)
    path = os.environ['MOTOR_STUDY_E2E_CODES']
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
        file.write(codes.getvalue())
    call_command('runserver', '127.0.0.1:8765', use_reloader=False)
