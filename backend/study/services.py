from datetime import datetime, time, timedelta, timezone as dt_timezone
from statistics import mean

from django.conf import settings
from django.utils import timezone

from .models import ExperimentUpload, Participant, Survey, Task

SUPPRESSED = 'Not enough responses to show a community summary.'


def finish_task(participant, code):
    participant.tasks.filter(code=code, completed_at__isnull=True).update(completed_at=timezone.now())
    participant.status = Participant.Status.COMPLETED if not participant.tasks.filter(completed_at__isnull=True).exists() else Participant.Status.ACTIVE
    participant.save(update_fields=['status'])


def community_summary():
    # A single server-defined cohort and time window; no participant-controlled filters.
    end_date = timezone.now().date()
    start_date = end_date - timedelta(days=settings.COMMUNITY_PERIOD_DAYS - 1)
    start = datetime.combine(start_date, time.min, tzinfo=dt_timezone.utc)
    end = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=dt_timezone.utc)
    period = {'start': start_date.isoformat(), 'end': end_date.isoformat(), 'timezone': 'UTC'}
    cohort = Participant.objects.filter(joined_at__gte=start, joined_at__lt=end).exclude(status__in=['invited', 'withdrawn'])
    n = cohort.count()
    minimum = settings.COMMUNITY_MIN_PARTICIPANTS

    def metric(key, label, value, count):
        if count < minimum:
            return {'key': key, 'label': label, 'suppressed': True, 'message': SUPPRESSED, 'participant_count': None, 'value': None, 'period': period}
        return {'key': key, 'label': label, 'suppressed': False, 'value': round(value, 1), 'participant_count': count, 'period': period}

    task_count = Task.objects.filter(participant__in=cohort).count()
    done = Task.objects.filter(participant__in=cohort, completed_at__gte=start, completed_at__lt=end).count()
    surveys = Survey.objects.filter(participant__in=cohort, submitted_at__gte=start, submitted_at__lt=end).count()
    # Latest ON1 row for each participant: each participant has equal weight,
    # even if they uploaded several files. Other sessions are never mixed into ON1.
    on1 = {}
    for upload in ExperimentUpload.objects.filter(participant__in=cohort, created_at__gte=start, created_at__lt=end):
        if upload.participant_id in on1:
            continue
        for row in upload.summary:
            if row['session'] == 'ON1':
                on1[upload.participant_id] = row['window_balanced_accuracy']
                break
    return {
        'minimum_group_size': minimum, 'period': period,
        'cohort': 'Fictional participants enrolled in this period who consented and have not withdrawn',
        'metrics': [
            metric('tasks', 'Task completion', 100 * done / task_count if task_count else 0, n),
            metric('surveys', 'Survey completion', 100 * surveys / n if n else 0, n),
            metric('on1_accuracy', 'Average ON1 balanced accuracy', 100 * mean(on1.values()) if on1 else 0, len(on1)),
        ],
    }
