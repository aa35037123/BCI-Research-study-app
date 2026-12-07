from django.contrib import admin
from django.template.response import TemplateResponse
from django.urls import reverse
from django.utils.html import format_html

from .models import ExperimentUpload, Participant, Survey, Task
from .services import community_summary

admin.site.site_header = 'Motor Study · Research desk'
admin.site.site_title = 'Motor Study demo'
admin.site.index_title = 'Fictional study records'
admin.site.index_template = 'admin/study_index.html'


class TaskInline(admin.TabularInline):
    model = Task
    fields = ['code', 'completed_at']
    readonly_fields = fields
    extra = 0
    can_delete = False
    def has_add_permission(self, request, obj=None):
        return False


class SurveyInline(admin.TabularInline):
    model = Survey
    readonly_fields = ['focus', 'comfort', 'submitted_at']
    extra = 0
    can_delete = False
    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Participant)
class ParticipantAdmin(admin.ModelAdmin):
    list_display = ['participant_id', 'status', 'completed_tasks', 'survey_status', 'upload_count', 'joined_at']
    list_filter = ['status']
    search_fields = ['user__username']
    inlines = [TaskInline, SurveyInline]
    list_select_related = ['user']

    @admin.display(description='Participant ID', ordering='user__username')
    def participant_id(self, obj):
        return obj.user.username

    @admin.display(description='Tasks complete')
    def completed_tasks(self, obj):
        return f'{obj.tasks.filter(completed_at__isnull=False).count()} / {obj.tasks.count()}'

    @admin.display(description='Survey complete', boolean=True)
    def survey_status(self, obj):
        return Survey.objects.filter(participant=obj).exists()

    def upload_count(self, obj):
        return obj.uploads.count()


@admin.register(ExperimentUpload)
class UploadAdmin(admin.ModelAdmin):
    list_display = ['participant', 'session_id', 'original_name', 'file_type', 'size', 'created_at', 'download']
    list_filter = ['created_at']
    search_fields = ['participant__user__username', 'session_id']
    readonly_fields = ['participant', 'session_id', 'created_at', 'original_name', 'file_type', 'size', 'summary', 'download']
    fields = readonly_fields

    @admin.display(description='File')
    def download(self, obj):
        return format_html('<a href="{}">Download CSV</a>', reverse('upload-download', args=[obj.pk]))

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


def community_admin(request):
    return TemplateResponse(request, 'admin/community.html', {
        **admin.site.each_context(request), 'title': 'Community summaries', 'community': community_summary(),
    })
