# -*- coding: utf-8 -*-
"""Planning API: runs the engine for the web console (M2 partial)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.engine.obstacles import generate_trees
from app.engine.simulator import run_mission
from app.engine.terrain import Terrain, TerrainConfig

router = APIRouter(prefix="/api", tags=["planning"])


class PlanRequest(BaseModel):
    seed: int = Field(default=20261210)
    trees: int = Field(default=260, ge=0, le=2000)
    buildings: int = Field(default=8, ge=0, le=100)
    birds: int = Field(default=4, ge=0, le=20)
    start: list[float] | None = None          # [x, z]
    goal: list[float] | None = None
    safety: float = Field(default=5.0, ge=0)
    agl: float = Field(default=12.0, ge=2)
    smooth: bool = True
    planner: str = "3d"


def _downsample(matrix, step: int = 2):
    return [[round(float(v), 1) for v in row] for row in matrix[::step, ::step]]


@router.post("/plan")
def plan(req: PlanRequest):
    try:
        res = run_mission(
            seed=req.seed,
            n_trees=req.trees,
            n_buildings=req.buildings,
            n_birds=req.birds,
            flight_agl=req.agl,
            safety=req.safety,
            smooth=req.smooth,
            planner=req.planner,
            start=tuple(req.start) if req.start else None,
            goal=tuple(req.goal) if req.goal else None,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    terrain = Terrain(TerrainConfig(seed=req.seed))
    trees = generate_trees(terrain, count=req.trees, seed=req.seed)

    return {
        "seed": req.seed,
        "terrain": {
            "size": terrain.size,
            "extent": terrain.extent,
            "heights": _downsample(terrain.heights, 1),
        },
        "trees": [
            [round(o.x, 1), round(o.z, 1), round(o.ground, 1), round(o.radius, 1), round(o.height, 1)]
            for o in trees
        ],
        "buildings": res.get("buildings", []),
        "birds": res.get("birds", []),
        "dynamic": res.get("dynamic", {}),
        "start": res["start"],
        "goal": res["goal"],
        "plan": res["plan"],
        "path": res.get("plan_path", []),
        "search": res.get("search", {}),
        "trajectory": res.get("trajectory", []),
        "timeline": res.get("timeline", []),
        "decision": res.get("decision", {}),
        "metrics": res.get("metrics", {}),
    }