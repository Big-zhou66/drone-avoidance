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
    # ---- reality layer ---------------------------------------------------
    wind_speed: float = Field(default=3.0, ge=0.0, le=30.0)
    wind_dir: float = Field(default=315.0)
    use_wind: bool = True
    use_dynamics: bool = True
    use_takeoff: bool = True
    use_nfz: bool = True
    nfz: list[list[float]] | None = None
    bird_uncertainty: float = Field(default=0.5, ge=0.0, le=5.0)
    perception_range: float = Field(default=0.0, ge=0.0, le=200.0)
    battery_soc: float = Field(default=1.0, ge=0.1, le=1.0)


def _downsample(matrix, step: int = 2):
    return [[round(float(v), 1) for v in row] for row in matrix[::step, ::step]]


@router.post("/plan")
def plan(req: PlanRequest):
    nfz_zones = None
    if req.nfz is not None:
        nfz_zones = []
        for zone in req.nfz:
            if len(zone) != 3:
                raise HTTPException(status_code=400, detail="nfz 每项必须是 [x, z, radius]")
            nfz_zones.append((float(zone[0]), float(zone[1]), float(zone[2])))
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
            wind_speed=req.wind_speed,
            wind_dir=req.wind_dir,
            use_wind=req.use_wind,
            use_dynamics=req.use_dynamics,
            use_takeoff=req.use_takeoff,
            use_nfz=req.use_nfz,
            nfz_zones=nfz_zones,
            bird_uncertainty=req.bird_uncertainty,
            perception_range=req.perception_range,
            battery_soc=req.battery_soc,
            start=tuple(req.start) if req.start else None,
            goal=tuple(req.goal) if req.goal else None,
        )
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        if "no free" in msg:
            msg = "场景没有可用的起降点（禁飞区或障碍物过多），请调整禁飞区/建筑/树木参数"
        raise HTTPException(status_code=400, detail=msg) from exc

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
        "building_count": res.get("building_count", 0),
        "bird_count": res.get("bird_count", 0),
        "nfz": res.get("nfz", []),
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
        "outcome": res.get("outcome", ""),
        "action": res.get("action", ""),
        "outcome_label": res.get("outcome_label", ""),
        "action_label": res.get("action_label", ""),
        "outcome_reason": res.get("outcome_reason", ""),
        "failure_code": res.get("failure_code", ""),
        "failure_reason": res.get("failure_reason", ""),
        "metrics": res.get("metrics", {}),
        "vehicle": res.get("vehicle", {}),
        "wind": res.get("wind", {}),
        "profile": res.get("profile", {}),
        "realism": res.get("realism", {}),
        "safety": res.get("safety", {}),
    }