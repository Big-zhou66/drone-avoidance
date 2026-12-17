"""FastAPI entry point (M0 skeleton)."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.api.plan import router as plan_router
from app.core.config import settings

app = FastAPI(
    title="低空无人机智能避障路径规划决策系统",
    description="Mountain terrain obstacle-avoidance planning & decision backend",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(plan_router)


@app.get("/")
def root():
    return {
        "name": settings.APP_NAME,
        "env": settings.APP_ENV,
        "message": "drone avoidance api is running",
        "docs": "/docs",
    }