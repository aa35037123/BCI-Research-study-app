# AWS deployment status and first deployment

**Status: not deployed. There is no AWS website, API, or Admin endpoint yet.** Preparing a container or exporting the web app does not create an AWS deployment.

If you prefer Amplify's Create app screen, use the [dedicated Amplify website ZIP and instructions](../deploy/amplify/README.md). The website preview can be published through that UI now. The complete app still needs the existing Django API deployed separately, followed by a website build configured with its HTTPS origin and an exact CORS origin on the backend. Keep the two archives distinct: the CloudShell installer ZIP is not a web build.

The workspace currently has no AWS CLI configuration or AWS deployment connection. Account access and a spending limit are needed before selecting and creating infrastructure. Do not paste AWS access keys or account passwords into chat. Use an AWS IAM Identity Center/SSO profile or run deployment commands in your own authenticated AWS environment.

## Selected direction: a quick demo with a $0 cash budget

The requested deployment is a short demo, with US hosting and no cash spending. Select the **Free account plan**, keep it on that plan, and confirm its remaining credits and expiry before launching resources. AWS's Free account plan ends after six months or when credits are depleted, whichever comes first. Eligible compute and storage consume credits; “Free tier eligible” does not mean permanently free hosting. See [AWS account plans](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html).

**Prepared deployment package:** [CloudShell instructions](../deploy/aws/CLOUDSHELL.md), [deployment command](../deploy/aws/deploy.py), and [template source](../deploy/aws/template.py). Build the ZIP from the Research-study-app repository root with `python3 deploy/aws/package.py` after mobile dependencies are installed. It exports the website for same-origin API calls and writes the ignored `deploy/aws/out/motor-study-demo.zip` for upload to CloudShell. Everything needed to build the package is inside this repository. The wrapper checks the authenticated AWS account and refuses to provision on a Paid or expired plan. No AWS access keys or study records are packaged.

Use **US East (Ohio), `us-east-2`**, if available to the account. The new signup experience assigns US contact addresses to that region; confirm the actual project region in AWS Settings → Project → Overview → Additional Info. Texas has Local Zones, which are not needed for this demo. See [AWS project regions](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html).

The provided onboarding screenshot asks what to build; it does not display the selected account plan or credit balance. For this approach, choose **執行伺服器 (Run a server)** to continue, then verify the plan and credits before launching a server. The account's email address alone does not provide deployment access from this workspace. Use an authenticated console/CloudShell session rather than sending credentials in chat.

The prepared small-demo layout is:

- One Free Tier-eligible EC2 instance (start with `t3.micro`, subject to availability/eligibility shown by the account).
- Serve the Expo browser export and Django API on the same site, with HTTPS for participant login and Admin.
- Keep SQLite and private upload files on a persistent, permission-controlled EBS directory outside the application container. This reuses the existing local setup and is appropriate only for a small synthetic demo; it is not a scalable or highly available service.
- Use the generated CloudFront HTTPS hostname. A VPC origin connects privately to the instance. Authorization headers, cookies, query parameters, and viewer host are forwarded through the managed AllViewer policy, and the managed CachingDisabled policy applies to the whole distribution. The origin also requires a random header. No custom domain or monthly paid CloudFront plan is selected.
- Do not add RDS, an Application Load Balancer, a NAT Gateway, or an ECS service for this short demo. Those belong to the optional managed-services architecture below.
- At the end of the demo, delete only the resources created for this app, including the instance, attached demo volume, and any dedicated distribution. Stopping the instance alone may leave storage or networking usage consuming credits.

**Nothing has been provisioned from this workspace.** The Dockerfile has been built and smoke-tested. The package now includes persistent-volume, nginx, HTTPS/private-origin, eight-hour compute-stop, and teardown configuration. CloudFormation linting, shell syntax checks, seven deployment guard/package tests, and SDK field checks passed locally. Provisioning and real AWS endpoint checks require your authenticated CloudShell session. If the account is on a Paid Plan, do not assume the requested $0 spending limit is enforced.

The one-server package is the selected quick-demo path. The managed-services discussion below remains an optional future design and is not what the package provisions.

## Optional managed-services architecture

| Component | AWS target | Result |
| --- | --- | --- |
| Expo browser export | Amplify Hosting | Public HTTPS participant website |
| Django container | ECS/Fargate behind an HTTPS Application Load Balancer | API and researcher Admin |
| Study database | RDS PostgreSQL in private subnets | Persistent participants, tasks, surveys, upload metadata |
| Experiment files | Private S3 bucket | Persistent private CSV objects |
| Backend secrets | Secrets Manager and task role | Stable secret key and database configuration without keys in source |

This is the managed-services path described in the main README. It has multiple billable components; do not assume it is free. A lower-budget single-server deployment can be evaluated once the account, budget, and domain are known. Infrastructure and cost estimates are not yet finalized.

AWS App Runner is not a suitable default for a new account: AWS stopped accepting new App Runner customers on April 30, 2026. See [AWS App Runner notice](https://aws.amazon.com/apprunner/).

## What is already prepared

- Backend `Dockerfile`: Python 3.12, Gunicorn, a non-root runtime user, collected Django Admin assets served by WhiteNoise, and PostgreSQL/S3 dependencies.
- Backend `.dockerignore`: excludes local secrets, the development database, uploads, and virtual environment from the build context.
- `GET /health/`: database readiness response with no participant data; configure the load balancer's HTTP health check to use this path. It is exempt from the HTTPS redirect for internal health checks.
- Existing environment configuration: `DATABASE_URL`, private S3 storage, allowed hosts, CORS, CSRF, secure cookies, and HTTPS proxy handling.
- Expo `npm run export:web`: creates a static participant website.

Build the backend from the repository root:

```bash
docker build -t motor-study-api:local backend
```

Building this image does not create cloud resources or deploy the app. No secret is included in the image. Migrations and demo seeding are explicit release operations, not actions performed automatically by every web worker.

## Deployment sequence after account setup

1. Confirm the AWS account, region, expected spending limit, and domain/HTTPS arrangement. Create an AWS budget alert. If using the AWS CLI, authenticate with the account's SSO profile and verify the account with `aws sts get-caller-identity` before creating anything.
2. Review the proposed resources and cost estimate. Create the networking, private database and bucket, secrets, task roles, ECR repository, ECS service, and HTTPS listener. Grant the task role access only to the upload bucket and needed secrets. No database port should be open to the public internet.
3. Build the backend image, push it to ECR, and configure the ECS task on port 8000. Use persistent PostgreSQL and private S3; the container filesystem must not hold the deployed SQLite database or uploaded study files.
4. Supply `SECRET_KEY`, `DATABASE_URL`, `DEBUG=false`, exact `ALLOWED_HOSTS`, `USE_S3=true`, `AWS_STORAGE_BUCKET_NAME`, and `AWS_S3_REGION_NAME`. The image enables `SERVE_STATIC=true`. Use task-role credentials, not access-key environment variables. Allow the container's outbound access to RDS and S3 using the chosen network design.
5. Run a one-off task with `python manage.py migrate`. Run `python manage.py seed_demo` once in an authorized session and save its generated fictional account codes privately. Confirm `/health/` responds successfully through the backend HTTPS endpoint and that Admin assets load.
6. Create the Amplify hosting app to obtain its web hostname. Set that HTTPS origin in backend `CORS_ALLOWED_ORIGINS`; set the Admin origin in `CSRF_TRUSTED_ORIGINS`.
7. Build the participant website with the actual deployed backend URL:

   ```bash
   cd mobile
   EXPO_PUBLIC_API_URL=https://YOUR_DEPLOYED_API_HOST npm run export:web -- --clear
   ```

   Replace the placeholder with the verified API hostname. Upload the **contents** of `dist/`, with `index.html` at the archive root, using [Amplify manual deployment](https://docs.aws.amazon.com/amplify/hosting/userguide/manual-deploys.html), or configure a repository-based build. Keep authentication API tokens out of frontend environment variables.
8. Verify participant sign-in, survey submission, CSV upload, personal/community summaries, researcher access and authorized download on the deployed endpoints. Record the actual website URL, API URL, Admin URL, region, and created resource names only after successful deployment.

For a native app build, use the same deployed API hostname in its build environment. Hosting the Expo web export provides a website to try in a browser; it does not publish an iOS or Android store app.

## Stop and cleanup

Stop or remove the demo resources when finished, following a reviewed teardown plan. Stopping web compute alone does not eliminate database, load-balancer, storage, public-IP, or networking charges. Export any synthetic records you want to retain before deleting storage or databases. A future deployment script should list every resource it owns so teardown can avoid unrelated resources.
