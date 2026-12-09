# Deploy the participant website through Amplify's Create app screen

**For the existing Gen 3 database/authentication integration, use [NATIVE.md](NATIVE.md).** It packages source with `--amplify-native` and Build enabled. The instructions below describe the older static preview and Django-connected exports only.

Amplify can host the Expo web export. The earlier `motor-study-demo.zip` is a CloudShell/CloudFormation installer; it is not an Amplify website bundle. Use the dedicated Amplify ZIP below.

## First: publish a website preview

From the Research-study-app repository root:

```bash
python3 deploy/amplify/package.py
```

This creates `deploy/amplify/out/motor-study-amplify-preview.zip`. It contains `index.html` at the ZIP root and the bundled assets. It has no local database, secrets, Python server files, or dependency installation step. The website clearly labels itself as a preview and disables sign-in because no study server is connected. It does not invent participants or community results. No AWS resources are created by packaging.

On the Create app screen shown in the conversation:

1. Replace the uploaded `motor-study-demo.zip` with **motor-study-amplify-preview.zip**.
2. App name: **motor-study-demo**.
3. **Uncheck Build**. The export is already built.
4. Root directory: **./**. The ZIP has no wrapping project directory.
5. Framework: **Other**, if that choice remains visible.
6. Leave **Add a database and authentication** unchecked. The study app already uses Django authentication and its own models; this checkbox does not deploy or connect that Django backend.
7. Leave the optional settings at their defaults, and choose **Create and deploy** in your Free Plan project.

Amplify will assign a website URL. This deploys the website preview; it does not deploy the Django API. The preview's sign-in remains disabled until a backend-connected build is uploaded.

## Connect the full study app

The existing Python/Django server must run on a Python-capable service. The current Amplify server-side runtime is Node.js; enabling the database/authentication checkbox does not convert Django into an Amplify backend. The existing CloudShell deployment package can supply the Django API, or you can use another compatible server. Keep synthetic data only and verify your Free Plan/account before resource creation.

After the backend has a verified HTTPS origin, build a connected website:

```bash
python3 deploy/amplify/package.py --api-url https://YOUR_DEPLOYED_DJANGO_HOST
```

This produces **motor-study-amplify.zip** with that API URL compiled into the app and preview mode disabled. Upload it as a new prebuilt deployment in Amplify, with Build unchecked. Do not use `localhost`, a placeholder host, or `/api/` as the origin. Prebuilt bundles cannot be reconfigured by changing console build-time environment variables; rebuild and upload the ZIP when the API origin changes.

Add the exact Amplify website HTTPS origin to the backend's `CORS_ALLOWED_ORIGINS`, then restart its web process. For example, on the dedicated EC2 demo instance, use a private SSM session to update `/etc/motor-study.env` (keep any other intended origins) and run:

```bash
sudo systemctl restart motor-study.service
```

Do not expose `/etc/motor-study.env` or login-code files. Participant calls use API tokens. Researcher sign-in opens the Django Admin at the backend origin; Admin cookies and CSRF remain on that origin. Do not wildcard CORS or cache API/participant responses to work around a connection problem.

The source and generated deployment archives remain separate: `deploy/aws/` provisions the existing server-based demo when explicitly run, while `deploy/amplify/` packages the participant website. Publishing the preview alone does not complete the full backend deployment. The Free Plan's current credit/time limits and service permissions still apply to the resources you create through the console.

Validated locally: TypeScript checking, the prebuilt ZIP's preview label/disabled authentication/no-API-request browser check, and the existing three backend-connected browser integration tests. Amplify resource creation itself still requires your signed-in AWS console session.

## References

- [Amplify: upload source or a prebuilt app without Git](https://docs.aws.amazon.com/amplify/latest/userguide/manual-deploys.html)
- [Amplify runtime and supported server-side frameworks](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html)
