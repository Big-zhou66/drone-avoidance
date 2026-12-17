# -*- coding: utf-8 -*-
"""End-to-end mission orchestration (terrain -> A* -> APF -> decision -> metrics)."""

from __future__ import annotations

import numpy as np

from .decision import DecisionConfig, assess_path, decide
from .global_plan import CostWeights, astar
from .local_plan import LocalConfig, apf_track
from .metrics import compute_metrics
from .obstacles import distance_field, generate_trees, surface_distance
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
    n_trees: int = 85,
    flight_agl: float = 12.0,
    safety: float = 5.0,
    obstacle_radius: float = 3.5,
    speed: float = 6.0,
    tree_seed: int | None = None,
    record_forces: bool = False,
    smooth: bool = True,
    start: tuple[float, float] | None = None,
    goal: tuple[float, float] | None = None,
) -> dict:
    terrain = Terrain(TerrainConfig(seed=seed))
    trees = generate_trees(terrain, count=n_trees, seed=seed if tree_seed is None else tree_seed)
    dist = distance_field(terrain, trees)
    surf = surface_distance(dist, obstacle_radius)

    if start is None or goal is None:
        start, goal = pick_endpoints(terrain, surf, safety)
    else:
        start = (float(start[0]), float(start[1]))
        goal = (float(goal[0]), float(goal[1]))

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

    result: dict = {
        "seed": seed,
        "terrain": terrain.summary(),
        "tree_count": len(trees),
        "start": [round(v, 2) for v in start],
        "goal": [round(v, 2) for v in goal],
        "plan": plan.summary(),
    }
    if not plan.success:
        return result

    local = apf_track(
        terrain,
        trees,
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

    decision = decide(
        assess_path(traj, trees, obstacle_radius),
        DecisionConfig(safety=safety),
    )
    metrics = compute_metrics(
        traj,
        trees,
        safety=safety,
        obstacle_radius=obstacle_radius,
        speed=speed,
        arrived=(local.status == "arrived"),
        replans=local.replans,
    )

    result.update(
        {
            "local": local.summary(),
            "decision": decision.summary(),
            "metrics": metrics.to_dict(),
        }
    )
    result["plan_xy"] = [[round(x, 2), round(z, 2)] for x, z in plan.path_xy]
    result["plan_path"] = [[round(x, 2), round(y, 2), round(z, 2)] for x, y, z in plan.path]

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
    result["trajectory"] = [
        [round(x, 2), round(y, 2), round(z, 2)] for x, y, z in traj
    ]
    result["timeline"] = [
        [round(x, 2), round(y, 2), round(z, 2), round(t, 2)] for x, y, z, t in timed
    ]
    result["trajectory_points"] = len(traj)
    return result