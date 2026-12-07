# Deploy the Motor Study demo from AWS CloudShell

This package contains the participant web build, Django backend source, a CloudFormation template, and an account-checked deployment command. It contains no local database, uploaded records, account credentials, or original BCI data. It has not been deployed just by being downloaded.

## Run

1. Sign into your AWS account and open **CloudShell** (the terminal icon). Use the **US East (Ohio), us-east-2** region. AWS's new project experience may already assign this region.
2. In CloudShell, use **Actions → Upload file** and upload `motor-study-demo.zip` from your computer.
3. Extract and inspect the read-only plan:

   ```bash
   unzip motor-study-demo.zip
   cd motor-study-demo
   bash run.sh plan --expected-account YOUR_12_DIGIT_ACCOUNT_ID
   ```

   Replace the account ID with the one shown in AWS Settings. The wrapper uses Python 3.10+ and a local SDK environment. If CloudShell only has its older system Python, it installs Python 3.12 alongside it without replacing system Python. The plan checks the signed-in account, ACTIVE FREE account plan, positive credits, plan expiry, eligible instance/image, and CloudFormation syntax. It creates no AWS resources. Do not upgrade your AWS account plan to address a tooling error.
4. Create the exact resources described by that plan:

   ```bash
   bash run.sh deploy --expected-account YOUR_12_DIGIT_ACCOUNT_ID --apply
   ```

   Keep CloudShell open. Provisioning and the private CloudFront origin can take 15–30 minutes. If CloudShell disconnects, rerun `status`, not `deploy`, in the same extracted folder.

   On success the command prints `WebsiteUrl`, `AdminUrl`, `ExampleCsvUrl`, and `InstanceId`, then checks the public HTTPS health endpoint. Those printed AWS URLs are the actual deployment endpoints; no URL is known before AWS creates the distribution.

## Login codes

Codes are randomly generated on the instance and stored in a root-only file. They are not printed to CloudFormation logs or included in this package. Open a private instance session using the command printed after deployment:

```bash
aws ssm start-session --region us-east-2 --target YOUR_INSTANCE_ID
sudo cat /root/motor-study-demo-codes.txt
```

Use DEMO-001 and its code at the participant website. Use demo-researcher and its password at `AdminUrl`. Save codes privately; do not paste them into chat. Exit the instance session to return to CloudShell. Download the synthetic CSV from `ExampleCsvUrl`, then upload it through the participant app.

## Credits and scope

The script requires the AWS **Free account plan**, not merely an account with a Free Tier credit balance. It never upgrades that plan. EC2, disk, public IPv4 for outbound setup/SSM, staging requests, and CloudFront use applicable credits/allowances. CloudFront uses its standard usage-based distribution configuration with VPC origins; it does not subscribe to a paid monthly CloudFront plan. This is not a permanently free service. The full AWS Free account plan protects against cash charges while it remains active; changing the account plan later changes that protection.

The template creates one `t3.micro` with standard CPU credits, an encrypted 8-GiB root disk, an isolated VPC/subnet/route/internet gateway, a CloudFront-only security group, an instance role for SSM/bootstrap signaling, and a CloudFront distribution with a private VPC origin. A temporary private S3 bucket holds only the application package and is removed after successful deployment. It does not create RDS, load balancers, NAT gateways, a domain purchase, or other existing application resources.

The instance's public IPv4 is for outbound installation/SSM connectivity. No public SSH or general HTTP ingress rule is added. CloudFront reaches the instance through its private VPC origin; nginx also requires the distribution's random origin header. Viewer connections require HTTPS. HTTP from CloudFront to nginx stays on the private VPC origin connection. Cookies, authorization headers, query parameters, and viewer host are forwarded; caching is disabled for the whole distribution. The app uses same-origin `/api/` calls, avoiding a rebuild after the generated hostname is known.

SQLite and private uploads live at `/var/lib/motor-study`, mounted into the container, so container restarts preserve progress. They are deleted when the dedicated instance/volume is destroyed. This is a single-server synthetic demo with no availability or backup guarantees, not an approved real research service.

The server stops eight hours after bootstrap to limit compute use. Its disk and other resources still exist afterward. To run another demo later, review your remaining credits and lifecycle timer first; keep the account on its Free Plan. Use the teardown below after your quick demo.

## Status and teardown

Keep `.motor-study-state.json` in this extracted folder. It identifies the resources this deployment owns. It contains no passwords or API keys.

```bash
bash run.sh status --expected-account YOUR_12_DIGIT_ACCOUNT_ID
bash run.sh destroy --expected-account YOUR_12_DIGIT_ACCOUNT_ID
# After reviewing the deletion scope:
bash run.sh destroy --expected-account YOUR_12_DIGIT_ACCOUNT_ID --apply
```

Destroy verifies the signed-in account and deployment ownership tags before deleting its CloudFormation stack and staging bucket. It does not require a Free Plan for cleanup. Stack deletion can take several minutes. It deletes the demo database/uploads too. If AWS reports `DELETE_FAILED`, retain the state file, inspect CloudFormation's failed resources, and resolve dependencies before retrying; do not assume all resources were removed. In particular, an AWS-created CloudFront service security group or delayed network-interface deletion may require cleanup inside this deployment's VPC. Never delete an unrelated VPC or service role.

## Troubleshooting

- **Wrong account / Paid plan / no plan permission:** the command stops before provisioning. Confirm the project/account and Free Plan in AWS Settings. Do not change plans just to get past this check.
- **Unsupported API operation:** update boto3. The Free Tier account-plan API and VPC-origin resource require a current SDK/schema.
- **Creation failed:** check CloudFormation's Events tab. Instance bootstrap is signaled only after the API is healthy. Use the instance's SSM session to inspect `sudo tail -100 /var/log/cloud-init-output.log` and `sudo journalctl -u motor-study.service -n 100`. Do not share files containing secrets or login codes.
- **Cannot start SSM session:** allow time for the SSM agent to register and confirm it has outbound internet access through the dedicated subnet route. The instance has no SSH ingress.
- **CloudFront returns 502/503:** confirm nginx and the API are running and inspect the VPC origin deployment. Do not open port 80 to the world as a workaround.
- **Expired setup URL:** the package download URL lasts one hour. A failed first deployment should be inspected and destroyed before creating another deployment; `deploy` never overwrites an existing stack.

The container and template can be validated locally, but this deployment is not considered live until AWS resource creation and the public readiness check succeed in your authenticated session.
