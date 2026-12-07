from rest_framework import serializers
from .models import ExperimentUpload, Survey, Task

class TaskSerializer(serializers.ModelSerializer):
    title = serializers.CharField(source='get_code_display')
    class Meta:
        model = Task
        fields = ['id', 'code', 'title', 'completed_at']

class SurveySerializer(serializers.ModelSerializer):
    focus = serializers.IntegerField(min_value=1, max_value=5)
    comfort = serializers.IntegerField(min_value=1, max_value=5)
    class Meta:
        model = Survey
        fields = ['focus', 'comfort', 'submitted_at']
        read_only_fields = ['submitted_at']

class UploadSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExperimentUpload
        fields = ['id', 'session_id', 'created_at', 'original_name', 'file_type', 'size', 'summary']
        read_only_fields = fields

class UploadInputSerializer(serializers.Serializer):
    session_id = serializers.RegexField(r'^[a-zA-Z0-9_-]{1,64}$', max_length=64)
    file = serializers.FileField()
    synthetic_only = serializers.BooleanField()

    def validate_synthetic_only(self, value):
        if not value:
            raise serializers.ValidationError('Only fictional demo data is allowed.')
        return value
