"""Health / readiness endpoints."""

from fastapi import APIRouter

from app.core.config import settings

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "env": settings.APP_ENV,
        "version": "0.1.0",
    }


@router.get("/version")
def version():
    return {"version": "0.1.0", "stage": "M0"}