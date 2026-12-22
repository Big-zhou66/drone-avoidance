# -*- coding: utf-8 -*-
"""Global planning: 2.5D A* over a height grid.

M1 implements the horizontal (x-z) search at a fixed altitude above ground.
The cost function already carries five weighted terms so that a later 3D
version can reuse the same interface.
"""

from __future__ import annotations

import heapq
import math
import time
from dataclasses import dataclass, field

import numpy as np

from .obstacles import surface_distance
from .terrain import Terrain

NEIGHBORS_8 = [
    (-1, 0), (1, 0), (0, -1), (0, 1),
    (-1, -1), (-1, 1), (1, -1), (1, 1),
]


@dataclass(frozen=True)
class CostWeights:
    length: float = 1.0
    climb: float = 0.5
    slope: float = 0.15
    threat: float = 0.20
    energy: float = 0.05

    threat_range: float = 16.0


@dataclass
class PlanResult:
    path: list[tuple[float, float, float]]          # world (x, y, z)
    path_xy: list[tuple[float, float]]
    expanded: int = 0
    open_peak: int = 0
    cost: float = 0.0
    elapsed_ms: float = 0.0
    closed: list[tuple[int, int]] = field(default_factory=list)
    closed_order: list[tuple[int, int]] = field(default_factory=list)
    # sampled tree in world x/z: [x, z, parent_x, parent_z]
    trace: list[tuple[float, float, float, float]] = field(default_factory=list)
    open_at_end: list[tuple[int, int]] = field(default_factory=list)
    success: bool = False
    reason: str = ""

    def summary(self) -> dict:
        return {
            "success": self.success,
            "points": len(self.path),
            "expanded": self.expanded,
            "open_peak": self.open_peak,
            "cost": round(self.cost, 2),
            "elapsed_ms": round(self.elapsed_ms, 1),
            "reason": self.reason,
        }


def astar(
    terrain: Terrain,
    dist_field: np.ndarray,
    start: tuple[float, float],
    goal: tuple[float, float],
    *,
    flight_agl: float = 12.0,
    safety: float = 5.0,
    obstacle_radius: float = 3.5,
    surface_field: np.ndarray | None = None,
    weights: CostWeights | None = None,
    max_expansions: int = 400000,
) -> PlanResult:
    """A* with an 8-connected grid.

    ``dist_field`` is the distance to the nearest obstacle axis.  A cell is
    blocked when its surface distance is below ``safety``.
    """
    w = weights or CostWeights()
    n = terrain.size
    res = terrain.resolution
    surf = surface_field if surface_field is not None else surface_distance(dist_field, obstacle_radius)
    blocked = surf < safety

    def to_cell(x: float, z: float) -> tuple[int, int]:
        i = int(round((x + terrain.extent) / (2 * terrain.extent) * (n - 1)))
        j = int(round((z + terrain.extent) / (2 * terrain.extent) * (n - 1)))
        return int(np.clip(i, 0, n - 1)), int(np.clip(j, 0, n - 1))

    si, sj = to_cell(*start)
    gi, gj = to_cell(*goal)

    if blocked[si, sj]:
        return PlanResult([], [], success=False, reason="start blocked")
    if blocked[gi, gj]:
        return PlanResult([], [], success=False, reason="goal blocked")

    t0 = time.perf_counter()

    def heuristic(i: int, j: int) -> float:
        return math.hypot(i - gi, j - gj) * res

    open_q: list[tuple[float, int, int]] = [(heuristic(si, sj), si, sj)]
    g_cost: dict[tuple[int, int], float] = {(si, sj): 0.0}
    parent: dict[tuple[int, int], tuple[int, int]] = {}
    closed: set[tuple[int, int]] = set()
    closed_order: list[tuple[int, int]] = []
    trace_all: list[tuple[float, float, float, float]] = []
    open_peak = 1
    expanded = 0

    result = PlanResult([], [], success=False, reason="no path")
    found = False

    while open_q:
        f, i, j = heapq.heappop(open_q)
        if (i, j) in closed:
            continue
        closed.add((i, j))
        closed_order.append((i, j))
        expanded += 1
        # search-tree sample for the planning-process replay (world x/z)
        par_ij = parent.get((i, j))
        xi = float(terrain.xs[i])
        zi = float(terrain.xs[j])
        if par_ij is not None:
            pxi = float(terrain.xs[par_ij[0]])
            pzi = float(terrain.xs[par_ij[1]])
        else:
            pxi, pzi = xi, zi
        trace_all.append((xi, zi, pxi, pzi))

        if (i, j) == (gi, gj):
            found = True
            break
        if expanded > max_expansions:
            result.reason = "max expansions"
            break

        hi = float(terrain.heights[i, j])
        for di, dj in NEIGHBORS_8:
            ni, nj = i + di, j + dj
            if not (0 <= ni < n and 0 <= nj < n):
                continue
            if blocked[ni, nj] or (ni, nj) in closed:
                continue

            step = res * (1.41421356 if di and dj else 1.0)
            climb = abs(float(terrain.heights[ni, nj]) - hi)
            slope_term = float(terrain.slope[ni, nj]) * step
            threat = max(0.0, w.threat_range - float(surf[ni, nj]))

            ng = (
                g_cost[(i, j)]
                + w.length * step
                + w.climb * climb
                + w.slope * slope_term
                + w.threat * threat
                + w.energy * step
            )
            if ng < g_cost.get((ni, nj), 1e18):
                g_cost[(ni, nj)] = ng
                parent[(ni, nj)] = (i, j)
                heapq.heappush(open_q, (ng + heuristic(ni, nj), ni, nj))

        open_peak = max(open_peak, len(open_q))

    result.expanded = expanded
    result.open_peak = open_peak
    result.closed = list(closed)
    result.closed_order = closed_order
    result.open_at_end = [(i, j) for _, i, j in open_q[:200]]
    result.elapsed_ms = (time.perf_counter() - t0) * 1000.0
    stride_t = max(1, len(trace_all) // 800)
    result.trace = trace_all[::stride_t][:800]

    if not found:
        if result.reason == "no path":
            result.reason = "unreachable"
        return result

    # reconstruct
    cells = [(gi, gj)]
    cur = (gi, gj)
    while cur != (si, sj):
        cur = parent[cur]
        cells.append(cur)
    cells.reverse()

    result.cost = g_cost[(gi, gj)]
    result.path_xy = [(float(terrain.xs[i]), float(terrain.xs[j])) for i, j in cells]
    result.path = [
        (x, float(terrain.heights[i, j]) + flight_agl, z)
        for (i, j), (x, z) in zip(cells, result.path_xy)
    ]
    result.success = True
    result.reason = "ok"
    return result