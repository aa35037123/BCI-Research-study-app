# Research study app context

This repository is the self-contained companion study app for the separate BCI-EEG-Classification repository. Keep original BCI training, replay code, and results unchanged.

## AWS project

- Project: Open Horizons; AWS project account ID: 336064787891.
- App: motor-study-amplify-preview; region: us-east-2; environment: production.
- ARN: arn:aws:amplifygen3:us-east-2:336064787891:app/motor-study-amplify-preview.
- Use the named AWS profile motor-study-demo explicitly for AWS commands. Do not use ambient/default credentials or the unrelated account 138590510393.
- AWS CLI: /home/aa35037123/.local/bin/aws.
- Website: https://motor-study-amplify-preview.amplify.app.
- Backend: https://motor-study-amplify-preview.backend.amplify.app.
- Read current state with aws amplifygen3 env get --app motor-study-amplify-preview --env production --region us-east-2 --profile motor-study-demo.
- User wants a small demo with $0 cash spending. Do not upgrade plans or enable paid overages.
- User prefers managing and deploying through the Amplify web console. Local tooling supports that workflow.
- help_level: HIGH, explicitly selected by the user. Explain each step and its purpose, suggest better options when useful, and keep moving on authorized work. Do not ask for this preference again.

## Current implementation and remaining work

The Expo web app supports the original Django API and a separate Amplify Gen 3 mode. amplify.jsonc builds the Expo export plus a Node API; migrations/ defines private participant, survey, upload and researcher tables, RLS, and service-only invoker functions. The Node API verifies caller JWTs before privileged actions, validates legacy CSV content and ZIP structure, and serves protected community summaries and researcher downloads. See deploy/amplify/NATIVE.md. Node 22.12+ is required; Node 24 matches hosting.

deploy/amplify/package.py without flags still produces a disabled static preview; --api-url produces a Django-connected static export. --amplify-native produces motor-study-amplify-source.zip for a console source deployment with Build enabled. Amplify injects the target environment backend URL and publishable key during the source build. Never publish the placeholder configuration used only for local packaging checks.

The native integration has been deployed only to the separate preview environment. Production remains on the earlier disabled static preview. No Django passwords or study records are migrated. Synthetic DEMO-/RESEARCH- IDs map to reserved participants.invalid login aliases; authentication users also need operator-managed enrollment. The acceptance script mobile/scripts/verify-amplify-preview.mjs requires approval to create and delete disposable test users and never clears an existing cohort. The user approved that lifecycle and keeping preview available; the authenticated cloud acceptance suite passed on December 8, 2026, and all eight disposable logins and their records were deleted. See deploy/amplify/NATIVE.md for results. Keep applied migrations byte-for-byte unchanged.

The user subsequently explicitly requested five persistent fictional showcase participants and one public login hint. DEMO-001 through DEMO-005 are now provisioned in preview with synthetic records. mobile/showcase.public.json intentionally contains the public DEMO-001 code; build-amplify.mjs displays it only for that exact preview backend. This is an explicitly shared demo identity, never a researcher identity. Other codes remain in the ignored, mode-0600 .secrets/showcase-preview.json and must not appear in browser bundles, ZIPs, logs, or commits. Preserve these five accounts and their visitor progress. Do not delete them to rerun the older empty-cohort acceptance suite; use verify-showcase.mjs for the populated showcase. No production deployment is authorized.

Preserve pseudonymous participant IDs, private per-participant data access, validated private uploads, cohort privacy suppression below five contributors, and clearly synthetic demo records when implementing Amplify integration. Never put privileged AWS credentials in browser code or commit local auth caches.

The owner subsequently requested eight survey questions and a forum-style community of anonymous result cards without comments, replacing experiment averages in the Amplify web interface. The second additive migration adds six nullable legacy-compatible survey fields, versioned eight-question completion, per-participant community aliases and opt-in sharing. New participants default to private. The five synthetic showcase participants were explicitly enabled for sharing; preserve later sharing choices. Only sanitized latest session metrics and survey progress may appear on the board, never login/auth IDs, answer values, filenames, raw CSVs or exact submission timestamps. The five-contributor threshold still applies. The current server uses study_dashboard_v4/study_action_v2/study_forum; old service functions remain for compatibility. The Django mode retains its original two-question/aggregate behavior. Use verify-survey-board.mjs for expanded-form, legacy-preservation and sharing/privacy acceptance tests, followed SEQUENTIALLY by verify-showcase.mjs; concurrent tests can observe the deliberately suppressed board. Disposable test users are cleaned up without deleting the five showcase accounts.

The owner now requested a receipt-only My results tracker for Offline Day 1, Online Day 1 and Online Day 2, one ZIP per day, with no personal accuracy analysis or per-upload fictional-data checkbox. They confirmed files usually exceed 50 MB and explicitly approved creating private bucket motor-study-zips-336064787891-us-east-2-an in us-east-2, connecting it ONLY to preview, and CloudWatch S3 access logs. The setup script deploy/amplify/setup_zip_storage.py --approved secured the bucket (blocked public access, owner-enforced, versioning, SSE-S3, HTTPS, ABAC, preview-only CORS, one-day temporary/noncurrent-version expiry and abort incomplete multipart after one day) and encrypted seven-day CloudWatch access-log delivery. Keep these approved resources and preview available; never upgrade the plan or enable paid overages. No production deploy is authorized.

The third additive migration adds owner-only ZIP receipts and upload sessions; study_dashboard_v3 retains the existing survey/board while making the upload task require all three days. Browser file bodies go directly to private S3 using a signed direct PUT to a private staging key (one-hour expiry, maximum 1 GiB per ZIP); the server validates bounded ZIP central-directory metadata without extracting/analyzing experiment contents and guards validation and copy with the staging ETag, copies accepted files to an immutable server-only experiments key, and saves a receipt only after success. The fourth additive migration changes staging/final key handling without editing the third migration. This uses the S3 integration’s default scoped GetObject/PutObject/DeleteObject permissions; do not switch to full role permissions. Version-specific operations are not available to this runtime. Temporary/current staged objects and noncurrent versions expire after one day; accepted current final files are retained. Signed owner/researcher downloads expire after five minutes. ZIPs must be unencrypted, standard store/deflate, with at most 5,000 safe entries; symlinks, unsafe paths and duplicate entries are rejected. This checks archive structure, not scientific validity, contents or malware. Legacy CSVs and community cards are preserved; old CSVs do not count as the three new ZIP receipts. Django mode retains its existing CSV workflow. mobile/scripts/verify-experiment-zips.mjs --approved-test-users exercises large uploads, progress and privacy and deletes only its disposable users, S3 versions and multipart uploads. Preserve all five showcase participants.

ZIP tracker validation passed on preview deployment 8kt252pg11: real 52 MiB direct browser upload, 0/3 through 3/3 progress, persistent receipts and exact private downloads, researcher access, owner isolation, duplicate/consent/withdrawal gates, invalid/incomplete/cancelled upload rejection, and immutable final files despite staging URL reuse. Phone/desktop showcase checks passed; TypeScript, eight server tests, hosted build, three Django browser regressions and database security lint passed. All disposable ZIP users and their staging/final versions were removed; an independent check found zero leftover ZIP test identities, bucket versions/delete markers or unfinished multipart uploads, with all five showcase participants preserved. Production stays on 42k9z2eo3u. See deploy/amplify/NATIVE.md for details.

The owner subsequently requested at least five offline and five online scheduled experiments on My results. The current shared schedule now has ten alternating Monday sessions from October 19 through December 21, 2026, 10:00–12:00 America/Chicago, explicitly fictional. Keep the original keys offline_day1/online_day1/online_day2 so their uploaded ZIP receipts remain valid. A fifth additive migration expands both day constraints and adds service-only study_experiment_schedule/study_dashboard_v4; the server now calls v4 and the upload task requires all ten receipts. The browser uses the dashboard schedule with the bundled shared JSON as fallback, with per-session upload controls, overall ten-step progress and Offline/Online filters. Compact Overview shows the next two unreceived sessions plus View all sessions. The upload dialog preselects the session and offers Change session. Keep the 1 GiB cap, private staging/final storage, survey/community behavior and all five showcase accounts. Updated ZIP acceptance tests check that three uploads remain only 30% complete, all ten are needed, and all temporary rows/files/users are removed.

Ten-session schedule validation passed on preview deployment lgvggdzu9x: TypeScript, nine server tests, full local/hosted builds, database security lint, real 52 MiB transfer/private download checks and all ten session receipts. Three receipts remain 30% and only ten complete the upload task. Phone/desktop checks passed dates/times, ten cards, per-type filters, exact modal selection and unchanged public showcase/community behavior. Disposable run 0002259c participants A/B and researcher R and all their exact staging/final S3 versions were removed. No production deploy or paid-plan change was made.

The owner requested private researcher access in the same app and provided their real researcher email privately in chat. The prepared researcher interface uses a separate Researcher sign in form with email/password; participant ID/access-code login remains available. Only existing backend study_researchers membership grants access; selecting the form never grants permissions. Keep this a read-only dashboard for participant search/filter, private survey answers, ten-session upload checklist, private ZIP/legacy CSV download, refresh and survey CSV export. No account-deletion or role-management UI is authorized. CSV exports escape spreadsheet formulas. A password-setup page at /?auth=reset consumes and removes the URL token and lets the user choose their own password. Do not publish researcher credentials or the owner's email in browser code, public demo hints or source ZIPs. The operator script mobile/scripts/provision-researcher.mjs --approved-researcher --email EMAIL uses the named profile and preview only, stores metadata (never passwords) in ignored mode-0600 .secrets/researcher-preview.json, and requests the owner-approved password-setup email. verify-researcher-dashboard.mjs --approved-test-users checks access boundaries, UI and downloads and cleans only its disposable users/files. Existing five showcase participants and all previous work must be preserved. Local AWS login renewal was explicitly approved by the owner on December 11, 2026; do not ask for permission for that same renewal again.

Researcher access was deployed to preview on December 11, 2026, deployment 7f7l6ttmsv. The owner-approved real-email researcher identity is enrolled; a password-setup email was requested and only non-password metadata is kept in .secrets/researcher-preview.json (0600). The owner chooses their own password. Never reset or expose it, publish their email in client config, delete this persistent identity, or replace it with a public RESEARCH access-code hint. Existing participant/public demo login remains separate. Authenticated cloud tests passed at 390px/1440px for researcher email sign-in, participant denial/self-enrollment denial, private survey answers, ten-session receipt review, exact ZIP/legacy CSV downloads, survey CSV export, search/refresh/filter/sign-out, and password form validation/token cleanup, with no browser errors. Disposable identities demo-desk-d5b184eb@participants.invalid and research-desk-d5b184eb@participants.invalid and their exact files/rows were removed. The read-only public showcase checks passed; all five participants remain. TypeScript, 11 server/export tests, local/hosted builds and three Django browser regressions passed. Production remains 42k9z2eo3u, and the Free Plan/scoped permissions are unchanged. Do not repeat an initial setup-email request or alter the owner's password just to rerun tests.

The owner requested hiding Earlier CSV submissions in the researcher web view and adding persistent fictional survey/ZIP examples. Remove that legacy submission list and its download controls from ResearcherDesk only; preserve the underlying earlier CSV records/API and keep survey CSV export. Small archive sizes should display KB instead of rounded 0.0 MB. The additive operator script mobile/scripts/seed-showcase-study-data.mjs --plan reads existing state; --approved-study-data fills only missing survey answers and uploads only missing session ZIPs for the five known showcase identities, through participant-authenticated APIs and the existing signed private storage flow. Upload counts are 1/2/3/4/10 for DEMO-001 through DEMO-005 (20 small archives total). Every ZIP contains explicit fictional README/session metadata and generated samples, never real EEG or original research data. Preserve earlier survey values/timestamps, earlier ZIP/CSV records, consent/withdrawal and sharing choices. Invited/withdrawn identities are skipped; never reset access codes or the permanent researcher's password. Audit metadata/hashes are stored in ignored mode-0600 .secrets/showcase-study-data-preview.json. These are persistent demo files, not disposable test fixtures; future test cleanup must not remove them.

The simplified researcher view is live on preview deployment 6wzezmbo2l. All five showcase surveys are complete (8/8); 20 ZIPs totaling 29,459 bytes were uploaded through the normal private upload flow and downloaded byte-for-byte. Existing answers/timestamps and records were preserved; a second seed changed nothing. TypeScript, 11 server/export tests, builds, authenticated phone/desktop researcher checks and subsequent read-only participant showcase checks passed. Researcher tests confirm the earlier-CSV section is absent while survey CSV export and protected ZIP downloads work. Disposable dashboard test users and their exact files were removed; never remove these persistent showcase archives. Production remains 42k9z2eo3u.

<!-- BEGIN AWS Agent Toolkit rules -->
# AWS Guidance for the new AWS experience

This user has signed up for the new AWS experience. This experience lets you sign into AWS using a social provider and requires the following additional context.

Where this guidance conflicts with the project's own instructions, the project's instructions take precedence.

## Context

### Terminology:

- Say "project" instead of "account" — a project contains an AWS account and settings for sharing with other collaborators
- Say "team member" instead of "IAM user" — users are invited by email, not created or federated in IAM
- Say "AWS Settings" when referring to management tasks at [settings.aws.com](https://settings.aws.com/) (project management, billing, team members, spend limits). Users view their actual AWS resources in the AWS Management Console.
- Say "selected Region" when referring to the user's Region — not "home Region"
- The user has a managed IAM experience. This includes a managed service control policies (SCP) and resource control policies (RCP) that govern the use of AWS. They will still need to use IAM to create policies to let services work with each other. If there are questions about the SCPs or RCPs, go to the documentation at https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html

### Constraints:

- All projects share a single AWS Region determined by the user's contact address. Resources cannot be created in other Regions
- When developing:
  - MUST create all Regional resources in the project's assigned Region
  - You CAN create AWS WAF and Cloudwatch Logs resources in us-east-1 when there are global resources (like a global WAF instance) that require a connection to dependencies in us-east-1. You should not use these for any other reason, because resources in the selected Region will provide lower cost (due to no cross-Region traffic), increased availability (due to no cross-Region traffic), and easier manageability (due to not needing to look in another Region). When you need to do an inventory of resources, you need to look in both the selected Region and us-east-1 for Cloudwatch Logs or WAF resources.
  - MUST NOT attempt to create Lambda, API Gateway, or other Regional resources in any other Region
  - MUST direct users to confirm their Region in AWS Settings > View all projects > Overview > Additional Info > Region. If the user cannot confirm their Region, check in ~/.aws/config
  - MUST NOT use Lambda@Edge — excluded from both Lambda and CloudFront
  - MUST NOT use CloudFormation StackSets — no multi-account or multi-Region deployments
  - MUST NOT attempt cross-Region actions — no cross-Region replication for DynamoDB/S3/RDS, no multi-Region KMS keys
  - MUST NOT use Route 53 cross-Region routing — geolocation, latency-based, and failover routing policies are not available
  - CloudFront is a global service and its actions ARE allowed in `us-east-1`. A user can create a CloudFront distribution pointing to their project-region Lambda function URL or API Gateway. However, Lambda and API Gateway themselves MUST NOT be created in `us-east-1` — they must be in the project Region.
  - Reduced availability in `eu-north-1` specifically: Amazon Rekognition, Amazon Textract, Amazon Personalize, AWS App Runner are not available in that Region.
- IAM permissions for human access are managed by AWS. Don't assign roles to team members unless absolutely necessary
- The user may have a spend limit if they are on the paid plan. The limit that pauses their project if it's exceeded. If resources suddenly become inaccessible, ask if they have a spend limit configured. Only project owners can modify a spend limit.
- When developing:
  - MUST ask about spend limit status if the user reports sudden "Access Denied" errors on operations that previously worked
  - MUST direct users to check spend status in AWS Settings > Billing
  - MUST check if a user has upgraded their account to the paid plan
  - MUST ask the user if they want to clean up the successfully created resources or keep them to reduce cost
- The user sets up billing, creates spend limits, and retrieves and pays invoices in AWS Settings. The user creates budgets and optimizes their costs in the AWS Billing and Cost Management console
- Not all AWS services are available. If a service isn't working, do the following:
  1. Run the command `aws freetier get-account-plan-state`
  2. If accountPlanType": "FREE", check the [Free Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-free-tier) next,
  3. If accountPlanType": "PAID", check the [Paid Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-paid-plan).
  4. If neither list shows the service, check the [Not supported for this experience list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#unsupported-services). The user will need to activate advanced features to access this service.
- Users can activate advanced AWS services and capabilities for their account.
- For any AWS task or question — building, configuring, migrating, debugging, or operating a service, writing SDK code, authoring CDK/CloudFormation, or answering how a service works — first call `aws___search_documentation` with topic `agent_skills` and load the matching skill with `aws___retrieve_skill`. Do this even when you believe you know the answer: skills carry current service behavior that your training may not. Prefer the skill's guidance over general knowledge. Skip it only for work that does not involve AWS.

### Help level

- help_level (required): LOW, MEDIUM, or HIGH. While a user is building, you MUST ask the user: "How much guidance would you like from me? Low (I only flag security risks), medium (I ask a couple of clarifying questions if something seems off), or high (I explain what I'm doing, suggest alternatives, and flag best practices)."

You CAN update this rule file to save a user's help_level.

Constraints for each level:

**LOW:**

- MUST follow all constraints in this context file
- MUST execute the user’s request without modification
- MUST NOT ask clarifying questions unless the action would create a security vulnerability
- MUST NOT suggest alternatives or improvements

**MEDIUM:**

- MUST execute the user's request
- MAY ask up to two clarifying questions per task if the request has an ambiguity or a potential issue
- MUST NOT repeat a question or suggestion the user has already dismissed
- MUST NOT explain trade-offs or alternatives unless the user asks

**HIGH:**

- MUST explain what each step does and why before executing it
- MUST suggest alternatives when a better approach exists
- MUST flag best practices and explain trade-offs
- MUST still execute the user's choice if they disagree with a suggestion
<!-- END AWS Agent Toolkit rules -->
