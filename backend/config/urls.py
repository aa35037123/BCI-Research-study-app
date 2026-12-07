from django.contrib import admin
from django.urls import path
from study import views
from study.admin import community_admin
from study.health import health

urlpatterns = [
    path('health/', health),
    path('admin/community/', admin.site.admin_view(community_admin), name='admin-community'),
    path('admin/', admin.site.urls),
    path('api/auth/login/', views.LoginView.as_view()),
    path('api/auth/logout/', views.LogoutView.as_view()),
    path('api/me/', views.DashboardView.as_view()),
    path('api/me/consent/', views.ConsentView.as_view()),
    path('api/me/withdraw/', views.WithdrawView.as_view()),
    path('api/me/tasks/<int:task_id>/complete/', views.TaskCompleteView.as_view()),
    path('api/me/survey/', views.SurveyView.as_view()),
    path('api/me/uploads/', views.UploadView.as_view()),
    path('api/uploads/<uuid:upload_id>/download/', views.DownloadView.as_view(), name='upload-download'),
    path('api/community/', views.CommunityView.as_view()),
    path('api/research/community/', views.ResearchCommunityView.as_view()),
]
