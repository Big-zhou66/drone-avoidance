# -*- coding: utf-8 -*-
"""Planning API: runs the engine for the web console (M2 partial).

Two request modes share the same route:

* **free scene** (``scenario`` omitted / ``None``) - the historical behaviour:
  trees / buildings / NFZ / start / goal come from the request parameters and
  the planning seed; the response fields are unchanged.
* **structured demo level** (``scenario`` = ``pass`` / ``forest`` /
  ``village`` / ``birds`` / ``stress``) - the terrain, trees, buildings, NFZ
  and start/goal come from :mod:`app.engine.scenarios` so that every planner
  comparison sees the exact same scene.  Only the following request knobs stay
  live in scenario mode: ``planner`` (``3d`` / ``2.5d`` / ``apf``),
  ``use_dynamics`` (``false`` also disables the birds), ``use_wind`` /
  ``wind_speed``, ``use_takeoff``, ``use_nfz`` (or ``nfz: []``), ``birds: 0``
  (no-dynamic ablation) and ``smooth``.  Stale layout fields from a form
  (``seed`` / ``trees`` / ``buildings`` / ``start`` / ``goal`` / non-empty
  ``nfz`` / ``battery_soc`` / ``perception_range`` / ``safety`` / ``agl``) are
  ignored so the scenario stays intact.  The response adds ``scenario``
  metadata, the actual effective ``params`` (to sync the form), ``direct``
  (straight-line conflict assessment) and ``trees`` (the scenario's real
  trees - never overwritten by ``generate_trees``).
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.engine.obstacles import generate_trees
from app.engine.scenarios import SCENARIO_IDS, build_scenario
from app.engine.simulator import run_mission
from app.engine.terrain import Terrain, TerrainConfig

router = APIRouter(prefix="/api", tags=["planning"])

PLANNERS = ("3d", "2.5d", "apf")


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
    scenario: str | None = None               # structured demo level id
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
    # APF lookahead for planner="2.5d".  Omitted: free scenes keep the
    # historical default 4; structured scenarios use 2 (default 4 makes the
    # local APF cut corners and lock onto a waypoint it never advances).
    local_lookahead: int | None = Field(default=None, ge=1, le=12)


def _downsample(matrix, step: int = 2):
    return [[round(float(v), 1) for v in row] for row in matrix[::step, ::step]]


def _parse_nfz(zone_list) -> list[tuple[float, float, float]]:
    zones: list[tuple[float, float, float]] = []
    for zone in zone_list:
        if len(zone) != 3:
            raise HTTPException(status_code=400, detail="nfz 每项必须是 [x, z, radius]")
        zones.append((float(zone[0]), float(zone[1]), float(zone[2])))
    return zones


def _free_mission(req: PlanRequest, planner: str, nfz_zones):
    return run_mission(
        seed=req.seed,
        n_trees=req.trees,
        n_buildings=req.buildings,
        n_birds=req.birds,
        flight_agl=req.agl,
        safety=req.safety,
        smooth=req.smooth,
        planner=planner,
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
        local_lookahead=req.local_lookahead,
    )


def _scenario_mission(req: PlanRequest, planner: str, layout, fields: set[str]):
    """Run a structured scenario with the allowed request overrides."""
    use_dynamics = bool(req.use_dynamics)
    use_wind = bool(req.use_wind)
    wind_speed = float(req.wind_speed) if "wind_speed" in fields else float(layout.wind_speed)
    wind_dir = float(req.wind_dir) if "wind_dir" in fields else float(layout.wind_dir)
    use_takeoff = bool(req.use_takeoff)
    use_nfz = bool(req.use_nfz)

    # birds: scenario default, except the "no dynamic" ablation (birds: 0 or
    # use_dynamics: false).  The layout itself (terrain/trees/buildings/NFZ/
    # start/goal) is never changed by the bird count.
    if ("use_dynamics" in fields and not use_dynamics) or (
        "birds" in fields and int(req.birds) == 0
    ):
        n_birds = 0
    else:
        n_birds = int(layout.birds)

    # NFZ: owned by the scenario.  use_nfz=false or nfz=[] removes them for the
    # "no NFZ" ablation; a non-empty stale form list is ignored.
    if not use_nfz:
        nfz_zones: list[tuple[float, float, float]] | None = []
    elif "nfz" in fields and req.nfz is not None and len(req.nfz) == 0:
        nfz_zones = []
    else:
        nfz_zones = None

    # 2.5D APF lookahead: scenarios default to 2 so the local tracker can
    # follow the A* polyline (default 4 locks onto a skipped waypoint); an
    # explicit local_lookahead (e.g. 4) reproduces the historical setting.
    la = req.local_lookahead
    if la is None and planner == "2.5d":
        la = 2

    return run_mission(
        seed=layout.seed,
        n_trees=len(layout.trees),
        n_buildings=len(layout.buildings),
        n_birds=n_birds,
        flight_agl=layout.agl,
        safety=layout.safety,
        smooth=bool(req.smooth),
        planner=planner,
        local_lookahead=la,
        wind_speed=wind_speed,
        wind_dir=wind_dir,
        use_wind=use_wind,
        use_dynamics=use_dynamics,
        use_takeoff=use_takeoff,
        use_nfz=use_nfz,
        nfz_zones=nfz_zones,
        bird_uncertainty=layout.bird_uncertainty,
        perception_range=layout.perception_range,
        battery_soc=layout.battery_soc,
        scenario=layout.id,
    )


@router.post("/plan")
def plan(req: PlanRequest):
    fields_set = getattr(req, "model_fields_set", None)
    fields = set(fields_set) if fields_set is not None else set()

    planner = str(req.planner).strip().lower()
    if planner not in PLANNERS:
        raise HTTPException(
            status_code=400,
            detail=f"planner 仅支持 {' / '.join(PLANNERS)}，收到 {req.planner!r}",
        )

    layout = None
    if req.scenario is not None:
        sid = str(req.scenario).strip().lower()
        if not sid:
            raise HTTPException(
                status_code=400,
                detail="scenario 为空；自由场景请不传 scenario 或传 null",
            )
        if sid not in SCENARIO_IDS:
            raise HTTPException(
                status_code=400,
                detail=f"未知场景 scenario={req.scenario!r}，可选：{', '.join(SCENARIO_IDS)}",
            )
        layout = build_scenario(sid)

    try:
        if layout is not None:
            # validate the shared nfz field format even though only [] is used
            if req.nfz is not None:
                _parse_nfz(req.nfz)
            res = _scenario_mission(req, planner, layout, fields)
        else:
            nfz_zones = _parse_nfz(req.nfz) if req.nfz is not None else None
            res = _free_mission(req, planner, nfz_zones)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        if "no free" in msg:
            msg = "场景没有可用的起降点（禁飞区或障碍物过多），请调整禁飞区/建筑/树木参数"
        raise HTTPException(status_code=400, detail=msg) from exc

    if layout is not None:
        # scenario trees are the ones actually used by the planner: never
        # replace them with generate_trees()
        terrain = layout.terrain
        trees = layout.trees
    else:
        terrain = Terrain(TerrainConfig(seed=req.seed))
        trees = generate_trees(terrain, count=req.trees, seed=req.seed)

    payload = {
        "seed": req.seed if layout is None else layout.seed,
        "planner": planner,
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
        "local": res.get("local", {}),
        "failure_code": res.get("failure_code", ""),
        "failure_reason": res.get("failure_reason", ""),
        "metrics": res.get("metrics", {}),
        "vehicle": res.get("vehicle", {}),
        "wind": res.get("wind", {}),
        "profile": res.get("profile", {}),
        "realism": res.get("realism", {}),
        "safety": res.get("safety", {}),
    }
    # normalize the local tracker summary: ``arrived`` is explicit for every
    # planner (3D: always True; 2.5D: local.status == "arrived"; APF: already set)
    local = dict(payload.get("local") or {})
    if local and "arrived" not in local:
        local["arrived"] = local.get("status") == "arrived"
    if planner == "2.5d" and local:
        la_eff = (
            req.local_lookahead
            if req.local_lookahead is not None
            else (2 if layout is not None else 4)
        )
        local["lookahead"] = int(la_eff)
    payload["local"] = local
    if layout is not None:
        # scenario metadata + real effective params + direct-flight reference
        payload["scenario"] = res.get("scenario")
        payload["params"] = res.get("params")
        payload["direct"] = res.get("direct")
    return payload