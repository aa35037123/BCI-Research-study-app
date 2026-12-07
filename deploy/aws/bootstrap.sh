#!/usr/bin/env bash
set -euo pipefail

# Runs as root on the dedicated demo instance, never on the developer's machine.
dnf install -y docker nginx
systemctl enable --now docker
install -d -m 700 -o 10001 -g 10001 /var/lib/motor-study
cd /opt/motor-study

python3 - <<'PY'
import os
import secrets
from pathlib import Path

settings = '\n'.join([
    'DEBUG=false', 'SERVE_STATIC=true', 'SECRET_KEY=' + secrets.token_urlsafe(50),
    'DATABASE_URL=sqlite:////data/db.sqlite3', 'MEDIA_ROOT=/data/private-media',
    'USE_S3=false', 'ALLOWED_HOSTS=.cloudfront.net,localhost,127.0.0.1',
    'CORS_ALLOWED_ORIGINS=', 'CSRF_TRUSTED_ORIGINS=',
    'COMMUNITY_MIN_PARTICIPANTS=5', 'COMMUNITY_PERIOD_DAYS=30',
]) + '\n'
path = Path('/etc/motor-study.env')
path.write_text(settings)
path.chmod(0o600)
token = Path('/etc/motor-study-origin').read_text().strip()
assert len(token) == 64 and all(c in '0123456789abcdef' for c in token)
config = '''server {
    listen 80 default_server;
    server_name _;
    root /opt/motor-study/web;
    client_max_body_size 3m;
    if ($http_x_motor_study_origin != "ORIGIN_TOKEN") { return 403; }
    location ~ ^/(api|admin|health|static)(/|$) {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 65s;
    }
    location / {
        try_files $uri $uri/ =404;
        add_header X-Content-Type-Options nosniff always;
        add_header Referrer-Policy same-origin always;
    }
}'''.replace('ORIGIN_TOKEN', token)
# Replace the default nginx server, so no alternate public listener serves files.
Path('/etc/nginx/nginx.conf').write_text('''user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log;
pid /run/nginx.pid;
events { worker_connections 1024; }
http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    sendfile on;
    server_tokens off;
    include /etc/nginx/conf.d/*.conf;
}
''')
for old in Path('/etc/nginx/conf.d').glob('*.conf'):
    old.unlink()
Path('/etc/nginx/conf.d/motor-study.conf').write_text(config)
PY

docker build -t motor-study-api:demo backend
docker run --rm --env-file /etc/motor-study.env \
  -v /var/lib/motor-study:/data motor-study-api:demo python manage.py migrate --noinput
umask 077
docker run --rm --env-file /etc/motor-study.env \
  -v /var/lib/motor-study:/data motor-study-api:demo python manage.py seed_demo \
  > /root/motor-study-demo-codes.txt

cat > /etc/systemd/system/motor-study.service <<'UNIT'
[Unit]
Description=Motor Study synthetic demo API
Requires=docker.service
After=docker.service network-online.target
[Service]
Restart=always
RestartSec=5
ExecStartPre=-/usr/bin/docker rm -f motor-study-api
ExecStart=/usr/bin/docker run --rm --name motor-study-api --env-file /etc/motor-study.env -p 127.0.0.1:8000:8000 -v /var/lib/motor-study:/data motor-study-api:demo
ExecStop=/usr/bin/docker stop motor-study-api
[Install]
WantedBy=multi-user.target
UNIT

# Compute stops eight hours after bootstrap; teardown still removes other resources.
cat > /etc/systemd/system/motor-study-expire.service <<'UNIT'
[Unit]
Description=Stop the short-lived Motor Study demo instance
[Service]
Type=oneshot
ExecStart=/usr/sbin/shutdown -h now
UNIT
expiry=$(date -u -d '+8 hours' '+%Y-%m-%d %H:%M:%S UTC')
cat > /etc/systemd/system/motor-study-expire.timer <<UNIT
[Unit]
Description=Eight-hour Motor Study demo limit
[Timer]
OnCalendar=$expiry
Persistent=true
Unit=motor-study-expire.service
[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now motor-study.service motor-study-expire.timer
nginx -t
systemctl enable --now nginx
for attempt in $(seq 1 60); do
  if curl --silent --fail http://127.0.0.1:8000/health/ >/dev/null; then
    echo 'Motor Study bootstrap complete. Login codes are stored privately under /root.'
    exit 0
  fi
  sleep 2
done
echo 'API health check failed; inspect journalctl -u motor-study.service.' >&2
exit 1
