import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class Participant(models.Model):
    class Status(models.TextChoices):
        INVITED = 'invited', 'Invited'
        CONSENTED = 'consented', 'Consented'
        ACTIVE = 'active', 'Active'
        COMPLETED = 'completed', 'Completed'
        WITHDRAWN = 'withdrawn', 'Withdrawn'

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.INVITED)
    joined_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return self.user.username


class Task(models.Model):
    CODES = [('briefing', 'Read study briefing'), ('survey', 'Complete study survey'), ('upload', 'Upload experiment results')]
    participant = models.ForeignKey(Participant, related_name='tasks', on_delete=models.CASCADE)
    code = models.CharField(max_length=12, choices=CODES)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['participant', 'code'], name='one_task_per_code')]
        ordering = ['id']

    def __str__(self):
        return self.get_code_display()


class Survey(models.Model):
    participant = models.OneToOneField(Participant, related_name='survey', on_delete=models.CASCADE)
    focus = models.PositiveSmallIntegerField()
    comfort = models.PositiveSmallIntegerField()
    submitted_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(focus__gte=1, focus__lte=5), name='focus_range'),
            models.CheckConstraint(condition=models.Q(comfort__gte=1, comfort__lte=5), name='comfort_range'),
        ]


def private_upload_path(instance, filename):
    # Random paths; never reuse a client-supplied path or expose IDs in object keys.
    return f'experiments/{uuid.uuid4().hex}.csv'


class ExperimentUpload(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    participant = models.ForeignKey(Participant, related_name='uploads', on_delete=models.CASCADE)
    session_id = models.SlugField(max_length=64)
    created_at = models.DateTimeField(default=timezone.now)
    original_name = models.CharField(max_length=160)
    file_type = models.CharField(max_length=32, default='text/csv')
    size = models.PositiveIntegerField()
    file = models.FileField(upload_to=private_upload_path)
    # Only validated display fields; the complete original export remains in private storage.
    summary = models.JSONField(default=list)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['participant', 'session_id'], name='one_upload_per_session')]
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.participant} / {self.session_id}'
