#!/usr/bin/env python3
"""Export an Amplify-compatible prebuilt website ZIP. Does not create AWS resources."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urlsplit
import zipfile

ROOT = Path(__file__).resolve().parent
APP_ROOT = ROOT.parent.parent


def validated_api_url(value):
    parts = urlsplit(value)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment or parts.path not in ['', '/']:
        raise argparse.ArgumentTypeError('Use the deployed Django HTTPS origin only, such as https://your-api.example.com. Do not include credentials, /api/, or a query string.')
    return value.rstrip('/')


def zip_website(web_dir, destination):
    if not (web_dir / 'index.html').is_file():
        raise RuntimeError('The web export must include index.html at its root.')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(web_dir.rglob('*')):
            if path.is_file():
                if path.is_symlink() or path.name.startswith('.env') or path.suffix in ['.sqlite3', '.pem', '.key']:
                    raise RuntimeError('Refusing to publish a private file: ' + str(path.relative_to(web_dir)))
                archive.write(path, str(path.relative_to(web_dir)))
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--api-url', type=validated_api_url, help='Existing deployed Django HTTPS origin. Omit to publish an explicitly labeled website preview with sign-in disabled.')
    mode.add_argument('--amplify-native', action='store_true', help='Package source, Node API, and migrations for the existing Amplify Gen 3 backend. Console Build must be checked.')
    args = parser.parse_args()
    if args.amplify_native:
        output = ROOT / 'out' / 'motor-study-amplify-source.zip'
        output.parent.mkdir(parents=True, exist_ok=True)
        excluded = {'node_modules', '.expo', 'dist', '.amplify', '.secrets', 'test-results', 'playwright-report', '__pycache__'}
        sources = [APP_ROOT / 'amplify.jsonc', *(APP_ROOT / 'migrations').glob('*.sql')]
        sources += [path for path in (APP_ROOT / 'mobile').rglob('*') if path.is_file() and not any(part in excluded for part in path.relative_to(APP_ROOT / 'mobile').parts) and not path.name.startswith('.env')]
        with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(sources):
                if path.is_symlink() or path.suffix in ['.pem', '.key', '.sqlite3']:
                    raise RuntimeError('Refusing to package private or linked file: ' + str(path))
                archive.write(path, str(path.relative_to(APP_ROOT)))
        print('Amplify Gen 3 source ZIP:', output)
        print('Existing app, preview environment: Build CHECKED; root ./; use amplify.jsonc build settings.')
        print('Contains additive database migrations. Test preview before considering production.')
        print('No AWS resources have been created by this command.')
        return
    env = {**os.environ, 'CI': '1', 'EXPO_NO_DOTENV': '1', 'EXPO_PUBLIC_BACKEND_MODE': 'django', 'EXPO_PUBLIC_API_URL': args.api_url or '/', 'EXPO_PUBLIC_WEBSITE_PREVIEW': 'false' if args.api_url else 'true'}
    with tempfile.TemporaryDirectory(prefix='motor-study-amplify-') as directory:
        subprocess.run(['npm', 'run', 'export:web', '--', '--clear', '--output-dir', directory], cwd=APP_ROOT / 'mobile', env=env, check=True)
        filename = 'motor-study-amplify.zip' if args.api_url else 'motor-study-amplify-preview.zip'
        output = zip_website(Path(directory), ROOT / 'out' / filename)
    print('Amplify website ZIP:', output)
    print('Console: Build unchecked; Root directory ./; Framework Other; leave Add a database and authentication unchecked.')
    print('Configured Django API: ' + args.api_url if args.api_url else 'Website preview only: study server is not connected, and sign-in is disabled.')
    print('No AWS resources have been created by this command.')


if __name__ == '__main__':
    main()
