from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from .exports import parse_session_metrics
from .models import ExperimentUpload, Participant, Survey
from .serializers import SurveySerializer, TaskSerializer, UploadInputSerializer, UploadSerializer
from .services import community_summary, finish_task


def participant_for(request, lock=False, writable=False):
    query = Participant.objects.select_for_update() if lock else Participant.objects
    participant = get_object_or_404(query, user=request.user)
    if writable and participant.status in ['invited', 'withdrawn']:
        raise PermissionDenied('Consent is required. Withdrawn participants cannot submit study data.')
    return participant


class LoginThrottle(AnonRateThrottle):
    scope = 'login'


class LoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LoginThrottle]

    def post(self, request):
        participant_id, code = request.data.get('participant_id'), request.data.get('access_code')
        if not isinstance(participant_id, str) or not isinstance(code, str) or len(participant_id) > 150 or len(code) > 256:
            raise ValidationError('Enter your participant ID and access code.')
        user = authenticate(request, username=participant_id.strip(), password=code)
        if not user or user.is_staff or not Participant.objects.filter(user=user).exists():
            return Response({'detail': 'Participant ID or access code is incorrect.'}, status=401)
        token, _ = Token.objects.get_or_create(user=user)
        if token.created < timezone.now() - timedelta(hours=settings.TOKEN_TTL_HOURS):
            token.delete()
            token = Token.objects.create(user=user)
        return Response({'token': token.key, 'participant_id': user.username})


class LogoutView(APIView):
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=204)


class DashboardView(APIView):
    def get(self, request):
        participant = participant_for(request)
        survey = Survey.objects.filter(participant=participant).first()
        uploads = participant.uploads.all()
        return Response({
            'participant_id': request.user.username, 'status': participant.status,
            'joined_at': participant.joined_at, 'tasks': TaskSerializer(participant.tasks.all(), many=True).data,
            'survey': SurveySerializer(survey).data if survey else None,
            'uploads': UploadSerializer(uploads, many=True).data,
            'upload_limit_bytes': settings.MAX_UPLOAD_BYTES,
            'community': community_summary(),
        })


class ConsentView(APIView):
    @transaction.atomic
    def post(self, request):
        participant = participant_for(request, lock=True)
        if request.data.get('agree') is not True:
            raise ValidationError('Please confirm the demo participation statement.')
        if participant.status == 'withdrawn':
            raise PermissionDenied('A withdrawn participant cannot rejoin this demo.')
        if participant.status == 'invited':
            participant.status = 'consented'
            participant.save(update_fields=['status'])
        return Response({'status': participant.status})


class WithdrawView(APIView):
    @transaction.atomic
    def post(self, request):
        participant = participant_for(request, lock=True)
        if request.data.get('confirm') is not True:
            raise ValidationError('Confirm withdrawal to continue.')
        participant.status = 'withdrawn'
        participant.save(update_fields=['status'])
        return Response({'status': participant.status})


class TaskCompleteView(APIView):
    @transaction.atomic
    def post(self, request, task_id):
        participant = participant_for(request, lock=True, writable=True)
        task = get_object_or_404(participant.tasks, pk=task_id)
        if task.code != 'briefing':
            raise ValidationError('This task completes automatically when you submit its survey or file.')
        finish_task(participant, 'briefing')
        return Response({'detail': 'Briefing completed.'})


class SurveyView(APIView):
    def get(self, request):
        survey = get_object_or_404(Survey, participant=participant_for(request))
        return Response(SurveySerializer(survey).data)

    @transaction.atomic
    def post(self, request):
        participant = participant_for(request, lock=True, writable=True)
        if Survey.objects.filter(participant=participant).exists():
            return Response({'detail': 'Your survey has already been submitted.'}, status=409)
        serializer = SurveySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(participant=participant)
        finish_task(participant, 'survey')
        return Response(serializer.data, status=201)


class UploadView(APIView):
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        return Response(UploadSerializer(participant_for(request).uploads.all(), many=True).data)

    @transaction.atomic
    def post(self, request):
        participant = participant_for(request, lock=True, writable=True)
        serializer = UploadInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        file = data['file']
        if file.size > settings.MAX_UPLOAD_BYTES:
            raise ValidationError({'file': f'File must be at most {settings.MAX_UPLOAD_BYTES} bytes.'})
        if Path(file.name).suffix.lower() != '.csv' or file.content_type not in ['text/csv', 'application/csv', 'text/plain', 'application/octet-stream', 'application/vnd.ms-excel']:
            raise ValidationError({'file': 'Choose a CSV session_metrics export. Models, EEG files, and executable files are not accepted.'})
        name = Path(file.name).name
        if len(name) > 160 or not name.isprintable():
            raise ValidationError({'file': 'Use a printable file name of at most 160 characters.'})
        if participant.uploads.filter(session_id=data['session_id']).exists():
            return Response({'detail': 'This session ID already has an upload. Choose a new session ID.'}, status=409)
        summary = parse_session_metrics(file.read(), request.user.username)
        file.seek(0)
        upload = ExperimentUpload(
            participant=participant, session_id=data['session_id'], original_name=name,
            size=file.size, file_type='text/csv', summary=summary,
        )
        try:
            upload.file.save(name, file, save=False)
            upload.save()
            finish_task(participant, 'upload')
        except Exception:
            # Storage is not transactional; remove the object if database persistence fails.
            if upload.file.name:
                upload.file.delete(save=False)
            raise
        return Response({'detail': 'Experiment results uploaded successfully.', 'upload': UploadSerializer(upload).data}, status=status.HTTP_201_CREATED)


class DownloadView(APIView):
    def get(self, request, upload_id):
        query = ExperimentUpload.objects.all()
        if not request.user.is_staff:
            query = query.filter(participant=participant_for(request))
        upload = get_object_or_404(query, pk=upload_id)
        try:
            response = FileResponse(upload.file.open('rb'), as_attachment=True, filename=upload.original_name, content_type='application/octet-stream')
        except FileNotFoundError as exc:
            raise Http404('File is no longer available.') from exc
        response['X-Content-Type-Options'] = 'nosniff'
        response['Cache-Control'] = 'private, no-store'
        return response


class CommunityView(APIView):
    def get(self, request):
        if not request.user.is_staff:
            participant_for(request)
        return Response(community_summary())


class ResearchCommunityView(CommunityView):
    permission_classes = [IsAdminUser]
