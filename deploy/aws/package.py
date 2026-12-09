#!/usr/bin/env python3
"""Build a secret-free, self-contained ZIP for upload to AWS CloudShell."""
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import zipfile

from template import build_template

ROOT = Path(__file__).resolve().parent
COMPANION = ROOT.parent.parent


def package(destination, web_dir):
    entries = {}
    backend = COMPANION / 'backend'
    for directory in ['config', 'study']:
        for path in (backend / directory).rglob('*'):
            if path.is_file() and path.suffix in ['.py', '.html'] and '__pycache__' not in path.parts:
                entries['backend/' + str(path.relative_to(backend))] = path
    for name in ['Dockerfile', '.dockerignore', 'manage.py', 'requirements.txt', 'requirements-deploy.txt']:
        entries['backend/' + name] = backend / name
    for path in web_dir.rglob('*'):
        if path.is_file():
            if path.name.startswith('.env') or path.suffix in ['.sqlite3', '.pem', '.key']:
                raise RuntimeError('Refusing to package a private file in the web export: ' + path.name)
            entries['web/' + str(path.relative_to(web_dir))] = path
    entries['web/demo/fictional-session_metrics.csv'] = COMPANION / 'examples/fictional-session_metrics.csv'
    entries['bootstrap.sh'] = ROOT / 'bootstrap.sh'
    if not (web_dir / 'index.html').is_file():
        raise RuntimeError('Expo web export is missing index.html.')
    payload = io.BytesIO()
    with tarfile.open(fileobj=payload, mode='w:gz') as archive:
        for name, path in sorted(entries.items()):
            if path.is_symlink():
                raise RuntimeError('Refusing to package a symlink: ' + str(path))
            archive.add(path, arcname=name, recursive=False)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED) as archive:
        prefix = 'motor-study-demo/'
        archive.writestr(prefix + 'stack.json', json.dumps(build_template(), indent=2))
        archive.writestr(prefix + 'payload.tar.gz', payload.getvalue())
        archive.write(ROOT / 'deploy.py', prefix + 'deploy.py')
        archive.write(ROOT / 'run.sh', prefix + 'run.sh')
        archive.write(ROOT / 'CLOUDSHELL.md', prefix + 'README.md')
    return destination


if __name__ == '__main__':
    env = {**os.environ, 'EXPO_PUBLIC_API_URL': '/', 'EXPO_PUBLIC_WEBSITE_PREVIEW': 'false', 'CI': '1'}
    subprocess.run(['npm', 'run', 'export:web', '--', '--clear'], cwd=COMPANION / 'mobile', env=env, check=True)
    output = package(ROOT / 'out/motor-study-demo.zip', COMPANION / 'mobile/dist')
    print('Prepared:', output)
    print('AWS resources created: none. No local database, uploads, environment files, or original BCI results are included.')
