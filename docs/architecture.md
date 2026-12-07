# Architecture and decisions

The companion is an independent consumer of the BCI project's **CSV format**, not its training code or real records. No scientific dependency is added to Django, and no app dependency is added to the analysis environment.

## Data flow

1. A researcher creates pseudonymous Django users/participant profiles, or runs the synthetic seed command. Creating a profile assigns briefing, survey, and upload tasks.
2. The Expo app authenticates using participant ID and access code. The server issues a time-limited DRF token. The app keeps it in memory.
3. Every participant query resolves the participant from `request.user`. Tasks, survey submissions, and file downloads are scoped to that owner. Staff access is required for researcher endpoints and Admin.
4. Survey submission and CSV upload run inside database transactions and lock the participant row where the database supports row locks. Task/status changes happen in the same transaction. SQLite is suitable for one developer; PostgreSQL provides row-level locking for a hosted backend.
5. Files receive random private keys. Metadata and a small validated summary are stored in the database. Files are delivered through authorized attachment responses, with no public media mount. Storage cleanup is attempted if persistence fails; a deployed system would also need an orphan cleanup/lifecycle job for crash recovery.
6. A shared aggregate service serves both UIs. It uses a server-defined enrollment period, excludes invited/withdrawn records, counts distinct contributing participants, and suppresses each metric below its threshold. Aggregate payloads contain no participant IDs, file names, session IDs, survey answers, or record lists.

## Core records

| Record | Stored information |
| --- | --- |
| Django User | Fictional participant ID and hashed access code, or researcher account/role |
| Participant | User relationship, one of five study statuses, enrollment timestamp |
| Task | Participant, briefing/survey/upload code, completion timestamp |
| Survey | Participant, two integer responses (1–5), submission timestamp |
| ExperimentUpload | UUID, participant, unique submission/session ID, timestamp, original filename, type, byte size, private storage key, validated session summaries |

The CSV adapter retains original bytes but only interprets `subject`, `session`, `window_balanced_accuracy`, `window_coverage`, and `n_trials`. It checks subject ownership and supports the existing OFF_nested/ON1/ON2 evaluation labels. Experiment means use ON1 only; OFF validation and held-out sessions should not be mixed into a single accuracy.

## Local and hosted boundaries

Local: Expo dev server → Django runserver → SQLite and private filesystem. The app supports browser preview with explicit CORS origins; the same React Native screens use the platform document picker on phones.

Future AWS: Expo client → HTTPS ALB → Gunicorn/ECS → RDS PostgreSQL and private S3. Infrastructure, credential issuance, production static hosting, shared rate-limit cache, operational retention, and deployment automation are intentionally not provisioned by this demo. The settings already expose the database and storage switch points.

For the requested quick demo, `deploy/aws/` instead prepares one small EC2 instance with a private CloudFront origin and an nginx front end. The Expo export uses same-origin API requests; SQLite and private uploads are mounted from the encrypted instance disk, preserving records across container restarts. Free Plan/account checks precede provisioning, and a timer stops compute after eight hours. The CloudFormation template and teardown are prepared locally; no live AWS deployment is implied by these files. See the CloudShell instructions before resource creation.

## Deliberate scope

Single study, researcher-issued access codes, no personal contact fields in app flows, no free-text survey fields, one immutable survey, and append-only uploads with unique submission IDs. Researchers may update study status in Admin. Withdrawal excludes contributions without deleting the owner's historical records. This is clearly disclosed in the participant flow.

Min-group suppression is not sufficient for real study privacy, especially with repeated releases or researcher knowledge. The default of five is a demonstration control rather than a research approval or guarantee of anonymity. All seed values are deterministic **synthetic** experiment values; only access codes are randomly generated. No original participant rows are read by seeding.
