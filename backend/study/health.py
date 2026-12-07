from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.views.decorators.http import require_GET


@require_GET
def health(request):
    """Readiness for a load balancer; expose no study records or connection details."""
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        response = JsonResponse({'status': 'ok'})
    except DatabaseError:
        response = JsonResponse({'status': 'unavailable'}, status=503)
    response['Cache-Control'] = 'no-store'
    return response
