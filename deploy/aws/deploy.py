#!/usr/bin/env python3
"""Run in an authenticated AWS CloudShell. Plan is read-only; deploy/destroy need --apply."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sys
import time
from datetime import datetime, timedelta, timezone
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parent
STATE = ROOT / '.motor-study-state.json'
APP = 'MotorStudyCompanion'


def validate_free_plan(plan, account):
    if plan.get('accountId') != account:
        raise RuntimeError('The Free Tier response belongs to a different account.')
    if plan.get('accountPlanType') != 'FREE' or plan.get('accountPlanStatus') != 'ACTIVE':
        raise RuntimeError('Stopped: this deployment requires an ACTIVE FREE account plan. No upgrade is performed.')
    credits = plan.get('accountPlanRemainingCredits', {})
    if credits.get('unit') != 'USD' or credits.get('amount', 0) < 1:
        raise RuntimeError('Stopped: at least US$1 of remaining Free Plan credits is required.')
    expiry = plan.get('accountPlanExpirationDate')
    if isinstance(expiry, str):
        expiry = datetime.fromisoformat(expiry.replace('Z', '+00:00'))
    if not isinstance(expiry, datetime) or expiry <= datetime.now(timezone.utc) + timedelta(hours=9):
        raise RuntimeError('Stopped: the Free Plan must remain active beyond the eight-hour demo.')
    return credits['amount']


def save_state(state):
    descriptor = os.open(STATE, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, 'w') as file:
        json.dump(state, file, indent=2)


def client(session, service, region):
    return session.client(service, region_name=region)


def identity(session, expected):
    account = client(session, 'sts', 'us-east-2').get_caller_identity()['Account']
    if account != expected:
        raise RuntimeError(f'Stopped: signed into account {account}, expected {expected}.')
    return account


def existing_stack(cfn, name):
    try:
        return cfn.describe_stacks(StackName=name)['Stacks'][0]
    except cfn.exceptions.ClientError as exc:
        if 'does not exist' in exc.response.get('Error', {}).get('Message', ''):
            return None
        raise


def plan_deployment(session, args):
    account = identity(session, args.expected_account)
    plan = client(session, 'freetier', 'us-east-1').get_account_plan_state()
    credit = validate_free_plan(plan, account)
    ec2 = client(session, 'ec2', args.region)
    instance = ec2.describe_instance_types(InstanceTypes=['t3.micro'])['InstanceTypes'][0]
    if not instance.get('FreeTierEligible'):
        raise RuntimeError('t3.micro is not marked Free Tier eligible in this account/region.')
    ami = client(session, 'ssm', args.region).get_parameter(Name='/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64')['Parameter']['Value']
    image = ec2.describe_images(ImageIds=[ami])['Images'][0]
    if not image.get('FreeTierEligible'):
        raise RuntimeError('The Amazon Linux image is not marked Free Tier eligible.')
    prefix = ec2.describe_managed_prefix_lists(Filters=[{'Name': 'prefix-list-name', 'Values': ['com.amazonaws.global.cloudfront.origin-facing']}])['PrefixLists']
    if len(prefix) != 1:
        raise RuntimeError('Could not resolve the CloudFront managed prefix list.')
    cfn = client(session, 'cloudformation', args.region)
    template = (ROOT / 'stack.json').read_text()
    cfn.validate_template(TemplateBody=template)
    if existing_stack(cfn, args.stack_name):
        raise RuntimeError('This stack already exists. Use status or destroy; existing resources are never overwritten.')
    print(f'Account: {account}; region: {args.region}; ACTIVE FREE plan; credits: US${credit:.2f}')
    print('Plan: one t3.micro with standard CPU credits, one encrypted 8-GiB gp3 disk, one outbound public IPv4, isolated VPC, SSM role, and CloudFront with private origin.')
    print('Public access: HTTPS website and Admin; no SSH and no direct public API access. All response caching disabled.')
    print('A private staging S3 bucket is used briefly. Compute stops eight hours after setup. Destroy removes storage too.')
    print('These services consume Free Plan credits; this is not a permanently free hosting offer. No account upgrade is performed.')
    return {'account': account, 'ami': ami, 'prefix': prefix[0]['PrefixListId'], 'template': template}


def clean_staging(session, state):
    bucket = state.get('staging_bucket')
    if not bucket:
        return
    s3 = client(session, 's3', state['region'])
    try:
        tags = s3.get_bucket_tagging(Bucket=bucket, ExpectedBucketOwner=state['account'])['TagSet']
        if {'Key': 'MotorStudyDeployment', 'Value': state['deployment_id']} not in tags:
            raise RuntimeError('Refusing to delete an unrecognized staging bucket.')
        s3.delete_object(Bucket=bucket, Key='payload.tar.gz', ExpectedBucketOwner=state['account'])
        s3.delete_bucket(Bucket=bucket, ExpectedBucketOwner=state['account'])
        state.pop('staging_bucket')
        save_state(state)
        print('Private staging bucket removed.')
    except s3.exceptions.ClientError as exc:
        if exc.response['Error']['Code'] in ['NoSuchBucket', '404']:
            state.pop('staging_bucket', None)
            save_state(state)
        else:
            raise


def stack_outputs(stack):
    return {item['OutputKey']: item['OutputValue'] for item in stack.get('Outputs', [])}


def show_outputs(stack, region):
    print('Stack status:', stack['StackStatus'])
    outputs = stack_outputs(stack)
    for key in ['WebsiteUrl', 'AdminUrl', 'ExampleCsvUrl', 'HealthUrl', 'InstanceId']:
        if key in outputs:
            print(key + ': ' + outputs[key])
    if 'InstanceId' in outputs:
        print(f"Private login codes: aws ssm start-session --region {region} --target {outputs['InstanceId']}")
        print('Inside the instance session run: sudo cat /root/motor-study-demo-codes.txt')
        print('Do not paste login codes into chat or commit them. Use DEMO-001 for participant sign-in and demo-researcher for Admin.')


def wait_stack(cfn, name, creating):
    previous = None
    deadline = time.monotonic() + 5400
    while time.monotonic() < deadline:
        stack = existing_stack(cfn, name)
        if stack is None:
            if creating:
                raise RuntimeError('Stack disappeared during creation.')
            return None
        status = stack['StackStatus']
        if status != previous:
            print('CloudFormation:', status, flush=True)
            previous = status
        if creating and status == 'CREATE_COMPLETE':
            return stack
        if not creating and status == 'DELETE_COMPLETE':
            return stack
        if status.endswith('_FAILED') or status in ['ROLLBACK_COMPLETE', 'UPDATE_ROLLBACK_COMPLETE']:
            print('Inspect the failed resources in the CloudFormation console. Run destroy to remove any remaining demo resources.')
            raise RuntimeError('Stack operation did not succeed: ' + status)
        time.sleep(15)
    raise RuntimeError('Timed out waiting. Resources may still exist; use status and destroy.')


def verify_endpoint(url):
    for _ in range(18):
        try:
            with urllib.request.urlopen(url, timeout=10) as response:
                if response.status == 200 and json.load(response) == {'status': 'ok'}:
                    print('Public HTTPS readiness check passed.')
                    return
        except (OSError, ValueError):
            pass
        time.sleep(10)
    raise RuntimeError('Stack exists but HTTPS readiness could not be verified. Use status and inspect the instance; do not treat deployment as verified yet.')


def deploy(session, args):
    details = plan_deployment(session, args)
    if not args.apply:
        print('No resources created. Add --apply to create this reviewed deployment.')
        return
    if STATE.exists():
        raise RuntimeError('A deployment state file already exists. Use status/destroy before deploying again.')
    payload = ROOT / 'payload.tar.gz'
    if not payload.is_file():
        raise RuntimeError('payload.tar.gz is missing. Use the prepared deployment ZIP.')
    state = {'account': details['account'], 'region': args.region, 'stack_name': args.stack_name, 'deployment_id': uuid.uuid4().hex}
    state['staging_bucket'] = 'motor-study-stage-' + state['deployment_id']
    save_state(state)
    s3 = client(session, 's3', args.region)
    bucket = state['staging_bucket']
    s3.create_bucket(Bucket=bucket, CreateBucketConfiguration={'LocationConstraint': args.region})
    s3.put_bucket_tagging(Bucket=bucket, Tagging={'TagSet': [{'Key': 'MotorStudyDeployment', 'Value': state['deployment_id']}]})
    s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration={key: True for key in ['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets']})
    s3.put_bucket_encryption(Bucket=bucket, ServerSideEncryptionConfiguration={'Rules': [{'ApplyServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}}]})
    s3.upload_file(str(payload), bucket, 'payload.tar.gz', ExtraArgs={'ServerSideEncryption': 'AES256'})
    url = s3.generate_presigned_url('get_object', Params={'Bucket': bucket, 'Key': 'payload.tar.gz'}, ExpiresIn=3600)
    cfn = client(session, 'cloudformation', args.region)
    parameters = {
        'ArtifactUrl': url, 'ArtifactSha256': hashlib.sha256(payload.read_bytes()).hexdigest(),
        'OriginToken': secrets.token_hex(32), 'CloudFrontPrefixList': details['prefix'], 'ImageId': details['ami'],
    }
    result = cfn.create_stack(StackName=args.stack_name, TemplateBody=details['template'],
        Parameters=[{'ParameterKey': key, 'ParameterValue': value} for key, value in parameters.items()],
        Capabilities=['CAPABILITY_IAM'], OnFailure='ROLLBACK', TimeoutInMinutes=60,
        Tags=[{'Key': 'Application', 'Value': APP}, {'Key': 'MotorStudyDeployment', 'Value': state['deployment_id']}])
    state['stack_id'] = result['StackId']
    save_state(state)
    print('Creating demo resources. Keep this CloudShell tab open; setup can take 15–30 minutes.', flush=True)
    stack = wait_stack(cfn, state['stack_id'], creating=True)
    clean_staging(session, state)
    show_outputs(stack, args.region)
    verify_endpoint(stack_outputs(stack)['HealthUrl'])


def owned_state(session, args):
    identity(session, args.expected_account)
    if not STATE.exists():
        raise RuntimeError('Deployment state is missing. Keep the original extracted folder; do not guess resource identifiers.')
    state = json.loads(STATE.read_text())
    if state['account'] != args.expected_account or state['region'] != args.region:
        raise RuntimeError('Saved deployment account/region does not match the requested account/region.')
    cfn = client(session, 'cloudformation', state['region'])
    stack = existing_stack(cfn, state.get('stack_id', state['stack_name']))
    if stack:
        tags = {item['Key']: item['Value'] for item in stack.get('Tags', [])}
        if tags.get('Application') != APP or tags.get('MotorStudyDeployment') != state['deployment_id']:
            raise RuntimeError('Refusing to operate on a stack without this deployment ownership tag.')
    return state, cfn, stack


def status_or_destroy(session, args):
    state, cfn, stack = owned_state(session, args)
    if stack:
        show_outputs(stack, state['region'])
    else:
        print('The saved CloudFormation stack no longer exists.')
    if args.action == 'status':
        return
    print('Destroy removes this demo stack, its database, uploads, instance, distribution, and dedicated network. No unrelated stack is selected.')
    if not args.apply:
        print('No resources deleted. Add --apply to delete the saved demo deployment.')
        return
    if stack:
        cfn.delete_stack(StackName=stack['StackId'])
        wait_stack(cfn, stack['StackId'], creating=False)
    clean_staging(session, state)
    STATE.unlink(missing_ok=True)
    print('Demo teardown completed. Verify the CloudFormation console reports DELETE_COMPLETE.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['plan', 'deploy', 'status', 'destroy'])
    parser.add_argument('--expected-account', required=True, help='The twelve-digit AWS account ID you intend to use.')
    parser.add_argument('--region', default='us-east-2', choices=['us-east-2'])
    parser.add_argument('--stack-name', default='motor-study-demo')
    parser.add_argument('--apply', action='store_true', help='Create/delete the resources described by deploy/destroy.')
    args = parser.parse_args()
    if not re.fullmatch(r'\d{12}', args.expected_account) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9-]{0,63}', args.stack_name):
        parser.error('Use a twelve-digit account ID and a stack name of letters, numbers, and hyphens.')
    try:
        import boto3
        session = boto3.Session(region_name=args.region)
        if args.action == 'plan':
            plan_deployment(session, args)
            print('Read-only plan completed. No AWS resources created.')
        elif args.action == 'deploy':
            deploy(session, args)
        else:
            status_or_destroy(session, args)
    except Exception as exc:
        print('Stopped:', str(exc), file=sys.stderr)
        print('If resource creation already started, retain .motor-study-state.json and run status/destroy.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
