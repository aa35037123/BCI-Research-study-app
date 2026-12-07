import argparse
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import MagicMock, patch
import zipfile

import deploy
import package
from template import build_template


class DeploymentTests(unittest.TestCase):
    def plan(self, **changes):
        return {
            'accountId': '123456789012', 'accountPlanType': 'FREE', 'accountPlanStatus': 'ACTIVE',
            'accountPlanRemainingCredits': {'amount': 100, 'unit': 'USD'},
            'accountPlanExpirationDate': datetime.now(timezone.utc) + timedelta(days=30), **changes,
        }

    def test_free_plan_guard_accepts_usable_credits(self):
        self.assertEqual(deploy.validate_free_plan(self.plan(), '123456789012'), 100)

    def test_free_plan_guard_rejects_wrong_account_paid_expired_and_low_credit(self):
        invalid = [
            {'accountId': '000000000000'}, {'accountPlanType': 'PAID'},
            {'accountPlanStatus': 'EXPIRED'}, {'accountPlanRemainingCredits': {'amount': 0, 'unit': 'USD'}},
            {'accountPlanRemainingCredits': {'amount': 100, 'unit': 'EUR'}},
            {'accountPlanExpirationDate': datetime.now(timezone.utc) + timedelta(hours=1)},
        ]
        for changes in invalid:
            with self.subTest(changes=changes), self.assertRaises(RuntimeError):
                deploy.validate_free_plan(self.plan(**changes), '123456789012')

    def test_wrong_identity_prevents_all_resource_planning_calls(self):
        session = MagicMock()
        session.client.return_value.get_caller_identity.return_value = {'Account': '000000000000'}
        args = argparse.Namespace(expected_account='123456789012', region='us-east-2', stack_name='test')
        with self.assertRaises(RuntimeError):
            deploy.plan_deployment(session, args)
        self.assertEqual([call.args[0] for call in session.client.call_args_list], ['sts'])

    def test_deploy_without_apply_never_creates_resources(self):
        session = MagicMock()
        with patch('deploy.plan_deployment', return_value={}), patch('sys.stdout', new=io.StringIO()):
            deploy.deploy(session, argparse.Namespace(apply=False))
        session.client.assert_not_called()

    def test_owned_state_rejects_stack_without_matching_tags_before_deletion(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory) / 'state.json'
            state.write_text(json.dumps({'account': '123456789012', 'region': 'us-east-2', 'stack_name': 'demo', 'deployment_id': 'owned'}))
            args = argparse.Namespace(expected_account='123456789012', region='us-east-2')
            cfn = MagicMock()
            with patch('deploy.STATE', state), patch('deploy.identity'), patch('deploy.client', return_value=cfn), patch('deploy.existing_stack', return_value={'Tags': []}):
                with self.assertRaises(RuntimeError):
                    deploy.owned_state(MagicMock(), args)
            cfn.delete_stack.assert_not_called()

    def test_template_has_private_origin_and_no_authenticated_caching(self):
        resources = build_template()['Resources']
        server = resources['Server']['Properties']
        self.assertEqual(server['InstanceType'], 't3.micro')
        self.assertEqual(server['CreditSpecification']['CPUCredits'], 'standard')
        self.assertTrue(server['BlockDeviceMappings'][0]['Ebs']['Encrypted'])
        self.assertEqual(server['MetadataOptions']['HttpTokens'], 'required')
        for rule in resources['ServerSecurityGroup']['Properties']['SecurityGroupIngress']:
            self.assertNotIn('CidrIp', rule)
            self.assertEqual(rule['FromPort'], 80)
        distribution = resources['Website']['Properties']['DistributionConfig']
        behavior = distribution['DefaultCacheBehavior']
        self.assertEqual(behavior['CachePolicyId'], '4135ea2d-6df8-44a3-9df3-4b5a84be39ad')
        self.assertEqual(behavior['OriginRequestPolicyId'], '216adef6-5c7f-47e4-b989-5492eafa07d3')
        self.assertEqual(behavior['ViewerProtocolPolicy'], 'redirect-to-https')
        self.assertIn('VpcOriginConfig', distribution['Origins'][0])
        self.assertNotIn('CustomOriginConfig', distribution['Origins'][0])

    def test_package_uses_allowlist_and_never_includes_environment_or_database(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            backend = root / 'backend'
            backend.mkdir()
            for folder in ['config', 'study']:
                (backend / folder).mkdir()
                (backend / folder / '__init__.py').write_text('')
            for name in ['Dockerfile', '.dockerignore', 'manage.py', 'requirements.txt', 'requirements-deploy.txt']:
                (backend / name).write_text('fixture')
            (backend / '.env').write_text('PRIVATE_SENTINEL')
            (backend / 'db.sqlite3').write_text('PRIVATE_SENTINEL')
            (backend / 'private-media').mkdir()
            (backend / 'private-media' / 'private.csv').write_text('PRIVATE_SENTINEL')
            (root / 'examples').mkdir()
            (root / 'examples' / 'fictional-session_metrics.csv').write_text('synthetic fixture')
            web = root / 'web'
            web.mkdir()
            (web / 'index.html').write_text('<html>synthetic demo</html>')
            target = root / 'demo.zip'
            with patch('package.COMPANION', root):
                package.package(target, web)
            with zipfile.ZipFile(target) as archive:
                self.assertNotIn('PRIVATE_SENTINEL', str(archive.read('motor-study-demo/payload.tar.gz')))
                with tarfile.open(fileobj=io.BytesIO(archive.read('motor-study-demo/payload.tar.gz'))) as payload:
                    names = payload.getnames()
                    self.assertNotIn('backend/.env', names)
                    self.assertNotIn('backend/db.sqlite3', names)
                    self.assertFalse(any('private-media' in name or 'results_v4' in name for name in names))
                    self.assertIn('web/demo/fictional-session_metrics.csv', names)
            (web / '.env').write_text('PRIVATE_SENTINEL')
            with patch('package.COMPANION', root), self.assertRaises(RuntimeError):
                package.package(target, web)


if __name__ == '__main__':
    unittest.main()
