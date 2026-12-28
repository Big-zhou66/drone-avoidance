# -*- coding: utf-8 -*-
"""End-to-end mission orchestration.

Two planners are available:

* ``planner="3d"``   — true 3-D A* over a voxel grid (robust in dense scenes)
* ``planner="2.5d"`` — 2.5-D A* + APF local avoidance (baseline / comparison)

Both share the same terrain, obstacles, dynamic birds, decision layer and
metrics, so they can be compared under identical conditions.

Reality layer (v3):
* vertical take-off / landing legs
* vehicle dynamics: curvature-limited speed profile, acceleration, climb
* battery: power model, energy integral, reserve check
* wind field with terrain modification (slope speed-up, updraft/downdraft)
"""

from __future__ import annotations

from dataclasses import replace
import math
import time

import numpy as np

from .decision import DecisionConfig, assess_path, decide
from .dynamic import assess_dynamic, generate_birds, resolve_birds
from .global_plan import CostWeights, astar
from .local_plan import LocalConfig, apf_track
from .metrics import compute_metrics
from .obstacles import Obstacle, crown_field, generate_buildings, generate_trees
from .plan3d import Plan3DConfig, astar3d
from .terrain import Terrain, TerrainConfig
from .trajectory import chaikin, dynamic_timing, time_parameterize
from .vehicle import VehicleConfig
from .wind import WindConfig, wind_at

OUTCOME_LABELS = {
    "COMPLETE": "任务成功",
    "RETURN": "中止任务并返航",
    "HOVER": "悬停等待",
    "ABORT": "任务失败",
}
ACTION_LABELS = {
    "GO": "继续执行",
    "RTH": "返航保护",
    "HOLD": "悬停等待",
    "ABORT": "中止任务",
}


def search_payload_3d(samples, trace=None, expanded=None, open_peak=None) -> dict:
    """Compact search-process payload for the 3-D planning replay.

    ``order`` keeps the historical [x, y, z] expansion list; ``trace`` adds the
    sampled search tree as [x, y, z, parent_x, parent_y, parent_z].
    """
    payload = {
        "mode": "3d",
        "order": [
            [round(float(x), 1), round(float(y), 1), round(float(z), 1)]
            for x, y, z in (samples or [])
        ],
    }
    if trace:
        payload["trace"] = [
            [round(float(v), 1) for v in row[:6]] for row in trace[:600]
        ]
    if expanded is not None:
        payload["expanded"] = int(expanded)
    if open_peak is not None:
        payload["open_peak"] = int(open_peak)
    return payload


def pick_endpoints(
    terrain: Terrain,
    surf: np.ndarray,
    safety: float,
    *,
    obstacles=None,
    min_agl: float = 8.0,
    max_agl: float = 60.0,
) -> tuple[tuple[float, float], tuple[float, float]]:
    """Pick an opposite-corner pair of free cells (deterministic).

    When ``obstacles`` is given, cells whose vertical column is completely
    blocked inside the low-altitude band (tall crown overhead) are skipped.
    """
    n = terrain.size
    free = np.argwhere(surf > safety + 2.0)
    if len(free) == 0:
        raise ValueError("no free cells")

    # the 3D planner snaps to a coarse grid; choose endpoints on that grid
    step = max(1, int(round(Plan3DConfig().xy_res / terrain.resolution)))
    grid_mask = (free[:, 0] % step == 0) & (free[:, 1] % step == 0)
    free = free[grid_mask]

    if obstacles:
        top_field = np.zeros((terrain.size, terrain.size))
        for o in obstacles:
            infl = o.radius + safety + 4.5
            m = ((terrain.gx - o.x) ** 2 + (terrain.gz - o.z) ** 2) < infl ** 2
            top_field[m] = np.maximum(top_field[m], o.ground + o.height)
        fi = free[:, 0]
        fj = free[:, 1]
        h = terrain.heights[fi, fj]
        top = top_field[fi, fj]
        y_cap = 4.0 + 49.0 * 6.0
        y_hi = np.minimum(y_cap, h + max_agl)
        req = np.where(top > 0.0, top + safety + 2.5, 0.0)
        y_need = np.maximum(h + min_agl, req)
        kmin = np.ceil((y_need - 4.0) / 6.0)
        kmax = np.floor((y_hi - 4.0) / 6.0)
        ok = (kmin <= kmax) & (kmin >= 0) & (kmax <= 49)
        free = free[ok]
        if len(free) == 0:
            raise ValueError("no free 3D cells")

    lo, hi = 0.18, 0.34
    a_mask = (
        (free[:, 0] > n * lo) & (free[:, 0] < n * hi)
        & (free[:, 1] > n * lo) & (free[:, 1] < n * hi)
    )
    b_mask = (
        (free[:, 0] > n * (1 - hi)) & (free[:, 0] < n * (1 - lo))
        & (free[:, 1] > n * (1 - hi)) & (free[:, 1] < n * (1 - lo))
    )
    a = free[a_mask][0] if a_mask.any() else free[0]
    b = free[b_mask][-1] if b_mask.any() else free[-1]
    return (float(terrain.xs[a[0]]), float(terrain.xs[a[1]])), (
        float(terrain.xs[b[0]]),
        float(terrain.xs[b[1]]),
    )


def add_takeoff_landing(
    trajectory: list[tuple[float, float, float]],
    terrain: Terrain,
) -> list[tuple[float, float, float]]:
    """Prepend a vertical take-off leg and append a vertical landing leg."""
    if not trajectory:
        return trajectory
    pts = [tuple(p) for p in trajectory]

    x0, y0, z0 = pts[0]
    ground0 = terrain.height_at(x0, z0)
    pre: list[tuple[float, float, float]] = []
    if y0 - ground0 > 1.0:
        steps = max(1, int(round((y0 - ground0) / 3.0)))
        for k in range(steps):
            pre.append((x0, ground0 + (y0 - ground0) * k / steps, z0))

    x1, y1, z1 = pts[-1]
    ground1 = terrain.height_at(x1, z1)
    post: list[tuple[float, float, float]] = []
    if y1 - ground1 > 1.0:
        steps = max(1, int(round((y1 - ground1) / 3.0)))
        for k in range(1, steps + 1):
            post.append((x1, y1 - (y1 - ground1) * k / steps, z1))

    return pre + pts + post


def plan_reason_cn(reason: str) -> str:
    """Human readable Chinese description of a planner failure reason."""
    return {
        "start blocked": "起点被障碍物/禁飞区完全封堵",
        "goal blocked": "终点被障碍物/禁飞区完全封堵",
        "unreachable": "搜索空间内无法到达终点",
        "max expansions": "搜索节点超过上限（2.5D A*）",
        "max replans": "滚动重规划次数超过上限",
        "start outside": "起点超出地图",
        "goal outside": "终点超出地图",
    }.get(str(reason), str(reason))


def mark_no_solution(
    result: dict,
    reason: str,
    obstacles,
    safety: float,
    *,
    failure_code: str = "NO_SOLUTION",
    failure_reason: str | None = None,
) -> dict:
    """Fill a RETURN (RTH) outcome when no safe plan exists."""
    detail = failure_reason or reason
    if "保护动作" not in detail:
        detail = detail + "；保护动作：返航（RTH）"
    result["outcome"] = "RETURN"
    result["action"] = "RTH"
    result["outcome_label"] = OUTCOME_LABELS["RETURN"]
    result["action_label"] = ACTION_LABELS["RTH"]
    result["outcome_reason"] = detail
    result["failure_code"] = failure_code
    result["failure_reason"] = detail
    result.setdefault("plan", {
        "success": False, "points": 0, "expanded": 0, "open_peak": 0,
        "cost": 0.0, "elapsed_ms": 0.0, "reason": reason,
    })
    md = compute_metrics([], obstacles or [], safety=safety).to_dict()
    for k in (
        "path_length", "flight_time", "energy", "min_clearance", "hull_clearance",
        "collision_count", "smoothness", "max_speed", "max_accel", "max_lat_accel",
        "max_climb", "max_descent", "max_jerk", "min_turn_radius", "wind_max", "battery_pct",
    ):
        md[k] = None
    md["dynamic_ok"] = False
    md["battery_ok"] = False
    result["metrics"] = md
    result["decision"] = {
        "points": 0,
        "segments": [[0, 0, "RETURN", "no safe plan"]],
        "unresolved": False,
        "action": "RTH",
        "reason": detail,
    }
    result["trajectory"] = []
    result["timeline"] = []
    result["birds"] = []
    result["dynamic"] = None
    return result


def plan_with_perception(
    terrain: Terrain,
    obstacles: list[Obstacle],
    start: tuple[float, float],
    goal: tuple[float, float],
    *,
    safety: float,
    sensor_range: float,
    max_replans: int = 24,
):
    """Receding-horizon 3-D planning with a limited sensor.

    The UAV only knows obstacles within ``sensor_range`` of its current
    position (no-fly zones are published in advance).  When an unknown
    obstacle enters the sensor range along the current plan, it is added to
    the map and the path is re-planned from that point.

    Returns ``(path, stats)``; ``path`` is None when no safe plan exists.
    """
    cfg = Plan3DConfig(safety=safety)
    known: set[int] = set()
    for j, o in enumerate(obstacles):
        if o.kind == "NFZ":
            known.add(j)
        elif math.hypot(o.x - start[0], o.z - start[1]) <= sensor_range:
            known.add(j)

    full: list[tuple[float, float, float]] = []
    cur = start
    replans = 0
    expanded = 0
    elapsed = 0.0
    step_len = max(10.0, float(sensor_range) * 0.6)
    search_pool: list[tuple[float, float, float]] = []
    trace_pool: list[tuple[float, float, float, float, float, float]] = []
    open_peak_max = 0

    def _pack(reason: str) -> dict:
        stride_s = max(1, len(search_pool) // 600)
        return {
            "replans": replans,
            "reason": reason,
            "expanded": expanded,
            "open_peak": open_peak_max,
            "elapsed_ms": elapsed,
            "search_sample": search_pool[::stride_s][:600],
            "search_trace": trace_pool[::stride_s][:600],
        }

    for _ in range(max_replans + 1):
        subset = [obstacles[j] for j in sorted(known)]
        plan = astar3d(terrain, subset, cur, goal, cfg=cfg)
        expanded += plan.expanded
        elapsed += plan.elapsed_ms
        search_pool.extend(plan.search_sample)
        trace_pool.extend(plan.trace)
        open_peak_max = max(open_peak_max, plan.open_peak)
        if not plan.success:
            return None, _pack(plan.reason)

        path = plan.path
        # advance ~0.6 * sensor range along the current plan, then re-plan
        acc = 0.0
        idx = len(path) - 1
        for i in range(1, len(path)):
            acc += math.dist(path[i], path[i - 1])
            if acc >= step_len:
                idx = i
                break
        seg = path[: idx + 1]
        full.extend(seg if not full else seg[1:])
        p = path[idx]

        # reveal everything inside the sensor disc at the new position
        for j, o in enumerate(obstacles):
            if j not in known and math.hypot(o.x - p[0], o.z - p[2]) <= sensor_range:
                known.add(j)

        if idx >= len(path) - 1:
            return full, _pack("ok")
        cur = (p[0], p[2])
        replans += 1

    return None, _pack("max replans")


def run_mission(
    *,
    seed: int = 20261210,
    n_trees: int = 260,
    n_buildings: int = 8,
    n_birds: int | None = None,
    flight_agl: float = 12.0,
    safety: float = 5.0,
    obstacle_radius: float = 3.5,
    speed: float = 8.0,
    tree_seed: int | None = None,
    record_forces: bool = False,
    smooth: bool = True,
    start: tuple[float, float] | None = None,
    goal: tuple[float, float] | None = None,
    planner: str = "3d",
    vehicle: VehicleConfig | None = None,
    wind_speed: float = 3.0,
    wind_dir: float = 315.0,
    use_wind: bool = True,
    use_dynamics: bool = True,
    use_takeoff: bool = True,
    use_nfz: bool = True,
    nfz_zones: list[tuple[float, float, float]] | None = None,
    bird_uncertainty: float = 0.5,
    perception_range: float = 0.0,
    battery_soc: float | None = None,
    bird_seed: int | None = None,
    scenario: str | None = None,
    local_lookahead: int | None = None,
) -> dict:
    """Run one end-to-end mission.

    ``scenario`` selects one of the structured demo levels from
    :mod:`app.engine.scenarios` (``pass`` / ``forest`` / ``village`` /
    ``birds`` / ``stress``).  In scenario mode the terrain, trees, buildings,
    NFZ, start and goal come from the scenario layout (``seed``, ``n_trees``,
    ``n_buildings``, ``tree_seed``, ``start`` / ``goal`` requests are ignored
    so every planner comparison sees the exact same scene).  Only the
    following request knobs remain live: ``planner``, ``n_birds`` (e.g. 0 for
    the "no dynamic" ablation; ``use_dynamics=False`` also disables birds),
    ``use_wind`` / ``wind_speed`` / ``wind_dir``, ``use_takeoff``, ``use_nfz``
    / ``nfz_zones``, plus the usual physics knobs.  ``bird_seed`` lets a
    scenario use a tuned seed for bird generation without touching the
    terrain seed.

    ``local_lookahead`` optionally overrides the APF lookahead of the 2.5D
    planner (``LocalConfig.lookahead``, default 4).  It is only used for
    ``planner="2.5d"`` and leaves the historical default unchanged; the
    scenario comparison can use a smaller lookahead because the default 4
    makes the APF cut corners and lock onto a waypoint it never advances.

    With ``scenario=None`` the original behaviour is kept: trees/buildings are
    generated from the seed and ``n_trees`` / ``n_buildings`` / ``n_birds=4``
    / ``battery_soc=1.0`` defaults apply.
    """
    layout = None
    if scenario is not None:
        from .scenarios import build_scenario

        layout = build_scenario(scenario)

    if layout is not None:
        terrain = layout.terrain
        trees = list(layout.trees)
        buildings = list(layout.buildings)
        seed = layout.seed
        # layout owns the endpoints (guaranteed 4 m coarse-grid cells clear of
        # the structured obstacles / NFZ); never let a stale form override them
        start, goal = layout.start, layout.goal
        n_birds_eff = int(layout.birds if n_birds is None else n_birds)
        if not use_dynamics:
            # "no dynamic" ablation: the dynamic layer (birds + hovers) is off
            n_birds_eff = 0
        battery_eff = float(layout.battery_soc if battery_soc is None else battery_soc)
    else:
        terrain = Terrain(TerrainConfig(seed=seed))
        trees = generate_trees(terrain, count=n_trees, seed=seed if tree_seed is None else tree_seed)
        buildings = generate_buildings(terrain, trees, count=n_buildings, seed=seed)
        n_birds_eff = 4 if n_birds is None else int(n_birds)
        battery_eff = 1.0 if battery_soc is None else float(battery_soc)

    # no-fly zones (geofence): tall cylinders the planner must stay outside of
    if layout is not None:
        if not use_nfz:
            nfz_zones = []
        elif nfz_zones is None:
            nfz_zones = list(layout.nfz_zones)
        else:
            nfz_zones = [
                (float(x), float(z), float(r)) for (x, z, r) in nfz_zones if float(r) > 0.5
            ]
    elif nfz_zones is None:
        nfz_zones = [(0.0, 40.0, 30.0), (60.0, -70.0, 26.0)] if use_nfz else []
    else:
        nfz_zones = [
            (float(x), float(z), float(r)) for (x, z, r) in nfz_zones if float(r) > 0.5
        ]
    nfz = [
        Obstacle(kind="NFZ", x=x, z=z, ground=0.0, radius=r, height=1000.0)
        for (x, z, r) in nfz_zones
    ]
    obstacles = trees + buildings + nfz
    surf = crown_field(terrain, obstacles)

    vcfg = vehicle or VehicleConfig()
    vcfg = replace(vcfg, cruise_speed=speed, start_soc=battery_eff)
    wcfg = WindConfig(speed=wind_speed, direction_deg=wind_dir)
    safety_eff = safety + vcfg.radius
    sensor_min = max((o.radius for o in obstacles if o.kind != "NFZ"), default=0.0) + safety_eff + 4.5

    if start is None or goal is None:
        start, goal = pick_endpoints(terrain, surf, safety_eff, obstacles=obstacles)
    else:
        start = (float(start[0]), float(start[1]))
        goal = (float(goal[0]), float(goal[1]))

    result: dict = {
        "seed": seed,
        "planner": planner,
        "terrain": terrain.summary(),
        "tree_count": len(trees),
        "building_count": len(buildings),
        "bird_count": int(n_birds_eff),
        "buildings": [
            [round(o.x, 1), round(o.z, 1), round(o.ground, 1), round(o.radius, 1), round(o.height, 1)]
            for o in buildings
        ],
        "nfz": [[float(x), float(z), float(r)] for x, z, r in nfz_zones],
        "start": [round(v, 2) for v in start],
        "goal": [round(v, 2) for v in goal],
        "vehicle": vcfg.to_dict(),
        "wind": wcfg.to_dict(),
        "safety": {
            "requested": float(safety),
            "effective": float(safety_eff),
            "vehicle_radius": float(vcfg.radius),
            "sensor_min": round(float(sensor_min), 2),
        },
        "realism": {
            "dynamics": bool(use_dynamics),
            "wind": bool(use_wind and wind_speed > 0),
            "takeoff_landing": bool(use_takeoff),
            "battery_soc": float(battery_eff),
            "perception_range": float(perception_range),
            "bird_uncertainty": float(bird_uncertainty),
        },
    }

    if layout is not None:
        from .scenarios import assess_direct

        result["scenario"] = layout.meta()
        result["params"] = {
            "seed": int(seed),
            "trees": len(trees),
            "buildings": len(buildings),
            "birds": int(n_birds_eff),
            "planner": planner,
            "safety": float(safety),
            "agl": float(flight_agl),
            # effective wind: a disabled or zero wind field means 0 m/s
            "wind_speed": 0.0 if (not use_wind or wind_speed <= 0) else float(wind_speed),
            "wind_dir": float(wind_dir),
            "battery_soc": float(battery_eff),
            "perception_range": float(perception_range),
            "nfz": [[float(x), float(z), float(r)] for x, z, r in nfz_zones],
        }
        result["direct"] = assess_direct(
            terrain, obstacles, start, goal,
            flight_agl=float(flight_agl), safety=float(safety_eff),
        )

    # ------------------------------------------------------------------ plan
    apf_arrived: bool | None = None
    apf_status = ""
    if planner == "3d":
        if perception_range > 0:
            ppath, pstats = plan_with_perception(
                terrain, obstacles, start, goal, safety=safety_eff, sensor_range=perception_range
            )
            if ppath is None:
                if pstats["reason"] == "max replans":
                    _step = max(10.0, perception_range * 0.6)
                    detail = (
                        f"感知受限规划失败：重规划 {pstats['replans']} 次仍未到达终点"
                        f"（感知半径 {perception_range:.0f} m，每次滚动约 {_step:.0f} m）；"
                        "建议调大感知半径或设为 0（全知）"
                    )
                else:
                    _need = max(
                        (o.radius for o in obstacles if o.kind != "NFZ"), default=0.0
                    ) + safety_eff + 4.5
                    _extra = ""
                    if perception_range < _need:
                        _extra = (
                            f"；感知半径 {perception_range:.0f} m 小于所需探测距离 {_need:.0f} m"
                            "（最大障碍半径 + 安全阈值 + 规划余量），未知障碍发现过晚"
                        )
                    _why = plan_reason_cn(pstats["reason"])
                    if pstats["reason"] == "start blocked":
                        _why = "重规划出发点已被未知障碍封堵（发现过晚）"
                    detail = (
                        "感知受限规划失败：" + _why + _extra
                        + "；建议调大感知半径或设为 0（全知）"
                    )
                result["search"] = search_payload_3d(
                    pstats.get("search_sample", []),
                    pstats.get("search_trace", []),
                    pstats.get("expanded"),
                    pstats.get("open_peak"),
                )
                return mark_no_solution(
                    result, detail, obstacles, safety_eff,
                    failure_code="PERCEPTION", failure_reason=detail,
                )
            traj = [tuple(p) for p in ppath]
            search_sample = pstats.get("search_sample", [])
            search_trace = pstats.get("search_trace", [])
            plan_path = ppath
            result["plan"] = {
                "success": True,
                "points": len(ppath),
                "expanded": pstats["expanded"],
                "open_peak": None,
                "cost": None,
                "elapsed_ms": round(float(pstats["elapsed_ms"]), 1),
                "reason": "ok",
                "replans": pstats["replans"],
            }
            result["local"] = {"status": "arrived", "replans": pstats["replans"], "min_clearance": None}
        else:
            plan3d = astar3d(terrain, obstacles, start, goal, cfg=Plan3DConfig(safety=safety_eff))
            result["plan"] = plan3d.summary()
            if not plan3d.success:
                result["search"] = search_payload_3d(
                    plan3d.search_sample, plan3d.trace, plan3d.expanded, plan3d.open_peak
                )
                return mark_no_solution(
                    result,
                    "no solution: " + str(plan3d.reason),
                    obstacles,
                    safety_eff,
                    failure_code="NO_SOLUTION",
                    failure_reason="无路径（3D A*）：" + plan_reason_cn(plan3d.reason),
                )
            traj = [tuple(p) for p in plan3d.path]
            search_sample = plan3d.search_sample
            search_trace = plan3d.trace
            plan_path = plan3d.path
            result["local"] = {"status": "arrived", "replans": 0, "min_clearance": None}

        if smooth and len(traj) > 2:
            traj = chaikin(traj, iterations=1)
        result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in plan_path]
        result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, y, z in plan_path]
        result["search"] = (
            search_payload_3d(
                search_sample,
                search_trace,
                result["plan"].get("expanded"),
                result["plan"].get("open_peak"),
            )
            if search_sample
            else {}
        )
    elif planner == "apf":
        # ---- pure APF: straight start->goal guide tracked by the local APF.
        # No global search is used; this is the "pure APF" baseline from
        # benchmark.py, evaluated on the *same* scene (same trees / buildings /
        # NFZ / start / goal) so it can be compared with 3D A* and 2.5D A*+APF.
        apf_cfg = LocalConfig(safety=safety_eff)
        t_apf = time.perf_counter()
        local = apf_track(
            terrain,
            obstacles,
            [(start[0], start[1]), (goal[0], goal[1])],
            flight_agl=flight_agl,
            cfg=apf_cfg,
            obstacle_radius=obstacle_radius,
            record_forces=record_forces,
        )
        apf_ms = (time.perf_counter() - t_apf) * 1000.0
        apf_arrived = local.status == "arrived"
        apf_status = local.status
        start_y = float(terrain.height_at(start[0], start[1]) + flight_agl)
        raw = [(float(start[0]), start_y, float(start[1]))] + [
            (float(p[0]), float(p[1]), float(p[2])) for p in local.trajectory
        ]
        traj = raw
        result["local"] = {
            **local.summary(),
            "arrived": bool(apf_arrived),
            "elapsed_ms": round(float(apf_ms), 1),
        }
        result["plan"] = {
            "success": bool(apf_arrived),
            "points": len(raw),
            "expanded": 0,
            "open_peak": 0,
            "cost": None,
            "elapsed_ms": round(float(apf_ms), 1),
            "reason": "ok" if apf_arrived else (local.status or "stuck"),
            "guide": "straight",
        }
        result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in raw]
        result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, _y, z in raw]
        result["search"] = {"mode": "apf", "order": [], "trace": []}
        if smooth and len(traj) > 2:
            traj = chaikin([tuple(p) for p in traj], iterations=1)
    else:
        plan = astar(
            terrain,
            np.full((terrain.size, terrain.size), 1e9),
            start,
            goal,
            flight_agl=flight_agl,
            safety=safety_eff,
            obstacle_radius=obstacle_radius,
            surface_field=surf,
            weights=CostWeights(),
        )
        result["plan"] = plan.summary()
        if not plan.success:
            return mark_no_solution(
                result,
                "no solution: " + str(plan.reason),
                obstacles,
                safety_eff,
                failure_code="NO_SOLUTION",
                failure_reason="无路径（2.5D A*）：" + plan_reason_cn(plan.reason),
            )

        local = apf_track(
            terrain,
            obstacles,
            plan.path_xy,
            flight_agl=flight_agl,
            cfg=LocalConfig(
                safety=safety_eff,
                lookahead=4 if local_lookahead is None else int(local_lookahead),
            ),
            obstacle_radius=obstacle_radius,
            record_forces=record_forces,
        )
        traj = local.trajectory
        if smooth and len(traj) > 2:
            traj = chaikin([tuple(p) for p in traj], iterations=1)

        result["local"] = local.summary()
        result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in plan.path]
        result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, z in plan.path_xy]

        order = plan.closed_order
        stride = max(1, len(order) // 2500)

        def _trace3(x: float, z: float):
            return (
                round(float(x), 1),
                round(float(terrain.height_at(x, z) + flight_agl), 1),
                round(float(z), 1),
            )

        trace3 = []
        for tx, tz, tpx, tpz in plan.trace:
            x3, y3, z3 = _trace3(tx, tz)
            px3, py3, pz3 = _trace3(tpx, tpz)
            trace3.append([x3, y3, z3, px3, py3, pz3])
        result["search"] = {
            "mode": "2.5d",
            "total": len(order),
            "stride": stride,
            "expanded": plan.expanded,
            "open_peak": plan.open_peak,
            "order": [
                [round(float(terrain.xs[i]), 1), round(float(terrain.xs[j]), 1)]
                for i, j in order[::stride]
            ],
            "trace": trace3,
        }

    # ---------------------------------------------- take-off / landing legs
    # A pure-APF run that never reaches the goal is reported as a partial
    # trajectory (no fabricated vertical take-off/landing legs).
    if use_takeoff and (planner != "apf" or apf_arrived):
        traj = add_takeoff_landing(traj, terrain)

    # ------------------------------------------- dynamics + wind time profile
    wind_fn = None
    if use_wind and wind_speed > 0:
        wind_fn = lambda x, y, z: wind_at(terrain, wcfg, x, y, z)  # noqa: E731

    if use_dynamics:
        timed, profile = dynamic_timing(traj, vcfg, wind=wind_fn)
    else:
        timed = time_parameterize(traj, speed)
        profile = {
            "energy_wh": 0.0,
            "max_speed": speed,
            "max_accel": 0.0,
            "max_lat_accel": 0.0,
            "max_climb": 0.0,
            "max_descent": 0.0,
            "max_jerk": 0.0,
            "min_turn_radius": None,
            "wind_max": 0.0,
            "wind_infeasible": False,
            "speeds": [],
        }

    # ------------------------------------------------------- dynamic birds
    bird_seed_eff = seed
    if layout is not None and layout.bird_seed is not None:
        bird_seed_eff = layout.bird_seed
    if bird_seed is not None:
        bird_seed_eff = bird_seed
    # A pure-APF run that never reaches the goal is already reported as
    # NO_SOLUTION; resolving birds along its looping partial track would only
    # fabricate meaningless hover windows, so the dynamic layer is skipped
    # (the configured bird count is still reported in bird_count / params).
    bird_dynamic_count = n_birds_eff
    if planner == "apf" and apf_arrived is False:
        bird_dynamic_count = 0
    birds = generate_birds(timed, count=bird_dynamic_count, seed=bird_seed_eff)
    hover_log: list[dict] = []
    if birds:
        timed, hover_log, dynamic = resolve_birds(timed, birds, safety=safety_eff, uncertainty=bird_uncertainty)
        traj = [(p[0], p[1], p[2]) for p in timed]
    else:
        dynamic = assess_dynamic(timed, birds, safety=safety_eff, uncertainty=bird_uncertainty)

    hover_time = float(sum(h.get("duration", 0.0) for h in hover_log))

    # ---------------------------------------------------- decision & metrics
    decision = decide(
        assess_path(
            traj,
            obstacles,
            obstacle_radius,
            times=[float(p[3]) for p in timed],
        ),
        DecisionConfig(safety=safety_eff),
    )
    metrics = compute_metrics(
        traj,
        obstacles,
        safety=safety_eff,
        obstacle_radius=obstacle_radius,
        speed=speed,
        arrived=(True if apf_arrived is None else bool(apf_arrived)),
        replans=0,
    )
    metrics.flight_time = float(timed[-1][3]) if timed else 0.0
    metrics.hull_clearance = metrics.min_clearance - vcfg.radius

    # vehicle / battery / wind metrics
    energy_wh = float(profile.get("energy_wh", 0.0)) + vcfg.hover_power_w * hover_time / 3600.0
    metrics.energy = energy_wh
    metrics.max_speed = float(profile.get("max_speed", 0.0) or 0.0)
    metrics.max_accel = float(profile.get("max_accel", 0.0) or 0.0)
    metrics.max_lat_accel = float(profile.get("max_lat_accel", 0.0) or 0.0)
    metrics.max_climb = float(profile.get("max_climb", 0.0) or 0.0)
    metrics.max_descent = float(profile.get("max_descent", 0.0) or 0.0)
    metrics.max_jerk = float(profile.get("max_jerk", 0.0) or 0.0)
    mtr = profile.get("min_turn_radius")
    metrics.min_turn_radius = float(mtr) if mtr is not None else 0.0
    metrics.wind_max = float(profile.get("wind_max", 0.0) or 0.0)
    metrics.wind_infeasible = bool(profile.get("wind_infeasible", False))

    remaining_wh = vcfg.start_wh - energy_wh
    metrics.battery_pct = 100.0 * remaining_wh / max(vcfg.usable_wh, 1e-6)
    metrics.battery_ok = bool(remaining_wh >= vcfg.reserve_wh - 1e-6)

    tol = 1.05
    dyn_ok = True
    if use_dynamics:
        dyn_ok = (
            metrics.max_speed <= vcfg.max_speed * tol + 1e-6
            and metrics.max_accel <= max(vcfg.max_accel, vcfg.max_decel) * 1.15 + 1e-6
            and metrics.max_lat_accel <= vcfg.max_lat_accel * tol + 1e-6
            and metrics.max_climb <= vcfg.max_climb_rate * 1.3 + 1e-6
            and metrics.max_descent <= vcfg.max_descent_rate * 1.3 + 1e-6
        )
    metrics.dynamic_ok = bool(dyn_ok)
    metrics.feasible = bool(metrics.success and metrics.dynamic_ok and metrics.battery_ok and not metrics.wind_infeasible)

    # ---- fail-safe outcome + specific failure reason ----------------------
    failure_code = ""
    if apf_arrived is False:
        # pure APF cannot escape a local minimum: report the partial track
        outcome, action = "RETURN", "RTH"
        failure_code = "NO_SOLUTION"
        if traj:
            end_x, end_z = float(traj[-1][0]), float(traj[-1][2])
        else:
            end_x, end_z = float(start[0]), float(start[1])
        left = math.hypot(goal[0] - end_x, goal[1] - end_z)
        direct_len = max(math.hypot(goal[0] - start[0], goal[1] - start[1]), 1e-6)
        done = max(0.0, min(100.0, 100.0 * (1.0 - left / direct_len)))
        why = (
            f"纯 APF 未到达终点：沿直飞引导的局部势场陷入局部极小/超时"
            f"（status={apf_status or 'unknown'}，已飞 {metrics.path_length:.1f} m / "
            f"{metrics.flight_time:.1f} s，距终点约 {left:.0f} m，完成约 {done:.0f}%）；"
            "纯 APF 没有全局搜索，无法绕出局部极小；保护动作：返航（RTH）"
        )
    elif metrics.wind_infeasible:
        outcome, action = "RETURN", "RTH"
        failure_code = "WIND"
        nseg = int(profile.get("wind_infeasible_segments", 0))
        why = (
            f"风场超出机体能力：{nseg} 个航段在逆风/上升气流下地速不足"
            f"（最大风速 {metrics.wind_max:.1f} m/s，最大空速 {metrics.max_speed:.1f} m/s）；"
            "保护动作：中止任务并返航（RTH）"
        )
    elif not metrics.battery_ok:
        outcome, action = "RETURN", "RTH"
        failure_code = "BATTERY"
        why = (
            f"电量不足：到达后预计剩余 {metrics.battery_pct:.1f}%（{remaining_wh:.1f} Wh），"
            f"低于返航余量 {vcfg.reserve_wh:.1f} Wh（可用电量 {vcfg.usable_wh:.1f} Wh 的 "
            f"{vcfg.battery_reserve_frac * 100:.0f}%）；保护动作：中止任务并返航（RTH）"
        )
    elif bool(dynamic.get("unresolved", False)):
        outcome, action = "HOVER", "HOLD"
        failure_code = "DYNAMIC"
        nconf = len(dynamic.get("events", []))
        why = (
            f"飞鸟冲突未消解：仍有 {nconf} 个冲突事件（最小距离 "
            f"{dynamic.get('min_distance')} m，阈值 {safety_eff:.1f} m）；"
            "保护动作：悬停等待（HOLD）"
        )
    elif not metrics.success:
        outcome, action = "ABORT", "ABORT"
        failure_code = "CLEARANCE"
        why = (
            f"安全净空不足：全程最小间距 {metrics.min_clearance:.2f} m，"
            f"低于阈值 {safety_eff:.2f} m（安全距离 {safety:.1f} + 机体半径 {vcfg.radius:.1f}）；"
            "保护动作：中止任务（ABORT）"
        )
    elif not metrics.dynamic_ok:
        outcome, action = "ABORT", "ABORT"
        failure_code = "DYNAMICS"
        parts = []
        if metrics.max_speed > vcfg.max_speed * tol + 1e-6:
            parts.append(f"最大空速 {metrics.max_speed:.1f} > {vcfg.max_speed:.1f} m/s")
        if metrics.max_accel > max(vcfg.max_accel, vcfg.max_decel) * 1.15 + 1e-6:
            parts.append(
                f"加速度 {metrics.max_accel:.1f} > {max(vcfg.max_accel, vcfg.max_decel):.1f} m/s²"
            )
        if metrics.max_lat_accel > vcfg.max_lat_accel * tol + 1e-6:
            parts.append(f"侧向加速度 {metrics.max_lat_accel:.1f} > {vcfg.max_lat_accel:.1f} m/s²")
        if metrics.max_climb > vcfg.max_climb_rate * 1.3 + 1e-6:
            parts.append(f"爬升率 {metrics.max_climb:.1f} > {vcfg.max_climb_rate:.1f} m/s")
        if metrics.max_descent > vcfg.max_descent_rate * 1.3 + 1e-6:
            parts.append(f"下降率 {metrics.max_descent:.1f} > {vcfg.max_descent_rate:.1f} m/s")
        why = (
            "动力学超限：" + ("，".join(parts) if parts else "约束未满足")
            + "；保护动作：中止任务（ABORT）"
        )
    else:
        outcome, action = "COMPLETE", "GO"
        why = "任务完成"

    result["outcome"] = outcome
    result["action"] = action
    result["outcome_reason"] = why
    result["failure_code"] = failure_code
    result["failure_reason"] = "" if outcome == "COMPLETE" else why
    result["outcome_label"] = OUTCOME_LABELS.get(outcome, outcome)
    result["action_label"] = ACTION_LABELS.get(action, action)

    dec = decision.summary()
    dec["action"] = action
    dec["reason"] = why
    result["decision"] = dec
    result["metrics"] = metrics.to_dict()
    result["trajectory"] = [
        [round(x, 2), round(y, 2), round(z, 2)] for x, y, z in traj
    ]
    result["timeline"] = [
        [round(x, 2), round(y, 2), round(z, 2), round(t, 2)] for x, y, z, t in timed
    ]
    result["trajectory_points"] = len(traj)
    result["birds"] = [b.to_dict() for b in birds]
    result["dynamic"] = {
        **dynamic,
        "hover_log": hover_log,
        "resolved": not bool(dynamic.get("unresolved", False)),
    }
    result["profile"] = {k: v for k, v in profile.items() if k != "speeds"}
    result["profile"]["hover_time"] = round(hover_time, 2)
    result["profile"]["hover_energy_wh"] = round(vcfg.hover_power_w * hover_time / 3600.0, 4)
    return result