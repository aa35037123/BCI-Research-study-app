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

The integration is deployed to preview at https://preview-vpxh--motor-study-amplify-preview.amplify.app (ZIP tracker deployment `8kt252pg11`; earlier survey/board deployment `2ya803kj8x`; initial board acceptance used `pwueapi4vh`, the original showcase used `h447zy5rai`, and the original integration acceptance used `4ulp2d63rz`). The [deployment monitor](https://us-east-2.console.aws.amazon.com/amplifygen3/apps/motor-study-amplify-preview/deployments/preview/8kt252pg11) shows the ZIP tracker build. Production remains on `42k9z2eo3u`, the earlier disabled static preview.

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

## Console source upload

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
