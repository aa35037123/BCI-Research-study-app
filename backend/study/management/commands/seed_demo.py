import csv
import io
import secrets
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from study.exports import parse_session_metrics
from study.models import ExperimentUpload, Participant, Survey


class Command(BaseCommand):
    help = 'Create ten fictional participants and a researcher; print generated access codes once.'

    def add_arguments(self, parser):
        parser.add_argument('--reset-access-codes', action='store_true', help='Rotate credentials for existing DEMO accounts and demo-researcher.')

    def handle(self, *args, **options):
        User = get_user_model()
        now = timezone.now()
        for index in range(1, 11):
            name = f'DEMO-{index:03d}'
            user, created = User.objects.get_or_create(username=name)
            if not created and (user.is_staff or user.email or user.first_name or user.last_name):
                raise CommandError(f'{name} is not a fictional participant account; refusing to modify it.')
            if created or options['reset_access_codes']:
                code = secrets.token_urlsafe(15)
                user.set_password(code)
                user.save()
                user.auth_token.delete() if hasattr(user, 'auth_token') else None
                self.stdout.write(f'{name}  {code}')
            status = 'active' if index == 1 else 'completed' if index <= 7 else {8: 'consented', 9: 'invited', 10: 'withdrawn'}[index]
            participant, new_participant = Participant.objects.get_or_create(user=user, defaults={'status': status, 'joined_at': now - timedelta(days=2)})
            if not new_participant:
                continue  # Re-running never overwrites study progress or existing files.
            if index == 1:
                participant.tasks.filter(code='briefing').update(completed_at=now - timedelta(hours=2))
            if 2 <= index <= 7:
                participant.tasks.update(completed_at=now - timedelta(days=1))
                Survey.objects.create(participant=participant, focus=2 + index % 4, comfort=3 + index % 3, submitted_at=now - timedelta(days=1))
                output = io.StringIO()
                writer = csv.DictWriter(output, fieldnames=['subject', 'session', 'window_balanced_accuracy', 'window_coverage', 'n_trials'])
                writer.writeheader()
                for session, offset in [('OFF_nested', 0), ('ON1', .01), ('ON2', -.01)]:
                    writer.writerow({'subject': name, 'session': session, 'window_balanced_accuracy': round(.46 + index * .013 + offset, 3), 'window_coverage': .98, 'n_trials': 180 if session == 'OFF_nested' else 100})
                content = output.getvalue().encode()
                upload = ExperimentUpload(participant=participant, session_id='synthetic-session-01', original_name='fictional-session_metrics.csv', file_type='text/csv', size=len(content), summary=parse_session_metrics(content, name), created_at=now - timedelta(days=1))
                upload.file.save(upload.original_name, ContentFile(content), save=True)

        researcher, created = User.objects.get_or_create(username='demo-researcher')
        if not created and not researcher.is_superuser:
            raise CommandError('demo-researcher already exists without the expected role; refusing to elevate it.')
        if created or options['reset_access_codes']:
            password = secrets.token_urlsafe(20)
            researcher.set_password(password)
            researcher.is_staff = researcher.is_superuser = True
            researcher.save()
            self.stdout.write(f'demo-researcher  {password}')
        self.stdout.write('Synthetic seed complete. Save new codes locally; existing codes and progress are unchanged unless reset was requested.')
