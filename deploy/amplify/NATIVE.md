# Amplify Gen 3 integration

The existing app is `motor-study-amplify-preview` in the Open Horizons project (`336064787891`), selected Region `us-east-2`. Always use `--profile motor-study-demo`; never use default credentials. Keep the Free Plan and existing capacity limits. Check spend status at AWS Settings → Billing. The selected Region appears under AWS Settings → View all projects → Overview → Additional Info → Region.

## What connects

The Expo web interface has an Amplify mode alongside its existing Django mode. Amplify authentication verifies passwords; private PostgreSQL tables store enrollment, consent, briefing completion, surveys, and legacy validated CSV exports, and private ZIP receipts. Experiment ZIP bodies stay in private S3. A small Node server authorizes each request through the caller's JWT before using its Amplify environment role. Privileged AWS credentials never enter the browser.

Provisioned `DEMO-…` and `RESEARCH-…` pseudonyms map to lowercase `ID@participants.invalid` login addresses. These reserved addresses do not receive mail. There is no self-enrollment screen. Creating an authentication user alone grants no study access. Participant and researcher enrollment are separate, operator-managed tables.

- Participant reads use row level security and expose only the caller's records. Browser roles have no write grants. Mutations pass through the Node API and service-only invoker functions.
- Consent is required for submissions. Withdrawal and submissions lock the same participant row so they cannot race. Withdrawal blocks future submissions and re-consent while retaining records for researcher review.
- CSV validation runs on the server: UTF-8 text, `.csv` filename, 2 MiB maximum, unique required headers, matching subject ID, one to three unique sessions (`OFF_nested`, `ON1`, `ON2`), finite metrics in `[0,1]`, and integer trial counts in `[1,1000000]`. Original CSV text stays private in PostgreSQL; these legacy CSV records are preserved separately from the new ZIP tracker.
- The Amplify community is a result board with pseudonymous contributor cards, each person's latest session results, and survey completion progress. It uses a fixed 30-day UTC cohort, excludes invited/withdrawn/non-sharing participants, and suppresses cards **and counts** below five sharing contributors. Experiment results are not averaged. Private survey answers and raw files are never included in cards.
- Researcher logins open a separate desk with status, survey answers, ZIP receipt progress and protected ZIP/legacy CSV downloads. Researcher membership cannot be added through the browser. This is a small review interface, not the Django Admin's full editing interface.
- Sessions stay in browser memory; reloading requires signing in again. This integration targets the web export. Existing Django mode remains available for native clients.

No Django records, passwords, original BCI data, models, or results are migrated automatically. Only synthetic demo data belongs here.

## Verification status — December 8, 2026

The integration is deployed to preview at https://preview-vpxh--motor-study-amplify-preview.amplify.app (researcher dashboard deployment `7f7l6ttmsv`; earlier ten-session schedule `lgvggdzu9x`; earlier ZIP tracker `8kt252pg11`; earlier survey/board deployment `2ya803kj8x`; initial board acceptance used `pwueapi4vh`, the original showcase used `h447zy5rai`, and the original integration acceptance used `4ulp2d63rz`). The [deployment monitor](https://us-east-2.console.aws.amazon.com/amplifygen3/apps/motor-study-amplify-preview/deployments/preview/7f7l6ttmsv) shows the researcher dashboard build. Production remains on `42k9z2eo3u`, the earlier disabled static preview.

Passed: TypeScript, four server validation/routing tests, full Expo/Node artifact build, three existing Django browser regressions, legacy disabled-preview browser smoke test, preview database security lint (no findings), empty-cohort aggregate execution, and deployed unauthenticated API/browser smoke checks. The lint skipped optional PL/pgSQL body analysis because `plpgsql_check` is unavailable; catalog and security checks ran.

**Authenticated cloud acceptance suite passed** after the user's explicit approval to create and delete disposable test users. It verified:

- Anonymous, forged-token and unenrolled access denial; participant A/B read isolation; denied direct writes, researcher self-enrollment, and service-only RPC calls.
- Consent gates, briefing completion, survey ranges and duplicate protection, participant-matching CSV validation, private upload persistence, and researcher-only downloads.
- Suppressed values and contributor counts at four contributors, visible summaries at five, equal participant weighting using the latest ON1 upload, and suppression after withdrawal. Withdrawn participants could neither submit nor re-consent.
- The deployed phone interface for participant login, survey submission, CSV upload and sign-out; the desktop researcher interface for record review and CSV download; no browser runtime errors.

All eight disposable authentication users and their study records were deleted by the test's cleanup block:

| Test login ID | Reserved login address |
| --- | --- |
| DEMO-CHECK-4D2C9FF2-1 | demo-check-4d2c9ff2-1@participants.invalid |
| DEMO-CHECK-4D2C9FF2-2 | demo-check-4d2c9ff2-2@participants.invalid |
| DEMO-CHECK-4D2C9FF2-3 | demo-check-4d2c9ff2-3@participants.invalid |
| DEMO-CHECK-4D2C9FF2-4 | demo-check-4d2c9ff2-4@participants.invalid |
| DEMO-CHECK-4D2C9FF2-5 | demo-check-4d2c9ff2-5@participants.invalid |
| DEMO-CHECK-4D2C9FF2-6 | demo-check-4d2c9ff2-6@participants.invalid |
| DEMO-OUTSIDER-4D2C9FF2 | demo-outsider-4d2c9ff2@participants.invalid |
| RESEARCH-CHECK-4D2C9FF2 | research-check-4d2c9ff2@participants.invalid |

A separate read-only check confirmed zero rows in all four study tables, zero authentication users matching this test run, and all empty-cohort values/counts suppressed again. Production was confirmed still on `42k9z2eo3u`.

At the end of that acceptance run, preview stayed available with no persistent demo logins. The owner subsequently requested the showcase accounts described below. Production deployment remains a separate step requiring approval.

## Public showcase accounts

At the owner's explicit request, preview now contains five persistent fictional participants, `DEMO-001` through `DEMO-005`, with private per-participant access and synthetic records. `DEMO-001` is the intentionally shared public showcase account. The login page displays its ID and code, explains that its records and changes are shared, and provides **Use demo login** to fill both fields. It has sample OFF/ON1/ON2 results plus pending briefing and survey tasks. The other four fictional participants have completed records, allowing summaries to display five contributors. All seeded CSVs identify their model as `fictional-demo`.

The only public access code is in `mobile/showcase.public.json`. The build includes the hint only when its backend URL exactly matches that file's preview backend; other environments get no public login hint. The four other codes and participant authentication IDs are stored in repository-root `.secrets/showcase-preview.json`, readable only by the local operator (mode 0600). That directory is ignored and excluded from both source-upload packagers. It contains participant credentials, not AWS credentials. Do not publish it.

The public identity has ordinary participant permissions. It cannot list other participants, promote itself to researcher, or call service-only functions. As the login page states, anyone using its published code can see and change that identity's fictional records. Existing withdrawal behavior remains: withdrawal excludes this participant from summaries and closes submissions; it is not silently reversed.

`mobile/scripts/provision-showcase.mjs --approved-showcase` is the operator provisioning command already authorized for these five accounts. It checks the named profile's project, targets preview only, refuses to replace unrelated existing accounts, seeds only missing records, and preserves visitor progress on reruns. It never creates researcher privileges, resets passwords, clears records, or reverses withdrawal. The public code is intentionally displayed by the owner's request; these are not private user accounts.

After deployment, run the read-only browser check from `mobile`:

```bash
node scripts/verify-showcase.mjs https://preview-vpxh--motor-study-amplify-preview.amplify.app
```

It checks phone and desktop login hints, exposes only one participant's credentials, verifies autofill and actual sign-in, displays synthetic results and five-person summaries, and signs out without modifying study records. The earlier `verify-amplify-preview.mjs` requires an empty cohort and will refuse this populated environment; never remove the showcase accounts just to run it.

Showcase validation passed on the deployed `h447zy5rai` build at 390px and 1440px: public hint and autofill, actual DEMO-001 sign-in, shared-account notice, 54.0% synthetic personal ON1 result, five contributors and 58% synthetic average ON1 accuracy, and sign-out, with no runtime errors. Each of the five logins was separately checked for owner-only reads and no researcher membership. Browser/source ZIP scans excluded all four private access codes; a build targeting a different backend excluded the public hint as well. Production was reconfirmed unchanged.

The Free Plan remains active with existing capacity settings. No plan upgrade, paid overages, extra AWS service, or production deployment is part of this showcase update.

## Expanded survey and community result board

The owner requested more survey questions and anonymous result cards **without comments**. The Amplify interface now uses eight 1–5 questions: focus, comfort, imagery clarity, instruction clarity, mental effort, fatigue, confidence distinguishing the imagery tasks, and app usability. These are custom fictional-demo questions, not a validated clinical instrument. One shared question bank, `mobile/shared/survey.json`, drives the form and server validation. All eight are required for a new completed submission; missing, fractional, string, or out-of-range responses are rejected by the server and database.

The new additive migration preserves original answers and submission timestamps. Earlier two-question surveys appear as 2 of 8 answered, with their saved focus/comfort answers locked. Participants can add the six new responses once; they cannot overwrite the original responses. Completed eight-question responses remain read-only. The survey dialog and researcher desk show the expanded responses. The Django mode keeps its original two-question survey.

The community board displays each sharing contributor under a separate randomly generated `Member-…` alias. Each card shows the latest uploaded session metrics and that contributor's survey progress, plus the board header's count and percentage of completed surveys. It does not compute or display an average experiment score. Only the alias, sanitized metric rows, and completion counts/rates are returned. Participant login/authentication IDs, survey answer values, filenames, raw CSVs, and exact submission timestamps are excluded server-side. Aliases provide pseudonymous sharing; distinctive shared results can still be recognized, especially for the explicitly public showcase identity.

New participants have sharing off. Consented participants can select **Share my results** or **Stop sharing my results** on Community. Withdrawal excludes the card regardless of stored sharing preferences. The board and its contributor/completion counts stay hidden below five eligible sharing contributors. The owner authorized enabling the five existing fictional showcase participants using `enable-showcase-board.mjs --approved-showcase-sharing`; do not rerun that setup to override a visitor's later opt-out. No original survey answers or upload records were rewritten.

The `study_dashboard_v2`, `study_action_v2`, and `study_forum` functions are invoker functions executable only by the signed server role. Existing owner-only table policies and browser write denial remain. Original v1 service functions are retained for deployment compatibility; the new interface does not use their experiment averages.

Validation passed: TypeScript, full Expo/Node build including the packaged question-bank JSON, five local server tests, all three Django browser regressions, database security lint (no findings; optional PL/pgSQL body analysis unavailable), and authenticated preview tests of all-eight validation/submission, original-answer/timestamp preservation, duplicate rejection, researcher review, private-by-default sharing, safe card fields, four/five contributor suppression, sharing restoration, and withdrawal exclusion. Phone/desktop showcase checks passed after the mutating privacy test completed. Run these cloud checks sequentially:

```bash
node scripts/verify-survey-board.mjs --approved-test-users
node scripts/verify-showcase.mjs https://preview-vpxh--motor-study-amplify-preview.amplify.app
```

The survey/board acceptance run deleted only these disposable users and their rows: `demo-board-914a26e8-a@participants.invalid`, `demo-board-914a26e8-b@participants.invalid`, and `research-board-914a26e8-r@participants.invalid`. It restored DEMO-001's original sharing setting and retained all five showcase participants and their progress.

## Three-day ZIP tracker — December 8, 2026

The owner requested a receipt tracker instead of personal accuracy analysis, one ZIP per selected day, files usually larger than 50 MB, removal of the per-upload fictional-data checkbox, and private preview storage with CloudWatch access logs. **My results** and Overview now show Offline Day 1, Online Day 1 and Online Day 2. Each successfully received ZIP adds one step (0%, 33%, 67%, 100%). Selecting a file or starting/cancelling a transfer does not mark a day received. The overall upload task completes only after all three receipts. Earlier CSV results remain stored and available to researchers/community cards; they do not count as ZIP uploads. No experiment analysis is performed on these archives.

Preview storage is `motor-study-zips-336064787891-us-east-2-an` in `us-east-2`, created in the account-regional namespace and connected as `study_experiment_zips` only to preview. The server receives `BUCKET_NAME` and `BUCKET_REGION` through that integration. No AWS credentials or privileged backend keys enter the browser. Bucket safeguards: default blocked public access and owner-enforced ACLs, versioning, SSE-S3 encryption with SSE-C blocked, HTTPS-only policy, ABAC tags, preview-origin CORS, and one-day cleanup of unfinished multipart uploads. `deploy/amplify/zip-storage-plan.json` records the approved configuration; `setup_zip_storage.py --approved` provisions it, preserving existing policy statements and local setup state. Do not rerun it to attach storage to production.

ZIPs are limited to **1 GiB each**, transferred directly from the browser to a private S3 staging key with a signed PUT. Upload URLs expire after one hour. The UI shows real transfer progress, retries a failed transfer twice from the beginning, and allows cancellation during transfer. Keep the page open; cross-reload resume is not implemented. Finalization checks object size and upload identity, then reads bounded ZIP metadata ranges using an ETag condition. It rejects incomplete/empty/encrypted ZIPs, unsupported compression, unsafe paths, duplicates, symlinks/special files and more than 5,000 entries. It does not extract files, validate scientific contents, verify every entry's CRC, or scan for malware.

After validation, an ETag-guarded server-side copy writes a separate immutable final key. Only the server can write final keys, so reusing a temporary upload URL cannot modify an accepted receipt's file. Only successful finalization saves a per-day receipt. A day cannot be silently replaced. Cancellation or invalid uploads do not advance the tracker. Temporary files are hidden on cleanup and expire after one day through the bucket lifecycle; noncurrent versions also expire after one day. Accepted current final files stay stored. S3 lifecycle cleanup is asynchronous. The earlier unfinished-multipart cleanup rule remains as a fallback, although this final flow uses direct PUTs.

Amplify's default scoped S3 integration grants basic object read/write/delete actions and does not grant version-specific reads/deletes. The final implementation stays within those permissions and keeps bucket versioning enabled. It does not switch the environment to full role permissions or introduce browser credentials. The additional fourth migration changes staging/final receipt keys; applied migrations remain unchanged.

The third additive migration defines RLS-protected upload sessions and receipts. Browser roles have selected metadata reads for their own rows and no writes or access to storage keys. Service-only invoker functions serialize consent/withdrawal and receipt completion. The authenticated server authorizes owner downloads and separately enrolled researcher downloads, returning signed URLs for immutable final keys that expire in five minutes. Treat these temporary URLs as private bearer links. New ZIPs are never placed in community cards or used to calculate accuracy. The public DEMO-001 identity remains intentionally shared, so files submitted using its public login are visible to other visitors using that same identity.

Access logging is configured through S3 → CloudWatch Logs vended delivery, using KMS encryption and **seven-day retention** at `/aws/vendedlogs/s3/motor-study-experiment-zips/S3_SERVER_ACCESS_LOGS`. Log delivery is asynchronous; configuration success does not imply that events have already arrived. These approved storage/logging/KMS resources consume Free Plan credits; the project remains on its existing plan with no upgrade or paid overages enabled. Keep preview and its approved storage available for the showcase.

To try it, open [preview](https://preview-vpxh--motor-study-amplify-preview.amplify.app), choose **Use demo login**, sign in, and open **My results**. Select **Upload ZIP** beside an experiment day, choose a fictional ZIP and upload it. Wait for **ZIP received** before moving on. Keep the page open during transfer. The showcase notice remains; the removed per-upload checkbox is no longer required.

Run the large-file acceptance test from `mobile` with the previously approved disposable-user lifecycle:

```bash
node scripts/verify-experiment-zips.mjs --approved-test-users
```

It removes only its own test users, database rows, S3 staging/final object versions and unfinished uploads. Run it before the read-only showcase browser check. Never delete the five showcase accounts to reset progress.

ZIP acceptance passed on deployment `8kt252pg11`: a real 52 MiB phone-browser direct upload, byte-for-byte private download, researcher download, owner isolation, denied browser writes/service RPCs, consent/withdrawal gates, duplicate-day protection, persistent 0→1→2→3 receipt progress, completion only at three days, no personal accuracy output or per-upload checkbox, cancellation/incomplete/malformed rejection, and protection against overwriting accepted files by reusing a staging URL. Phone and desktop produced no runtime errors. Security lint returned no findings after the fourth migration. Local checks passed TypeScript, eight server tests, the full hosting build and all three Django browser regressions. S3 access-log encryption and seven-day retention were verified; arrival of actual access-log events was not assumed.

The final acceptance run removed `demo-zip-7d42fefa-a@participants.invalid`, `demo-zip-7d42fefa-b@participants.invalid` and `research-zip-7d42fefa-r@participants.invalid`, their rows, and all their exact S3 staging/final versions and unfinished uploads. Earlier diagnostic runs also cleaned their disposable users with run IDs `4905d7bd`, `c9c13df8`, `a46d5f17`, and `88f51030` (A/B participants and R researcher for each). Read-only phone (390px) and desktop (1440px) checks passed for the public hint, sign-in, new tracker, five community cards and sign-out. No showcase account or original BCI record was deleted. Independent cleanup verification found zero disposable ZIP identities, zero object versions/delete markers and zero incomplete multipart uploads, and all five showcase participants remained. Preview and its approved private storage remain available; production remains on `42k9z2eo3u`.

## Ten scheduled experiment sessions

The owner expanded My results to **five offline and five online sessions**. The fictional calendar alternates Mondays from **October 19 to December 21, 2026**, **10:00–12:00 Central Time**, starting with Offline session 1 on 10/19 and Online session 1 on 10/26. The weekday labels use explicit calendar dates, so viewing the app in another time zone does not shift the appointment day. These dates are showcase appointments, not live reminders or upload deadlines.

`mobile/shared/experiment-days.json` defines the session keys, labels, dates, time ranges and time zone. The fifth additive migration embeds the same schedule in a service-only function, expands existing session/receipt day constraints, and exposes it via `study_dashboard_v4`. The cloud acceptance test compares the returned schedule to the shared file. Existing receipt identifiers remain unchanged, preserving any earlier offline_day1, online_day1 and online_day2 uploads. No existing ZIP, CSV, answer or participant is rewritten.

My results shows all ten sessions in date order with Offline/Online filters, uploaded counts for each type, dates/times and private ZIP controls. Overall progress advances 10% per saved receipt and the upload task completes only at ten. Three legacy-slot receipts now mean 30%, not a finished schedule. Overview shows the next two unreceived sessions with a View all sessions button. The upload dialog displays the selected session's date/time and allows changing sessions. The 1 GiB per-ZIP limit and consent, privacy, download and withdrawal rules remain.

Session schedule acceptance passed on preview deployment `lgvggdzu9x`: all ten slot keys were accepted, the database schedule matched the shared JSON, three receipts stayed at 30% with the upload task pending, and the task completed only at ten receipts. The 52 MiB phone-browser upload, persistence, exact private download, researcher review, cross-participant denial, invalid/cancelled/incomplete rejection, duplicate protection and withdrawn-submission gates passed. Phone (390px) and desktop (1440px) showcase checks passed: ten dated session cards, five-per-type filters, exact selected session/time in the ZIP dialog, public login and the unchanged five-card community, with no browser runtime errors. TypeScript, nine server tests, local/hosted builds and database security lint passed. The run removed only `demo-zip-0002259c-a@participants.invalid`, `demo-zip-0002259c-b@participants.invalid` and `research-zip-0002259c-r@participants.invalid`, along with their rows and exact staging/final S3 versions.

## Private researcher dashboard

Participants and researchers use the same app. **Researcher sign in** opens an email/password form; the existing participant ID/access-code flow and public DEMO-001 hint remain separate. Signing in queries the caller's owner-only `study_researchers` membership and routes enrolled researchers to the dashboard. Choosing the researcher form does not grant membership. The Node API independently validates the caller's JWT and researcher membership on every `/api/research/` request. Participant browser roles still cannot enroll themselves as researchers or read another participant's records directly.

The dashboard provides participant search, pending-survey/pending-upload/withdrawn filters, participant status, all eight survey answers with missing answers left explicit, the ten-session ZIP checklist, private ZIP and legacy CSV downloads, refresh, and a CSV export of survey answers/status and upload counts. This is a read-only review interface; it does not provide account deletion, enrollment editing, password disclosure or researcher-role management. CSV exports escape spreadsheet formulas and quotes. No new AWS resource, IAM permission mode or database migration is needed for this dashboard.

Researchers use a real email address and set their own password. `/?auth=reset` handles Amplify's emailed `?token=` link, removes the token from the visible URL after loading, validates confirmation and a 12–256 character password, and calls the existing authentication password-reset service. The sign-in form's **Set or reset password** button requests a fresh link with a generic response that does not reveal account existence. There is no public researcher registration screen. Password setup cannot add researcher membership.

The operator command below is for an email address explicitly approved by the project owner, and always targets preview with profile `motor-study-demo`. It creates a random initial password that is never stored or printed, checks that this identity is not a participant, enrolls the researcher, and requests a password-setup email to the app's trusted preview URL. The owner chooses their own password through that link. Rerunning preserves the existing account/password and does not resend automatically; `--resend-setup` explicitly requests another link. Only email, user ID and setup-request timestamps go in ignored mode-0600 `.secrets/researcher-preview.json`; they are excluded from deployment ZIPs and browser bundles. The command refuses to replace state belonging to a different researcher.

```bash
node scripts/provision-researcher.mjs --approved-researcher --email YOUR_APPROVED_RESEARCHER_EMAIL
```

Researcher access is deployed to preview on `7f7l6ttmsv` (December 11, 2026). TypeScript, the full local/hosted Amplify build, 11 server/export tests, all three existing Django browser regressions and local password-setup checks passed. Authenticated preview checks passed at 390px and 1440px: researcher email sign-in, participant rejection and self-enrollment denial, participant search, all eight survey answers, ten-session ZIP receipt review, exact private ZIP/legacy CSV downloads, survey CSV export, refresh/filters, sign-out and no browser errors. The password-setup page removed its URL token and validated password length without sending test emails. The two disposable test identities `demo-desk-d5b184eb@participants.invalid` and `research-desk-d5b184eb@participants.invalid`, their rows and exact S3 staging/final versions were removed. The read-only participant showcase checks also passed on phone and desktop with all five participants and community cards preserved.

The owner-approved permanent researcher identity is enrolled and a password-setup email was requested through Amplify. Only metadata is stored in the ignored local researcher record; no password is known or stored by this project. The owner completes the emailed link and signs in through Researcher sign in with their email and chosen password. If another link is needed, enter the email in that form and choose Set or reset password. Auth email delivery is asynchronous; API acceptance does not independently confirm arrival in the inbox. Production remains on `42k9z2eo3u`; the Free Plan and scoped integration permissions are unchanged.

After a preview deployment, run `node scripts/verify-researcher-dashboard.mjs --approved-test-users`. It creates only disposable participant/researcher identities, tests private survey/ZIP visibility and participant access denial, exercises phone/desktop researcher email sign-in, search, filters, private downloads, CSV export and sign-out, then removes its own rows, S3 staging/final versions and authentication identities. It never changes the five showcase participants or the permanent researcher's password and sends no test password-reset emails. Run the existing read-only `verify-showcase.mjs` afterward.

## Persistent survey and ZIP examples

At the owner's request, the researcher view now focuses on survey responses and experiment ZIPs. **Earlier CSV submissions** and its download buttons are removed from the interface. Earlier CSV records and protected backend downloads remain stored for compatibility; the **Export survey CSV** action remains available. Small ZIPs display their size in KB.

`mobile/scripts/seed-showcase-study-data.mjs --plan` prepares a read-only summary of the five existing fictional participants. With the owner's explicit request, `--approved-study-data` completes missing eight-question surveys while preserving saved responses and original submission timestamps, and adds only missing session archives. Target counts are 1, 2, 3, 4 and 10 ZIPs for DEMO-001 through DEMO-005, demonstrating partial and full completion. Invited/withdrawn participants are skipped; consent, sharing preferences, credentials and prior files are not reset. Reruns skip complete surveys and existing session receipts.

Each tiny ZIP contains `README.txt`, `session.json` and `synthetic-samples.csv`, explicitly identifying generated showcase values rather than measured EEG or scientific results. The fictional appointment date is separate from the actual upload timestamp. The seeder uses each participant's existing private login and the normal consent-checked upload/finalization endpoints; these are real private S3 objects and database receipts. It verifies every new download against its original bytes. A private audit record of IDs and hashes lives at ignored mode-0600 `.secrets/showcase-study-data-preview.json` without credentials. These persistent demonstration records must be preserved by tests that clean disposable users.

The simplified researcher view is deployed in preview on `6wzezmbo2l`. The requested seed completed all five surveys (including preservation of the four earlier two-question responses and original timestamps), added **20 ZIPs totaling 29,459 bytes**, and verified every new download byte-for-byte. Upload counts are DEMO-001: 1/10, DEMO-002: 2/10, DEMO-003: 3/10, DEMO-004: 4/10, DEMO-005: 10/10. All ZIPs have three explicitly fictional files. No older answer, CSV/ZIP record, sharing preference, access code or researcher account was replaced. Reload the preview and sign in as a researcher to load the new interface; an already-open page needs a full browser reload to remove the old panel.

Validation passed TypeScript, all 11 server/export tests, local and hosted builds, and authenticated 390px/1440px researcher checks: all five complete surveys and the 1/2/3/4/10 ZIP examples are visible; private ZIP downloads match their bytes; the earlier-CSV panel and download controls are absent; survey CSV export, search, refresh, filters and participant access denial still work. Read-only participant showcase checks passed afterward on both screen sizes, including all ten sessions and five anonymous community cards, without browser runtime errors. A second seed added zero surveys and zero ZIPs, confirming repeat runs preserve the completed data. The final dashboard test removed only `demo-desk-2ef91644@participants.invalid` and `research-desk-2ef91644@participants.invalid`, their records and exact S3 versions. Production remains on `42k9z2eo3u`; no paid-plan change was made.

## Console source upload

### Participant access-code setup

Participant usernames may contain 1–64 letters, numbers, underscores or hyphens,
starting with a letter or number. For example, `weichehsu` is valid. Matching is
case-insensitive. Role comes from operator-managed membership in
`study_participants` or `study_researchers`, independently of username spelling.
Existing `DEMO-` and `RESEARCH-` logins remain supported.

For an invited **fictional test participant**, create the Amplify Auth user on the
environment's active backend branch using their real delivery email and an
unshared, randomly generated initial password. Use the returned Auth user ID
to enroll them and record the private delivery address in one transaction:

```sql
begin;
insert into public.study_participants (owner_id, participant_id)
values ('<auth-user-id>', 'DEMO-101');
insert into public.study_participant_login_emails (owner_id, email)
values ('<auth-user-id>', '<lowercase auth email>');
commit;
```

Send the participant their assigned ID and the environment's sign-in URL.
They can enter their ID and choose **Set or reset access code**. Amplify sends
its built-in **Reset your password** email, which opens the participant
access-code screen. They then sign in using the assigned ID and the code
they chose. The login email is operator-managed and is never shown on
study records or the community board. Existing demo aliases remain valid.

From the repository root:

```bash
python3 deploy/amplify/package.py --amplify-native
```

This creates `deploy/amplify/out/motor-study-amplify-source.zip`, containing `amplify.jsonc`, additive SQL migrations, and the mobile/server source plus its lockfile. It excludes dependency folders, private environments, local databases, credentials, and generated artifacts. Packaging creates no AWS resources.

In the Amplify console, open the **existing app**, select **preview**, and upload this source ZIP:

1. Set the root directory to `./`.
2. Enable **Build**. This is source, unlike the earlier prebuilt static ZIP.
3. Use the build settings in `amplify.jsonc`: install `cd mobile && npm ci`; build `cd mobile && npm run build:amplify`; output `mobile/.amplify`.
4. Keep the existing database/authentication and capacity settings. Do not create another app or upgrade the plan.
5. Deploy to **preview**. Amplify applies `migrations/`, injects that environment's backend URL and publishable key, and builds matching browser and Node artifacts.

The old `package.py` without flags still generates a disabled static preview; `--api-url https://YOUR_DJANGO_ORIGIN` still generates a Django-connected static export. Those ZIPs require Build **off** and do not connect Amplify authentication.

## Local checks and deployment

Use Node **22.12 or later** (Node 24 matches the Amplify runtime):

```bash
cd mobile
npm ci
npm run typecheck
npm run test:server
# Build-only check: no network calls or privileged credentials are needed.
AMPLIFY_BACKEND_URL=https://example.invalid AMPLIFY_BACKEND_PUBLISHABLE_KEY=build-check-only npm run build:amplify
```

The placeholder build checks packaging only. Never publish that artifact; a cloud source build uses Amplify's injected real configuration. Expo dotenv loading is disabled for Amplify builds so a local `.env` cannot silently replace the target environment.

An equivalent CLI preview deployment, from the repository root:

```bash
/home/aa35037123/.local/bin/aws amplifygen3 deploy \
  --app motor-study-amplify-preview --env preview \
  --region us-east-2 --profile motor-study-demo
```

Deployments apply additive migrations before building the site. Never edit an applied migration; create a later one. A website rollback does not roll back database changes. Production is a separate, explicit approval step after preview validation.

## Authenticated preview acceptance test

`mobile/scripts/verify-amplify-preview.mjs` uses the named profile and refuses a different project. It requires an empty preview cohort for exact threshold checks and never clears existing records. After approval to create **and delete** temporary fictional test users, run from `mobile`:

```bash
node scripts/verify-amplify-preview.mjs --approved-test-users
```

It creates random disposable `DEMO-CHECK-…`, `DEMO-OUTSIDER-…`, and `RESEARCH-CHECK-…` logins, tests anonymous/unenrolled access, participant isolation, direct-write and RPC denial, consent, briefing, surveys, CSV validation, duplicate protection, researcher downloads, four/five-contributor suppression, latest ON1 weighting, withdrawal, and phone/desktop browser flows. Passwords exist only in process memory. Its `finally` block deletes only the users it created and their records; any cleanup failure names the affected login. No production users or data are touched. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when using a system Chrome instead of Playwright's installed browser.

After testing, keep or remove the preview environment through the console according to whether you want it available for further demos. Removing an environment deletes its database and users and requires explicit approval.
