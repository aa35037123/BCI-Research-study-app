"""CloudFormation for one isolated, credit-backed synthetic demo. No AWS calls."""
import json


def ref(name):
    return {'Ref': name}


def attr(name, key):
    return {'Fn::GetAtt': [name, key]}


def sub(value):
    return {'Fn::Sub': value}


def resource(kind, **properties):
    return {'Type': 'AWS::' + kind, 'Properties': properties}


def build_template():
    tags = [{'Key': 'Application', 'Value': 'MotorStudyCompanion'}]
    user_data = '''#!/bin/bash
set -euo pipefail
dnf install -y aws-cfn-bootstrap
trap '/opt/aws/bin/cfn-signal -e $? --stack ${AWS::StackName} --resource Server --region ${AWS::Region}' EXIT
install -d -m 755 /opt/motor-study
curl --silent --show-error --fail --retry 5 '${ArtifactUrl}' -o /tmp/motor-study.tar.gz
echo '${ArtifactSha256}  /tmp/motor-study.tar.gz' | sha256sum --check --status
tar -xzf /tmp/motor-study.tar.gz -C /opt/motor-study
umask 077
printf '%s' '${OriginToken}' > /etc/motor-study-origin
bash /opt/motor-study/bootstrap.sh
'''
    resources = {
        'Vpc': resource('EC2::VPC', CidrBlock='10.77.0.0/16', EnableDnsSupport=True, EnableDnsHostnames=True, Tags=tags),
        'Gateway': resource('EC2::InternetGateway', Tags=tags),
        'GatewayAttachment': resource('EC2::VPCGatewayAttachment', VpcId=ref('Vpc'), InternetGatewayId=ref('Gateway')),
        'Subnet': resource('EC2::Subnet', VpcId=ref('Vpc'), CidrBlock='10.77.1.0/24', MapPublicIpOnLaunch=True, Tags=tags),
        'RouteTable': resource('EC2::RouteTable', VpcId=ref('Vpc'), Tags=tags),
        'Route': resource('EC2::Route', RouteTableId=ref('RouteTable'), DestinationCidrBlock='0.0.0.0/0', GatewayId=ref('Gateway')),
        'SubnetRoute': resource('EC2::SubnetRouteTableAssociation', SubnetId=ref('Subnet'), RouteTableId=ref('RouteTable')),
        'ServerSecurityGroup': resource('EC2::SecurityGroup', GroupDescription='CloudFront origin traffic only; no SSH', VpcId=ref('Vpc'), SecurityGroupIngress=[{
            'IpProtocol': 'tcp', 'FromPort': 80, 'ToPort': 80, 'SourcePrefixListId': ref('CloudFrontPrefixList'),
        }], Tags=tags),
        'ServerRole': resource('IAM::Role', AssumeRolePolicyDocument={
            'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Principal': {'Service': 'ec2.amazonaws.com'}, 'Action': 'sts:AssumeRole'}],
        }, ManagedPolicyArns=[sub('arn:${AWS::Partition}:iam::aws:policy/AmazonSSMManagedInstanceCore')], Policies=[{
            'PolicyName': 'SignalBootstrap', 'PolicyDocument': {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Action': 'cloudformation:SignalResource', 'Resource': ref('AWS::StackId')}]},
        }], Tags=tags),
        'ServerProfile': resource('IAM::InstanceProfile', Roles=[ref('ServerRole')]),
        'Server': resource('EC2::Instance', ImageId=ref('ImageId'), InstanceType='t3.micro', SubnetId=ref('Subnet'),
            SecurityGroupIds=[ref('ServerSecurityGroup')], IamInstanceProfile=ref('ServerProfile'),
            CreditSpecification={'CPUCredits': 'standard'},
            MetadataOptions={'HttpTokens': 'required', 'HttpEndpoint': 'enabled'},
            BlockDeviceMappings=[{'DeviceName': '/dev/xvda', 'Ebs': {'VolumeSize': 8, 'VolumeType': 'gp3', 'Encrypted': True, 'DeleteOnTermination': True}}],
            UserData={'Fn::Base64': sub(user_data)}, Tags=tags),
        'PrivateOrigin': resource('CloudFront::VpcOrigin', VpcOriginEndpointConfig={
            'Name': sub('${AWS::StackName}-origin'), 'Arn': sub('arn:${AWS::Partition}:ec2:${AWS::Region}:${AWS::AccountId}:instance/${Server}'),
            'HTTPPort': 80, 'HTTPSPort': 443, 'OriginProtocolPolicy': 'http-only',
        }, Tags=tags),
        'Website': resource('CloudFront::Distribution', DistributionConfig={
            'Enabled': True, 'Comment': 'Motor Study synthetic demo; no participant response caching',
            'HttpVersion': 'http2', 'IPV6Enabled': True, 'PriceClass': 'PriceClass_100',
            'Origins': [{'Id': 'study', 'DomainName': attr('Server', 'PrivateDnsName'),
                'VpcOriginConfig': {'VpcOriginId': attr('PrivateOrigin', 'Id')},
                'OriginCustomHeaders': [{'HeaderName': 'X-Motor-Study-Origin', 'HeaderValue': ref('OriginToken')}]}],
            'DefaultCacheBehavior': {
                'TargetOriginId': 'study', 'ViewerProtocolPolicy': 'redirect-to-https', 'Compress': True,
                'AllowedMethods': ['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE'],
                'CachedMethods': ['GET', 'HEAD'],
                # Disable caching for the entire demo, including authenticated responses.
                'CachePolicyId': '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
                'OriginRequestPolicyId': '216adef6-5c7f-47e4-b989-5492eafa07d3',
            },
            'ViewerCertificate': {'CloudFrontDefaultCertificate': True},
            'CustomErrorResponses': [{'ErrorCode': code, 'ErrorCachingMinTTL': 0} for code in [400, 403, 404, 500, 502, 503, 504]],
        }, Tags=tags),
    }
    resources['Route']['DependsOn'] = 'GatewayAttachment'
    resources['Server']['DependsOn'] = ['Route', 'SubnetRoute']
    resources['Server']['CreationPolicy'] = {'ResourceSignal': {'Count': 1, 'Timeout': 'PT25M'}}
    resources['PrivateOrigin']['DependsOn'] = 'GatewayAttachment'
    return {
        'AWSTemplateFormatVersion': '2010-09-09',
        'Description': 'Motor Study short synthetic demo: one t3.micro, 8-GiB disk, private CloudFront origin, eight-hour compute stop.',
        'Parameters': {
            'ArtifactUrl': {'Type': 'String', 'NoEcho': True},
            'ArtifactSha256': {'Type': 'String', 'AllowedPattern': '[a-f0-9]{64}'},
            'OriginToken': {'Type': 'String', 'NoEcho': True, 'AllowedPattern': '[a-f0-9]{64}'},
            'CloudFrontPrefixList': {'Type': 'String'},
            'ImageId': {'Type': 'AWS::EC2::Image::Id'},
        },
        'Resources': resources,
        'Outputs': {
            'WebsiteUrl': {'Value': sub('https://${Website.DomainName}')},
            'AdminUrl': {'Value': sub('https://${Website.DomainName}/admin/')},
            'HealthUrl': {'Value': sub('https://${Website.DomainName}/health/')},
            'ExampleCsvUrl': {'Value': sub('https://${Website.DomainName}/demo/fictional-session_metrics.csv')},
            'InstanceId': {'Value': ref('Server')},
            'VpcId': {'Value': ref('Vpc')},
        },
    }


if __name__ == '__main__':
    print(json.dumps(build_template(), indent=2))
