#!/usr/bin/env python3
"""Provision the owner's approved private preview ZIP bucket and encrypted access logs."""
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
PLAN = json.loads((Path(__file__).with_name('zip-storage-plan.json')).read_text())
AWS = '/home/aa35037123/.local/bin/aws'
FLAGS = ['--region', PLAN['region'], '--profile', PLAN['profile'], '--output', 'json']


def aws(*args, optional=()):
    result = subprocess.run([AWS, *args, *FLAGS], text=True, capture_output=True)
    if result.returncode:
        if any(code in result.stderr for code in optional):
            return None
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout) if result.stdout.strip() else {}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--approved', action='store_true')
    if not parser.parse_args().approved:
        parser.error('Requires explicit approval for the named private bucket and CloudWatch access logging.')
    assert aws('sts', 'get-caller-identity')['Account'] == PLAN['project']
    bucket, region, project = PLAN['bucket'], PLAN['region'], PLAN['project']
    bucket_arn = 'arn:aws:s3:::' + bucket
    state_dir = ROOT / '.secrets'
    state_dir.mkdir(mode=0o700, exist_ok=True)
    state_file = state_dir / 'zip-storage-resources.json'
    state = json.loads(state_file.read_text()) if state_file.exists() else {'bucket': bucket, 'region': region}
    assert state['bucket'] == bucket and state['region'] == region
    def persist():
        state_file.write_text(json.dumps(state, indent=2) + '\n')
        state_file.chmod(0o600)
    if aws('s3api', 'head-bucket', '--bucket', bucket, '--expected-bucket-owner', project, optional=('(404)', 'NotFound', 'NoSuchBucket')) is None:
        aws('s3api', 'create-bucket', '--bucket', bucket, '--bucket-namespace', 'account-regional', '--create-bucket-configuration', json.dumps({'LocationConstraint': region}))
        state['created_bucket'] = True; persist()
    elif not state.get('created_bucket'):
        raise RuntimeError('Bucket already exists outside this setup state; refusing to modify it.')
    aws('s3api', 'put-bucket-versioning', '--bucket', bucket, '--versioning-configuration', 'Status=Enabled')
    aws('s3api', 'put-bucket-encryption', '--bucket', bucket, '--server-side-encryption-configuration', json.dumps({'Rules': [{'ApplyServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}, 'BucketKeyEnabled': True, 'BlockedEncryptionTypes': {'EncryptionType': ['SSE-C']}}]}))
    aws('s3api', 'put-bucket-abac', '--bucket', bucket, '--abac-status', 'Status=Enabled')
    policy_result = aws('s3api', 'get-bucket-policy', '--bucket', bucket, optional=('NoSuchBucketPolicy',))
    policy = json.loads(policy_result['Policy']) if policy_result else {'Version': '2012-10-17', 'Statement': []}
    if policy_result:
        backup = state_dir / 'zip-bucket-policy-before-setup.json'
        if not backup.exists():
            backup.write_text(json.dumps(policy, indent=2)); backup.chmod(0o600)
    policy['Statement'] = [s for s in policy['Statement'] if s.get('Sid') != 'DenyInsecureTransport'] + [{'Sid': 'DenyInsecureTransport', 'Effect': 'Deny', 'Principal': '*', 'Action': 's3:*', 'Resource': [bucket_arn, bucket_arn + '/*'], 'Condition': {'Bool': {'aws:SecureTransport': 'false'}}}]
    aws('s3api', 'put-bucket-policy', '--bucket', bucket, '--policy', json.dumps(policy))
    aws('s3api', 'put-bucket-cors', '--bucket', bucket, '--cors-configuration', json.dumps({'CORSRules': [{'AllowedOrigins': PLAN['corsOrigins'], 'AllowedMethods': PLAN['corsMethods'], 'AllowedHeaders': ['*'], 'ExposeHeaders': ['ETag'], 'MaxAgeSeconds': 3600}]}))
    aws('s3api', 'put-bucket-lifecycle-configuration', '--bucket', bucket, '--lifecycle-configuration', (Path(__file__).with_name('zip-storage-lifecycle.json')).read_text())
    aws('s3control', 'tag-resource', '--account-id', project, '--resource-arn', bucket_arn, '--tags', json.dumps([{'Key': 'Project', 'Value': 'Open Horizons'}, {'Key': 'App', 'Value': PLAN['app']}, {'Key': 'Environment', 'Value': 'preview'}]))
    public = aws('s3api', 'get-public-access-block', '--bucket', bucket)['PublicAccessBlockConfiguration']
    assert all(public.values()), 'S3 public access must stay blocked.'
    assert aws('s3api', 'get-bucket-ownership-controls', '--bucket', bucket)['OwnershipControls']['Rules'][0]['ObjectOwnership'] == 'BucketOwnerEnforced'
    print('Private ZIP bucket secured: ' + bucket, flush=True)

    group = '/aws/vendedlogs/s3/motor-study-experiment-zips/S3_SERVER_ACCESS_LOGS'
    group_arn = f'arn:aws:logs:{region}:{project}:log-group:{group}'
    if not state.get('kms_key_arn'):
        key_policy = {'Version': '2012-10-17', 'Statement': [
            {'Sid': 'EnableProjectKeyAdministration', 'Effect': 'Allow', 'Principal': {'AWS': f'arn:aws:iam::{project}:root'}, 'Action': 'kms:*', 'Resource': '*'},
            {'Sid': 'EncryptOnlyStudyAccessLogs', 'Effect': 'Allow', 'Principal': {'Service': f'logs.{region}.amazonaws.com'}, 'Action': ['kms:Encrypt', 'kms:Decrypt', 'kms:ReEncrypt*', 'kms:GenerateDataKey*', 'kms:DescribeKey'], 'Resource': '*', 'Condition': {'ArnEquals': {'kms:EncryptionContext:aws:logs:arn': group_arn}}}
        ]}
        state['kms_key_arn'] = aws('kms', 'create-key', '--description', 'Open Horizons preview ZIP access log encryption', '--policy', json.dumps(key_policy))['KeyMetadata']['Arn']; persist()
    groups = aws('logs', 'describe-log-groups', '--log-group-name-prefix', group)['logGroups']
    if not any(g['logGroupName'] == group for g in groups):
        aws('logs', 'create-log-group', '--log-group-name', group, '--kms-key-id', state['kms_key_arn'])
    aws('logs', 'put-retention-policy', '--log-group-name', group, '--retention-in-days', '7')
    source = 'motor-study-zip-access-source'; destination = 'motor-study-zip-access-destination'
    aws('logs', 'put-delivery-source', '--name', source, '--resource-arn', bucket_arn, '--log-type', 'S3_SERVER_ACCESS_LOGS')
    dest = aws('logs', 'put-delivery-destination', '--name', destination, '--delivery-destination-configuration', json.dumps({'destinationResourceArn': group_arn}))
    if not state.get('delivery_id'):
        delivery = aws('logs', 'create-delivery', '--delivery-source-name', source, '--delivery-destination-arn', dest['deliveryDestination']['arn'])
        state['delivery_id'] = delivery['delivery']['id']; persist()
    aws('logs', 'get-delivery', '--id', state['delivery_id'])
    state['log_group'] = group; persist()
    print('Encrypted S3 access log delivery configured; retention: 7 days.', flush=True)
    result = subprocess.run([AWS, 'amplifygen3', 'integration', 'connect', 's3', '--name', PLAN['integrationName'], '--id', bucket, '--app', PLAN['app'], '--env', 'preview', *FLAGS], text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    print('Private storage integration connected only to preview.', flush=True)


if __name__ == '__main__':
    main()
