# -*- coding: utf-8 -*-
"""End-to-end mission orchestration.

Two planners are available:

* ``planner="3d"``   — true 3-D A* over a voxel grid (robust in dense scenes)
* ``planner="2.5d"`` — 2.5-D A* + APF local avoidance (baseline / comparison)

Both share the same terrain, obstacles, dynamic birds, decision layer and
metrics, so they can be compared under identical conditions.
"""

from __future__ import annotations

import numpy as np

from .decision import DecisionConfig, assess_path, decide
from .dynamic import assess_dynamic, generate_birds, resolve_birds
from .global_plan import CostWeights, astar
from .local_plan import LocalConfig, apf_track
from .metrics import compute_metrics
from .obstacles import distance_field, generate_buildings, generate_trees, surface_distance
from .plan3d import astar3d
from .terrain import Terrain, TerrainConfig
from .trajectory import chaikin, time_parameterize


def pick_endpoints(terrain: Terrain, surf: np.ndarray, safety: float) -> tuple[tuple[float, float], tuple[float, float]]:
    """Pick an opposite-corner pair of free cells (deterministic)."""
    n = terrain.size
    free = np.argwhere(surf > safety + 2.0)
    if len(free) == 0:
        raise ValueError("no free cells")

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


def run_mission(
    *,
    seed: int = 20261210,
    n_trees: int = 260,
    n_buildings: int = 8,
    n_birds: int = 4,
    flight_agl: float = 12.0,
    safety: float = 5.0,
    obstacle_radius: float = 3.5,
    speed: float = 6.0,
    tree_seed: int | None = None,
    record_forces: bool = False,
    smooth: bool = True,
    start: tuple[float, float] | None = None,
    goal: tuple[float, float] | None = None,
    planner: str = "3d",
) -> dict:
    terrain = Terrain(TerrainConfig(seed=seed))
    trees = generate_trees(terrain, count=n_trees, seed=seed if tree_seed is None else tree_seed)
    buildings = generate_buildings(terrain, trees, count=n_buildings, seed=seed)
    obstacles = trees + buildings
    dist = distance_field(terrain, obstacles)
    surf = surface_distance(dist, obstacle_radius)

    if start is None or goal is None:
        start, goal = pick_endpoints(terrain, surf, safety)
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
        "start": [round(v, 2) for v in start],
        "goal": [round(v, 2) for v in goal],
    }

    # ------------------------------------------------------------------ plan
    if planner == "3d":
        plan3d = astar3d(terrain, obstacles, start, goal)
        result["plan"] = plan3d.summary()
        if not plan3d.success:
            return result
        traj = [tuple(p) for p in plan3d.path]
        if smooth and len(traj) > 2:
            traj = chaikin(traj, iterations=1)
        timed = time_parameterize(traj, speed)
        result["local"] = {"status": "arrived", "replans": 0, "min_clearance": None}
        result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in plan3d.path]
        result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, y, z in plan3d.path]
        result["search"] = {}
    else:
        plan = astar(
            terrain,
            dist,
            start,
            goal,
            flight_agl=flight_agl,
            safety=safety,
            obstacle_radius=obstacle_radius,
            weights=CostWeights(),
        )
        result["plan"] = plan.summary()
        if not plan.success:
            return result

        local = apf_track(
            terrain,
            obstacles,
            plan.path_xy,
            flight_agl=flight_agl,
            cfg=LocalConfig(safety=safety),
            obstacle_radius=obstacle_radius,
            record_forces=record_forces,
        )
        traj = local.trajectory
        if smooth and len(traj) > 2:
            traj = chaikin([tuple(p) for p in traj], iterations=1)
        timed = time_parameterize(traj, speed)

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

    # ------------------------------------------------------- dynamic birds
    birds = generate_birds(timed, count=n_birds, seed=seed)
    hover_log: list[dict] = []
    if birds:
        timed, hover_log, dynamic = resolve_birds(timed, birds, safety=safety)
        traj = [(p[0], p[1], p[2]) for p in timed]
    else:
        dynamic = assess_dynamic(timed, birds, safety=safety)

    # ---------------------------------------------------- decision & metrics
    decision = decide(
        assess_path(traj, obstacles, obstacle_radius),
        DecisionConfig(safety=safety),
    )
    metrics = compute_metrics(
        traj,
        obstacles,
        safety=safety,
        obstacle_radius=obstacle_radius,
        speed=speed,
        arrived=True,
        replans=0,
    )
    metrics.flight_time = float(timed[-1][3]) if timed else 0.0

    result["decision"] = decision.summary()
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
    return result