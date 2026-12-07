#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

study_python=''
for candidate in python3.12 python3.11 python3; do
  if command -v "$candidate" >/dev/null && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 10))'; then
    study_python="$candidate"
    break
  fi
done
if [[ -z "$study_python" ]]; then
  if ! command -v dnf >/dev/null; then
    echo 'Use AWS CloudShell, or install Python 3.10+ before running this command.' >&2
    exit 1
  fi
  sudo dnf install -y python3.12 python3.12-pip
  study_python=python3.12
fi
if [[ ! -x .tooling/bin/python ]]; then
  "$study_python" -m venv .tooling
fi
.tooling/bin/python -m pip install --quiet 'boto3>=1.44,<2'
exec .tooling/bin/python deploy.py "$@"
