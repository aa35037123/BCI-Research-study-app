import io
import json
import tempfile
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import ExperimentUpload, Participant, Survey
from .services import SUPPRESSED, community_summary


class StudyTests(APITestCase):
    def setUp(self):
        self.media = tempfile.TemporaryDirectory()
        self.settings_override = override_settings(MEDIA_ROOT=self.media.name, REST_FRAMEWORK={
            'DEFAULT_AUTHENTICATION_CLASSES': ['study.authentication.ExpiringTokenAuthentication', 'rest_framework.authentication.SessionAuthentication'],
            'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
            'DEFAULT_THROTTLE_RATES': {'login': '10000/hour'},
        })
        self.settings_override.enable()
        self.addCleanup(self.media.cleanup)
        self.addCleanup(self.settings_override.disable)
        self.password = 'test-only-' + str(timezone.now().timestamp())
        self.user = get_user_model().objects.create_user(username='DEMO-001', password=self.password)
        self.participant = Participant.objects.create(user=self.user, status='active')
        other_user = get_user_model().objects.create_user(username='DEMO-002', password=self.password)
        self.other = Participant.objects.create(user=other_user, status='active')
        self.token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + self.token.key)

    def csv(self, subject='DEMO-001', accuracy='0.54', session='ON1'):
        return f'subject,session,window_balanced_accuracy,window_coverage,n_trials\n{subject},{session},{accuracy},0.98,100\n'.encode()

    @override_settings(DEBUG=False, SECURE_SSL_REDIRECT=True, SECURE_REDIRECT_EXEMPT=[r'^health/$'])
    def test_health_is_anonymous_private_and_works_for_internal_http_probes(self):
        from unittest.mock import patch
        from django.db import OperationalError
        self.client.credentials()
        response = self.client.get('/health/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})
        self.assertEqual(response['Cache-Control'], 'no-store')
        with patch('study.health.connection.cursor', side_effect=OperationalError('private database details')):
            response = self.client.get('/health/')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'unavailable'})

    def upload(self, content=None, session='session-1', name='session_metrics.csv', mime='text/csv', **extra):
        return self.client.post('/api/me/uploads/', {
            'session_id': session, 'synthetic_only': True,
            'file': SimpleUploadedFile(name, content if content is not None else self.csv(), content_type=mime), **extra,
        }, format='multipart')

    def test_login_requires_secret_and_expires_and_logout_revokes(self):
        self.client.credentials()
        self.assertEqual(self.client.get('/api/me/').status_code, 401)
        self.assertEqual(self.client.post('/api/auth/login/', {'participant_id': 'DEMO-001', 'access_code': 'wrong'}).status_code, 401)
        login = self.client.post('/api/auth/login/', {'participant_id': 'DEMO-001', 'access_code': self.password})
        self.assertEqual(login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + login.data['token'])
        Token.objects.filter(user=self.user).update(created=timezone.now() - timedelta(hours=13))
        self.assertEqual(self.client.get('/api/me/').status_code, 401)
        login = self.client.post('/api/auth/login/', {'participant_id': 'DEMO-001', 'access_code': self.password})
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + login.data['token'])
        self.assertEqual(self.client.post('/api/auth/logout/').status_code, 204)
        self.assertEqual(self.client.get('/api/me/').status_code, 401)

    def test_participant_cannot_access_other_tasks_files_or_researcher(self):
        own_upload = self.upload().data['upload']
        self.client.force_authenticate(user=self.other.user)
        self.assertEqual(self.client.get(f"/api/uploads/{own_upload['id']}/download/").status_code, 404)
        task = self.participant.tasks.get(code='briefing')
        self.assertEqual(self.client.post(f'/api/me/tasks/{task.pk}/complete/').status_code, 404)
        self.assertEqual(self.client.get('/api/research/community/').status_code, 403)
        dashboard = self.client.get('/api/me/?participant_id=DEMO-001').data
        self.assertEqual(dashboard['participant_id'], 'DEMO-002')
        self.assertEqual(dashboard['uploads'], [])
        self.assertNotIn('DEMO-001', json.dumps(dashboard, default=str))
        self.client.force_authenticate(user=None)
        self.client.credentials()
        self.client.force_login(self.other.user)
        self.assertEqual(self.client.get('/admin/study/participant/').status_code, 302)

    def test_csv_validation_size_type_identity_duplicates_and_no_execution(self):
        for content in [b'invalid', b'\xff', self.csv(accuracy='nan'), self.csv(accuracy='inf'), self.csv(accuracy='1.1'), self.csv(session='ON3'), self.csv(subject='P010'), self.csv() + self.csv().split(b'\n', 1)[1]]:
            self.assertEqual(self.upload(content).status_code, 400, content)
        self.assertEqual(self.upload(name='model.joblib').status_code, 400)
        self.assertEqual(self.upload(mime='application/javascript').status_code, 400)
        self.assertEqual(self.upload(synthetic_only=False).status_code, 400)
        with override_settings(MAX_UPLOAD_BYTES=10):
            self.assertEqual(self.upload().status_code, 400)
        self.assertEqual(ExperimentUpload.objects.count(), 0)
        result = self.upload()
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(result.data['upload']['size'], len(self.csv()))
        self.assertEqual(result.data['upload']['summary'][0]['window_balanced_accuracy'], .54)
        self.assertEqual(self.upload().status_code, 409)
        download = self.client.get(f"/api/uploads/{result.data['upload']['id']}/download/")
        self.assertEqual(download.status_code, 200)
        self.assertIn('attachment', download['Content-Disposition'])
        self.assertEqual(b''.join(download.streaming_content), self.csv())
        self.assertNotIn('file', result.data['upload'])

    def test_survey_and_task_completion_and_consent_and_withdrawal(self):
        self.participant.status = 'invited'
        self.participant.save()
        self.assertEqual(self.upload().status_code, 403)
        self.assertEqual(self.client.post('/api/me/consent/', {'agree': False}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/me/consent/', {'agree': True}, format='json').data['status'], 'consented')
        survey_task = self.participant.tasks.get(code='survey')
        self.assertEqual(self.client.post(f'/api/me/tasks/{survey_task.pk}/complete/').status_code, 400)
        self.assertEqual(self.client.post('/api/me/survey/', {'focus': 6, 'comfort': 2}).status_code, 400)
        self.assertEqual(self.client.post('/api/me/survey/', {'focus': 4, 'comfort': 3, 'participant': self.other.pk}).status_code, 201)
        self.assertTrue(Survey.objects.filter(participant=self.participant).exists())
        self.assertEqual(self.client.post('/api/me/survey/', {'focus': 4, 'comfort': 3}).status_code, 409)
        briefing = self.participant.tasks.get(code='briefing')
        self.client.post(f'/api/me/tasks/{briefing.pk}/complete/')
        self.assertEqual(self.upload().status_code, 201)
        self.assertEqual(self.client.get('/api/me/').data['status'], 'completed')
        self.assertEqual(self.client.post('/api/me/withdraw/', {'confirm': True}, format='json').status_code, 200)
        self.assertEqual(self.upload(session='second').status_code, 403)
        self.assertEqual(self.client.post('/api/me/consent/', {'agree': True}, format='json').status_code, 403)

    def test_privacy_threshold_applies_to_each_metric_and_never_leaks_members(self):
        summary = community_summary()
        for metric in summary['metrics']:
            self.assertTrue(metric['suppressed'])
            self.assertEqual(metric['message'], SUPPRESSED)
            self.assertIsNone(metric['value'])
            self.assertIsNone(metric['participant_count'])
        for index in range(3, 6):
            user = get_user_model().objects.create_user(username=f'DEMO-{index:03d}')
            Participant.objects.create(user=user, status='active')
        summary = community_summary()
        self.assertFalse(summary['metrics'][0]['suppressed'])
        self.assertEqual(summary['metrics'][0]['participant_count'], 5)
        self.upload()
        summary = community_summary()
        self.assertTrue(summary['metrics'][2]['suppressed'])
        self.assertNotIn('DEMO-', json.dumps(summary))
        with override_settings(COMMUNITY_MIN_PARTICIPANTS=6):
            self.assertTrue(community_summary()['metrics'][0]['suppressed'])
        self.other.status = 'withdrawn'
        self.other.save()
        self.assertTrue(community_summary()['metrics'][0]['suppressed'])

    def test_seed_is_synthetic_idempotent_and_aggregates_from_stored_records(self):
        get_user_model().objects.all().delete()
        out = io.StringIO()
        call_command('seed_demo', stdout=out)
        self.assertEqual(Participant.objects.count(), 10)
        self.assertEqual(ExperimentUpload.objects.count(), 6)
        summary = community_summary()
        self.assertEqual(summary['metrics'][2]['participant_count'], 6)
        self.assertFalse(summary['metrics'][2]['suppressed'])
        # Re-uploading improves the newest ON1 for DEMO-002, without double-counting them.
        self.client.force_authenticate(user=get_user_model().objects.get(username='DEMO-002'))
        self.upload(self.csv(subject='DEMO-002', accuracy='.9'), session='new-session')
        changed = community_summary()['metrics'][2]
        self.assertEqual(changed['participant_count'], 6)
        self.assertGreater(changed['value'], summary['metrics'][2]['value'])
        call_command('seed_demo', stdout=io.StringIO())
        self.assertEqual(ExperimentUpload.objects.count(), 7)
        self.assertFalse(get_user_model().objects.exclude(email='').exists())
        old = timezone.now() - timedelta(days=40)
        ExperimentUpload.objects.update(created_at=old)
        self.assertTrue(community_summary()['metrics'][2]['suppressed'])
        Participant.objects.update(joined_at=old)
        self.assertTrue(community_summary()['metrics'][0]['suppressed'])

    def test_researcher_can_review_metadata_download_and_aggregates(self):
        result = self.upload().data['upload']
        staff = get_user_model().objects.create_superuser(username='test-researcher', password=self.password)
        self.client.credentials()
        self.client.force_login(staff)
        self.assertEqual(self.client.get('/admin/study/participant/').status_code, 200)
        self.assertEqual(self.client.get('/admin/community/').status_code, 200)
        self.assertEqual(self.client.get('/api/research/community/').status_code, 200)
        self.assertEqual(self.client.get(f"/api/uploads/{result['id']}/download/").status_code, 200)
        self.assertEqual(self.client.post('/api/auth/login/', {'participant_id': staff.username, 'access_code': self.password}).status_code, 401)
