# Research Study App

A phone-friendly participant space for the thumb vs. pinkie BCI portfolio project. Participants complete a briefing and short survey, upload a synthetic experiment export, and view their own results alongside community summaries. Researchers use the private Amplify dashboard (or Django Admin in local Django mode) to review survey responses, session progress and private uploads.

**This is a portfolio demo with fictional participants and synthetic experiment values. It is not approved for collecting real research or health data. Do not import the original study participants or their results into this app.** The original BCI workflow and `results_v4/` remain in the separate `BCI-EEG-Classification` repository.

This repository is self-contained. Its backend, mobile app, dependency manifests and lockfile, migrations, synthetic examples, tests, documentation, and AWS deployment tools all live here. It does not import BCI code or require the BCI repository to run. Install dependencies with the commands below; an existing local `.venv/` and `node_modules/` are development artifacts and are ignored by Git.

```text
Research-study-app/
├── backend/       Django API, Admin, migrations, requirements, Dockerfile
├── mobile/        Expo app, package lockfile, browser tests
├── examples/      Fictional CSV exports
├── deploy/aws/    CloudShell deployment, template, packaging, tests
└── docs/          Architecture, AWS guide, screenshots
```

![Desktop participant dashboard using synthetic records](docs/screenshots/desktop.png)

[Phone layout preview](docs/screenshots/phone.png)

For the deployed Amplify preview, see [the current integration guide](deploy/amplify/NATIVE.md). Its **My results** tab tracks ten scheduled experiment ZIP receipts (five offline and five online sessions, with fictional dates and times), with direct ZIP uploads up to 1 GiB, an eight-question survey, and opt-in anonymous community cards. The Django setup and CSV workflow documented below remain available separately.

## Repository inspection and fit

The original `BCI-EEG-Classification` project is Python, with a shell runner and a scientific Python environment. There was no existing web service, mobile app, or database to extend. The following paths describe that original repository; they are format/methodology context, not runtime dependencies of this app.

| Existing path | Role |
| --- | --- |
| `bci/` | EEG loading, causal preprocessing and repair, features, model selection, decoders, controller, replay, metrics, and report generation |
| `run_v4.sh`, `run_project.py` | Environment/data checks and analysis entry points |
| `research/` | OFF-only model-family exploration and diagnostic results |
| `demo_bci.py`, `demo/` | Desktop replay of the BCI experiment and glove response |
| `results_v4/` | Saved reference CSV tables, JSON reports/provenance, figures, timelines, and model bundles |
| `configs/`, `tests/`, `docs/` | Analysis configuration, regression tests, and methodology |

The existing workflow trains a subject-specific decoder on **OFF recordings only**, using chronological validation. EEG passes through causal 4–40 Hz filtering, trailing 1-second windows, quality control and channel repair, local Laplacian and Welch log-PSD features, Fisher feature selection, and shrinkage LDA. Frozen models produce P(pinkie) at 1/16-second intervals when replaying ON1/ON2 recordings. The controller turns those outputs into trial outcomes. Tables, statistical comparisons, plots, and provenance are exported afterward. Online data must never enter training, and inference must remain causal.

`bci/pipeline.py` writes `results_v4/tables/session_metrics.csv` (the matching source is in `bci/report.py`). It has `subject`, `session`, `window_balanced_accuracy`, `window_coverage`, `n_trials`, and additional metric/provenance columns. We reuse that CSV format; the app does not invent another classifier output format. Other existing exports include `run_metrics.csv`, controller tables, `summary.json`, compressed window CSVs, and model bundles. These are outside this small app's upload scope. **No pickle/joblib, raw EEG/XDF, or executable uploads are accepted.**

The companion lives in its own folder and environment: Expo/TypeScript for the participant app and Python/Django/DRF for the backend. SQLite is the default because the project has no PostgreSQL infrastructure; `DATABASE_URL` supports PostgreSQL when wanted. The scientific Python dependencies are not imported or changed.

## Local setup

Use Python 3.10+ for this app and Node **20.19.4+** (Node 20.20.2 was used here). The original BCI project retains its own Python requirements. Commands below start from this **Research-study-app repository root**.

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python -c 'from pathlib import Path; import secrets; p=Path(".env"); p.write_text(p.read_text().replace("SECRET_KEY=\n", "SECRET_KEY=" + secrets.token_urlsafe(50) + "\n"))'
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 0.0.0.0:8000
```

The seed command prints newly generated access codes once. Save them locally. No fixed passwords or tokens are committed. To generate new codes later:

```bash
python manage.py seed_demo --reset-access-codes
```

Resetting codes invalidates participant API tokens. It also rotates the demo researcher's password. Ordinary seeding is idempotent: it preserves existing progress, passwords, and uploads. Data is stored in ignored `db.sqlite3` and `private-media/` paths. No cloud credentials are needed.

### Participant app

In a second terminal:

```bash
cd mobile
npm ci
cp .env.example .env
npm run web
# Or start the native development server:
npm start
```

Open the browser URL printed by Expo (normally `http://localhost:8081`). This React Native app supports browser, Android, and iOS layouts. Expo SDK 54 is deliberately pinned for the installed Node 20 environment; use an SDK 54-compatible development client or Expo Go build. The current app-store Expo Go may require a newer SDK. A simulator/development build is an alternative (`npx expo run:ios` or `npx expo run:android`, with the corresponding native toolchain installed). Native device execution was not validated in this environment.

For a physical phone, set `EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:8000` in `mobile/.env`, add that IP to the backend's `ALLOWED_HOSTS`, and restart both servers. Android emulator usually uses `http://10.0.2.2:8000`; add `10.0.2.2` to `ALLOWED_HOSTS`. iOS simulator normally uses `http://localhost:8000`. The phone and computer must be on the same network. Browser origins must appear explicitly in `CORS_ALLOWED_ORIGINS`. Development HTTP is local only; a deployed app must use HTTPS.

For Django mode, only `EXPO_PUBLIC_API_URL` is needed in the mobile environment. Expo public variables are bundled into the app; never put secrets in them. The separate [Amplify Gen 3 web integration](deploy/amplify/NATIVE.md) injects its environment's public backend URL and publishable key during the source build. It requires Node 22.12 or later (Node 24 recommended) and does not migrate Django records or passwords.

## Demo walkthrough

1. Sign in as **DEMO-001** with its generated access code. This participant starts active with the briefing complete, a survey pending, and no uploads.
2. Complete the two-question survey. Its task and personal survey status update after the server confirms persistence.
3. Upload `examples/fictional-session_metrics.csv` with a session ID such as `demo-session-01`. Confirm that it is fictional. The file uses the existing export's column names, with explicitly synthetic values and DEMO-001 as `subject`.
4. See the upload confirmation, personal OFF/ON1/ON2 summaries, and all tasks complete. The same dashboard includes community summaries derived from seeded records.
5. Try **DEMO-008** for a consented account, **DEMO-009** for an invited account that needs the demo participation statement, and **DEMO-010** for a withdrawn account. DEMO-002 through DEMO-007 start completed with synthetic survey and upload records.
6. Open `http://localhost:8000/admin/` as **demo-researcher**, using the generated researcher password. Participant rows show status, task counts, survey status, and upload counts. Open a participant to see completed/pending tasks and their survey. Experiment uploads show participant, session, timestamp, name, MIME type, size, summaries, and an authorized download link. The Admin home links to aggregate community summaries.

IDs are pseudonyms; access codes prevent impersonation by guessing a sequential ID. Researcher authentication is separate from participant login. Tokens remain in app memory and expire after 12 hours by default. Reloading the app requires signing in again; explicit sign-out revokes the token on the server. If sign-out cannot reach the server, the app reports the error so revocation can be retried.

### Upload rules

- UTF-8 `.csv`, maximum 2 MiB by default (`MAX_UPLOAD_BYTES`). File extension, declared type, actual content, required headers, values, and file size are checked on the server.
- Required existing columns: `subject`, `session`, `window_balanced_accuracy`, `window_coverage`, `n_trials`. Additional original export columns are preserved in the private file but not interpreted. The provided synthetic example contains a subset of the existing export's columns.
- Every row must match the authenticated fictional participant ID. One unique row per `OFF_nested`, `ON1`, or `ON2`; one to three rows per file. Multi-subject exports must be split into **synthetic, single-participant** exports for this demo.
- Accuracy and coverage must be finite numbers from 0 to 1; trial counts must be positive integers. Blank metrics, NaN, and infinity are rejected.
- A session ID identifies an upload, not a CSV row. It is unique per participant, uses 1–64 letters/numbers/underscores/hyphens, and can group all three evaluation sessions in one file. Reusing it returns a conflict rather than silently replacing a file.
- Original study exports are inspected for structure only. The seed does not import any original rows. Merely renaming real subjects does not make real data suitable for this demo.

Files get random storage keys, are never executed, and have no public media route. Participants can access their own uploads only; staff can download through an authenticated endpoint. Downloads use attachment disposition, `nosniff`, and no caching. Deleting a file from storage manually leaves its metadata available but makes its download unavailable.

## Privacy and aggregation

`COMMUNITY_MIN_PARTICIPANTS` defaults to **5** and `COMMUNITY_PERIOD_DAYS` defaults to **30**. The server defines one UTC calendar-day window, including today. There are no client-supplied participant, subgroup, or time filters. Every metric returns its period and, when releasable, a distinct participant count.

The enrollment cohort includes fictional participants who joined within this window and have consented; invited and withdrawn participants are excluded. Task completion counts tasks completed in the window over the cohort's assigned tasks. Survey completion counts submitted surveys in the window over the same cohort. Their threshold uses the cohort size, including pending responses.

ON1 balanced accuracy has an **independent** threshold based on the number of participants with an ON1 upload in the window. The latest uploaded ON1 row per participant is used with equal participant weighting; OFF and ON2 are not mixed with it. Multiple uploads cannot inflate the group count. Every result is computed from persisted records, never a UI constant.

When a metric has too few participants, the API omits its numerical value and count (`null`) and both UIs show: **“Not enough responses to show a community summary.”** Raising the minimum above the demo cohort size demonstrates suppression. A cohort of five does not automatically release an experiment average based on one upload.

Suppression is a basic portfolio safeguard, not differential privacy or an approved research anonymization scheme. Repeated releases can reveal changes over time. A real deployment would need an approved protocol, release policy, access review, retention/deletion rules, and appropriate security review. Withdrawal closes submissions and removes a record from aggregates, but does not delete existing personal records.

## API overview

Participant calls use `Authorization: Token <token>`. Researcher Admin uses Django's session authentication with CSRF protection. All API and Admin responses are private and non-cacheable. There is no public participant listing or participant-ID selector.

| Method and path | Purpose |
| --- | --- |
| `POST /api/auth/login/` | `{participant_id, access_code}` → token; participant accounts only |
| `POST /api/auth/logout/` | Revoke the signed-in account's token |
| `GET /api/me/` | Own status, tasks, survey, upload metadata, parsed summaries, and community summaries |
| `POST /api/me/consent/` | `{agree: true}`; invited → consented |
| `POST /api/me/tasks/{task_id}/complete/` | Complete own briefing; survey/upload tasks complete via submission |
| `GET, POST /api/me/survey/` | Own survey; submit `{focus: 1..5, comfort: 1..5}` once |
| `GET, POST /api/me/uploads/` | Own upload metadata; multipart `{session_id, synthetic_only: true, file}` |
| `GET /api/uploads/{uuid}/download/` | Own file, or any file for authenticated staff |
| `POST /api/me/withdraw/` | `{confirm: true}`; withdraw and close submissions |
| `GET /api/community/` | Aggregates only; signed-in participants or staff |
| `GET /api/research/community/` | Same aggregate payload; staff only |
| `/admin/`, `/admin/community/` | Researcher records and aggregate view |

After consent, submitting a task makes the participant active. Completing all three tasks makes them completed. Withdrawn users retain read access but cannot submit or re-consent. Researchers can manage status in Admin. Every participant operation resolves ownership from the authenticated account, including tasks and downloads; request-supplied participant IDs cannot change ownership. Login is rate limited to 20 attempts/hour/IP, with authenticated API access limited to 300 calls/hour/account. Local limits use Django's in-process cache.

## Architecture and AWS path

See [architecture and decisions](docs/architecture.md).
For the current deployment status, prepared container, and first-deployment sequence, see [AWS deployment guide](docs/aws-deployment.md). No AWS endpoint has been created yet.
To use the Amplify Create app screen, see [Amplify upload instructions](deploy/amplify/README.md). Its dedicated prebuilt ZIP can publish the website preview first; a deployed Django API is required for the complete study workflow. The optional Amplify database/authentication checkbox does not deploy this backend.
For a short Free Plan demo, the [CloudShell deployment package](deploy/aws/CLOUDSHELL.md) uses one small server with persistent SQLite/uploads and a private CloudFront origin. It includes an account/credit check, an eight-hour server stop, and an explicit teardown command. The managed ECS/RDS design below is an optional later deployment.

```mermaid
flowchart LR
    BCI[Existing Python BCI workflow] --> CSV[session_metrics.csv format]
    Synthetic[Synthetic demo export] --> Mobile[Expo participant app]
    CSV -. format reference only .-> Synthetic
    Mobile -->|Token-authenticated HTTPS API| API[Django + DRF]
    Researcher[Researcher browser] -->|Session + CSRF| Admin[Django Admin]
    Admin --> APIData[Shared study models and aggregate service]
    API --> APIData
    APIData --> DB[(SQLite locally / PostgreSQL later)]
    APIData --> Files[Private local files / S3 later]
```

No cloud resources are created. The supplied backend Dockerfile runs Gunicorn and serves collected Admin static files using WhiteNoise. A future AWS deployment can run that image behind an HTTPS ALB on ECS/Fargate, use RDS PostgreSQL via `DATABASE_URL`, and use a private S3 bucket by setting `USE_S3=true`, `AWS_STORAGE_BUCKET_NAME`, and region. Install `requirements-deploy.txt` for Gunicorn, PostgreSQL, S3, and static-serving adapters. `AWS_S3_ENDPOINT_URL` optionally supports an S3-compatible endpoint. The authenticated API streams downloads rather than exposing object keys or public URLs.

Use an ECS task role for S3 and Secrets Manager for `SECRET_KEY`/database configuration; never embed AWS keys. Set `DEBUG=false`, exact `ALLOWED_HOSTS`, HTTPS `CSRF_TRUSTED_ORIGINS`, and explicit browser CORS origins. The supplied production settings require HTTPS, secure cookies, HSTS, and a stable secret. Trust `X-Forwarded-Proto` only behind a proxy that overwrites it. The Dockerfile collects Admin static files at build time and enables WhiteNoise to serve them. Outside that image, enable `SERVE_STATIC=true` with deployment dependencies installed, or serve collected files through a separate static server/CDN. Run database migrations as a release task. Add a shared cache for multi-worker throttling, request-body limits at the proxy, private network access for RDS, backups, monitoring that excludes study contents/tokens, and file lifecycle handling before any real deployment. Expo builds use the deployed API URL; an optional browser export can be hosted separately.

## Validation

```bash
cd backend
source .venv/bin/activate
python manage.py check
python manage.py test study
python manage.py makemigrations --check --dry-run

cd ../mobile
npm run typecheck
npx expo install --check
npm run export:web
npx playwright install chromium  # once, unless a browser executable is supplied
npm run test:e2e
```

If Chrome is already installed, use `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/google-chrome npm run test:e2e`. The browser tests start their own backend, database, private media directory, and synthetic credentials in temporary paths. They do not touch your demo database. Ports 8765 and 8082 must be free. The web build generated by the tests points to their temporary backend; run `npm run export:web` afterward to rebuild using your normal environment.

Backend tests cover authentication, token expiry/revocation, participant isolation, researcher access, CSV content/type/size/identity validation, downloads, consent, task/survey completion, withdrawal, configurable thresholds, per-metric suppression, period exclusions, latest-result weighting, and idempotent synthetic seeding. Browser tests exercise survey and upload persistence, researcher download, mobile navigation, withdrawal, and delayed-response isolation between signed-in accounts against a real disposable backend. Screenshots are written to `/tmp`. Native bundle export is also possible with `npx expo export --platform ios --platform android`; native runtime/device testing requires the relevant environment.

Validated during implementation: **44 original BCI tests** and **3 browser integration tests** passed, along with the backend suite (now eight tests, including load-balancer readiness). TypeScript checking and web, Android, and iOS JavaScript bundle exports passed. Native devices and an AWS deployment were not exercised.

The original BCI project's tests remain separate: run `python -m pytest -q` inside `BCI-EEG-Classification` using its scientific Python environment. They are not needed to run or test this app. No original analysis code or reference results were modified.

## Files and assumptions

- `backend/`: settings, migrations, study models, scoped API, validated CSV adapter, aggregation service, researcher Admin, seed command, tests, and deployment dependency option.
- `mobile/`: Expo/TypeScript participant app, API client, environment example, dependency lockfile, and browser integration tests.
- `examples/`: explicitly fictional CSV using the existing export columns.
- `deploy/aws/`: CloudFormation generation, CloudShell wrapper, deployment package builder, account/credit checks, teardown, and deployment tests.
- `docs/architecture.md`: data boundaries, tradeoffs, and deployment considerations.
- All app dependencies are declared in `backend/requirements*.txt` and `mobile/package.json`/`package-lock.json`; the BCI classifier and results remain outside this repository.

This is one fictional study with three tasks and one survey, with access codes issued by a researcher/seed command. There is no self-registration, email recovery, live EEG capture, classifier execution, automated import of existing participant records, or cloud provisioning. A session ID labels a submission batch, while CSV `session` labels the BCI evaluation. CSV is intentionally the only accepted export because the existing project already provides suitable session-level metrics.
