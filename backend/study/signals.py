from django.db.models.signals import post_save
from django.dispatch import receiver
from .models import Participant, Task

@receiver(post_save, sender=Participant)
def assign_tasks(sender, instance, created, **kwargs):
    if created:
        Task.objects.bulk_create([Task(participant=instance, code=code) for code, _ in Task.CODES])
