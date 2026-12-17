"""Celery application (M0 placeholder; tasks added in M2)."""

from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "drone-avoidance",
    broker=settings.redis_url,
    backend=settings.redis_url.rsplit("/", 1)[0] + "/1",
)

celery_app.conf.update(
    task_track_started=True,
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="Asia/Shanghai",
    enable_utc=True,
)