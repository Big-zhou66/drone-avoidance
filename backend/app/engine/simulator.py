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


def mark_no_solution(result: dict, reason: str, obstacles, safety: float) -> dict:
    """Fill a RETURN (RTH) outcome when no safe plan exists."""
    result["outcome"] = "RETURN"
    result["action"] = "RTH"
    result["outcome_reason"] = reason
    result.setdefault("plan", {
        "success": False, "points": 0, "expanded": 0, "open_peak": 0,
        "cost": 0.0, "elapsed_ms": 0.0, "reason": reason,
    })
    result["metrics"] = compute_metrics([], obstacles or [], safety=safety).to_dict()
    result["decision"] = {
        "points": 0,
        "segments": [[0, 0, "RETURN"]],
        "unresolved": False,
        "action": "RTH",
        "reason": reason,
    }
    result["trajectory"] = []
    result["timeline"] = []
    result["birds"] = []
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

    for _ in range(max_replans + 1):
        subset = [obstacles[j] for j in sorted(known)]
        plan = astar3d(terrain, subset, cur, goal, cfg=cfg)
        expanded += plan.expanded
        elapsed += plan.elapsed_ms
        if not plan.success:
            return None, {
                "replans": replans, "reason": plan.reason,
                "expanded": expanded, "elapsed_ms": elapsed,
            }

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
            return full, {
                "replans": replans, "reason": "ok",
                "expanded": expanded, "elapsed_ms": elapsed,
            }
        cur = (p[0], p[2])
        replans += 1

    return None, {
        "replans": replans, "reason": "max replans",
        "expanded": expanded, "elapsed_ms": elapsed,
    }


def run_mission(
    *,
    seed: int = 20261210,
    n_trees: int = 260,
    n_buildings: int = 8,
    n_birds: int = 4,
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
    bird_uncertainty: float = 0.5,
    perception_range: float = 0.0,
    battery_soc: float = 1.0,
) -> dict:
    terrain = Terrain(TerrainConfig(seed=seed))
    trees = generate_trees(terrain, count=n_trees, seed=seed if tree_seed is None else tree_seed)
    buildings = generate_buildings(terrain, trees, count=n_buildings, seed=seed)

    # no-fly zones (geofence): tall cylinders the planner must stay outside of
    nfz_zones = [(0.0, 40.0, 30.0), (60.0, -70.0, 26.0)] if use_nfz else []
    nfz = [
        Obstacle(kind="NFZ", x=x, z=z, ground=0.0, radius=r, height=1000.0)
        for (x, z, r) in nfz_zones
    ]
    obstacles = trees + buildings + nfz
    surf = crown_field(terrain, obstacles)

    vcfg = vehicle or VehicleConfig()
    vcfg = replace(vcfg, cruise_speed=speed, start_soc=battery_soc)
    wcfg = WindConfig(speed=wind_speed, direction_deg=wind_dir)
    safety_eff = safety + vcfg.radius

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
        },
        "realism": {
            "dynamics": bool(use_dynamics),
            "wind": bool(use_wind and wind_speed > 0),
            "takeoff_landing": bool(use_takeoff),
            "battery_soc": float(battery_soc),
            "perception_range": float(perception_range),
        },
    }

    # ------------------------------------------------------------------ plan
    if planner == "3d":
        if perception_range > 0:
            ppath, pstats = plan_with_perception(
                terrain, obstacles, start, goal, safety=safety_eff, sensor_range=perception_range
            )
            if ppath is None:
                return mark_no_solution(result, "perception-limited: " + str(pstats["reason"]), obstacles, safety_eff)
            traj = [tuple(p) for p in ppath]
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
                return mark_no_solution(result, "no solution: " + str(plan3d.reason), obstacles, safety_eff)
            traj = [tuple(p) for p in plan3d.path]
            plan_path = plan3d.path
            result["local"] = {"status": "arrived", "replans": 0, "min_clearance": None}

        if smooth and len(traj) > 2:
            traj = chaikin(traj, iterations=1)
        result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in plan_path]
        result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, y, z in plan_path]
        result["search"] = {}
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
            return mark_no_solution(result, "no solution: " + str(plan.reason), obstacles, safety_eff)

        local = apf_track(
            terrain,
            obstacles,
            plan.path_xy,
            flight_agl=flight_agl,
            cfg=LocalConfig(safety=safety_eff),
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
        result["search"] = {
            "total": len(order),
            "stride": stride,
            "order": [
                [round(float(terrain.xs[i]), 1), round(float(terrain.xs[j]), 1)]
                for i, j in order[::stride]
            ],
        }

    # ---------------------------------------------- take-off / landing legs
    if use_takeoff:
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
    birds = generate_birds(timed, count=n_birds, seed=seed)
    hover_log: list[dict] = []
    if birds:
        timed, hover_log, dynamic = resolve_birds(timed, birds, safety=safety_eff, uncertainty=bird_uncertainty)
        traj = [(p[0], p[1], p[2]) for p in timed]
    else:
        dynamic = assess_dynamic(timed, birds, safety=safety_eff, uncertainty=bird_uncertainty)

    hover_time = float(sum(h.get("duration", 0.0) for h in hover_log))

    # ---------------------------------------------------- decision & metrics
    decision = decide(
        assess_path(traj, obstacles, obstacle_radius),
        DecisionConfig(safety=safety_eff),
    )
    metrics = compute_metrics(
        traj,
        obstacles,
        safety=safety_eff,
        obstacle_radius=obstacle_radius,
        speed=speed,
        arrived=True,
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
    metrics.battery_pct = 100.0 * remaining_wh / max(vcfg.battery_capacity_wh, 1e-6)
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

    # ---- fail-safe outcome ------------------------------------------------
    if not metrics.battery_ok:
        outcome, action, why = "RETURN", "RTH", "battery reserve below limit"
    elif metrics.wind_infeasible:
        outcome, action, why = "RETURN", "RTH", "wind exceeds vehicle capability"
    elif bool(dynamic.get("unresolved", False)):
        outcome, action, why = "HOVER", "HOLD", "dynamic conflict unresolved"
    elif metrics.success:
        outcome, action, why = "COMPLETE", "GO", "mission complete"
    else:
        outcome, action, why = "ABORT", "ABORT", "safety constraint violated"

    result["outcome"] = outcome
    result["action"] = action
    result["outcome_reason"] = why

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