# -*- coding: utf-8 -*-
"""3D global planning: 26-connected A* over a voxel grid.

This is the true 3-D counterpart of ``global_plan.astar``.  The grid is
coarser than the 2-D version (2 m horizontal, 4 m vertical) because the state
space grows by the number of altitude layers.  A height above the terrain is
required (minimum AGL) and tree crowns block every voxel below their tops.
"""

from __future__ import annotations

import heapq
import math
import time
from dataclasses import dataclass, field

import numpy as np

from .obstacles import Obstacle, distance_field
from .terrain import Terrain


@dataclass(frozen=True)
class Plan3DConfig:
    xy_res: float = 4.0          # metres per horizontal cell
    y_min: float = 4.0           # lowest altitude layer (m)
    y_res: float = 6.0           # altitude step (m)
    n_y: int = 50                # number of altitude layers
    safety: float = 5.0
    min_agl: float = 8.0
    max_agl: float = 60.0        # low-altitude operation ceiling above ground
    flight_agl: float = 12.0
    obstacle_radius: float = 3.5
    w_climb: float = 0.6
    w_threat: float = 0.20
    w_slope: float = 0.10
    threat_range: float = 20.0
    weight_h: float = 1.60        # weighted A* for tractability


@dataclass
class Plan3DResult:
    path: list[tuple[float, float, float]] = field(default_factory=list)
    expanded: int = 0
    open_peak: int = 0
    cost: float = 0.0
    elapsed_ms: float = 0.0
    success: bool = False
    reason: str = ""
    search_sample: list[tuple[float, float, float]] = field(default_factory=list)
    # sampled search tree: [x, y, z, parent_x, parent_y, parent_z] per expanded cell
    trace: list[tuple[float, float, float, float, float, float]] = field(default_factory=list)

    def summary(self) -> dict:
        return {
            "success": self.success,
            "points": len(self.path),
            "expanded": self.expanded,
            "open_peak": self.open_peak,
            "cost": round(float(self.cost), 2),
            "elapsed_ms": round(self.elapsed_ms, 1),
            "reason": self.reason,
        }


NEIGHBORS_26 = [
    (dx, dy, dz)
    for dx in (-1, 0, 1)
    for dy in (-1, 0, 1)
    for dz in (-1, 0, 1)
    if not (dx == 0 and dy == 0 and dz == 0)
]


def astar3d(
    terrain: Terrain,
    obstacles: list[Obstacle],
    start: tuple[float, float],
    goal: tuple[float, float],
    *,
    cfg: Plan3DConfig | None = None,
) -> Plan3DResult:
    c = cfg or Plan3DConfig()

    # ---- coarse grid -------------------------------------------------------
    step_x = max(1, int(round(c.xy_res / terrain.resolution)))
    xs = terrain.xs[::step_x]
    nxy = len(xs)

    ys = np.array([c.y_min + k * c.y_res for k in range(c.n_y)], dtype=np.float64)

    # ---- 2-D distance + inflated tree-top field --------------------------
    dist2d_full = distance_field(terrain, obstacles)
    # one metre of extra margin keeps the discrete path strictly above the
    # required safety distance after grid rounding; use each obstacle's radius
    top = np.zeros_like(terrain.heights)
    for o in obstacles:
        infl_rad = o.radius + c.safety + 4.5
        m = ((terrain.gx - o.x) ** 2 + (terrain.gz - o.z) ** 2) < infl_rad ** 2
        top[m] = np.maximum(top[m], o.ground + o.height)

    # sample the 2-D fields on the coarse grid
    top_c = top[::step_x, ::step_x]
    dist_c = dist2d_full[::step_x, ::step_x]
    terrain_c = terrain.heights[::step_x, ::step_x]

    def terrain_at(i: int, j: int) -> float:
        return float(terrain_c[i, j])

    def to_index(x: float, z: float) -> tuple[int, int]:
        i = int(round((x + terrain.extent) / (2 * terrain.extent) * (nxy - 1)))
        j = int(round((z + terrain.extent) / (2 * terrain.extent) * (nxy - 1)))
        return int(np.clip(i, 0, nxy - 1)), int(np.clip(j, 0, nxy - 1))

    def altitude_layer(agl: float, x: float, z: float) -> int:
        y = terrain.height_at(x, z) + agl
        k = int(round((y - c.y_min) / c.y_res))
        return int(np.clip(k, 0, c.n_y - 1))

    si, sj = to_index(*start)
    gi, gj = to_index(*goal)
    sk = altitude_layer(c.flight_agl, *start)
    gk = altitude_layer(c.flight_agl, *goal)

    def is_free(i: int, k: int, j: int) -> bool:
        y = ys[k]
        if y < terrain_at(i, j) + c.min_agl:
            return False
        if y > terrain_at(i, j) + c.max_agl:
            return False
        # inside the inflated crown column (horizontal) or within ``safety``
        # above the crown top (vertical) -> keep a 3-D safety margin
        t = float(top_c[i, j])
        if t > 0.0 and y < t + c.safety + 2.5:
            return False
        return True

    def find_free_layer(i: int, j: int, prefer_agl: float) -> int | None:
        base = altitude_layer(prefer_agl, xs[i], xs[j])
        for off in range(c.n_y):
            for cand in (base - off, base + off):
                if 0 <= cand < c.n_y and is_free(i, cand, j):
                    return cand
        return None

    if not is_free(si, sk, sj):
        sk2 = find_free_layer(si, sj, c.flight_agl)
        if sk2 is None:
            return Plan3DResult(success=False, reason="start blocked")
        sk = sk2
    if not is_free(gi, gk, gj):
        gk2 = find_free_layer(gi, gj, c.flight_agl)
        if gk2 is None:
            return Plan3DResult(success=False, reason="goal blocked")
        gk = gk2

    t0 = time.perf_counter()

    gx_w, gz_w = xs[gi], xs[gj]
    gy_w = ys[gk]

    def heuristic(i: int, k: int, j: int) -> float:
        return math.sqrt(
            (xs[i] - gx_w) ** 2 + (ys[k] - gy_w) ** 2 + (xs[j] - gz_w) ** 2
        )

    open_q: list[tuple[float, int, int, int]] = [(heuristic(si, sk, sj), si, sk, sj)]
    g_cost: dict[tuple[int, int, int], float] = {(si, sk, sj): 0.0}
    parent: dict[tuple[int, int, int], tuple[int, int, int]] = {}
    closed: set[tuple[int, int, int]] = set()
    open_peak = 1
    expanded = 0
    found = False
    visited: list[tuple[float, float, float]] = []
    trace_all: list[tuple[float, float, float, float, float, float]] = []

    while open_q:
        f, i, k, j = heapq.heappop(open_q)
        if (i, k, j) in closed:
            continue
        closed.add((i, k, j))
        expanded += 1
        visited.append((float(xs[i]), float(ys[k]), float(xs[j])))
        par = parent.get((i, k, j))
        if par is not None:
            px, py, pz = float(xs[par[0]]), float(ys[par[1]]), float(xs[par[2]])
        else:
            px, py, pz = float(xs[i]), float(ys[k]), float(xs[j])
        trace_all.append((float(xs[i]), float(ys[k]), float(xs[j]), px, py, pz))

        if (i, k, j) == (gi, gk, gj):
            found = True
            break

        for di, dk, dj in NEIGHBORS_26:
            ni, nk, nj = i + di, k + dk, j + dj
            if not (0 <= ni < nxy and 0 <= nk < c.n_y and 0 <= nj < nxy):
                continue
            if (ni, nk, nj) in closed or not is_free(ni, nk, nj):
                continue

            dx = (xs[ni] - xs[i])
            dy = (ys[nk] - ys[k])
            dz = (xs[nj] - xs[j])
            step = math.sqrt(dx * dx + dy * dy + dz * dz)

            ng = (
                g_cost[(i, k, j)]
                + step
                + c.w_climb * abs(dy)
                + c.w_slope * float(terrain.slope[i, j]) * step
                + c.w_threat * max(0.0, c.threat_range - float(dist_c[ni, nj]))
            )
            if ng < g_cost.get((ni, nk, nj), 1e18):
                g_cost[(ni, nk, nj)] = ng
                parent[(ni, nk, nj)] = (i, k, j)
                h = heuristic(ni, nk, nj)
                heapq.heappush(open_q, (ng + c.weight_h * h, ni, nk, nj))

        open_peak = max(open_peak, len(open_q))

    elapsed = (time.perf_counter() - t0) * 1000.0
    stride = max(1, len(visited) // 600)
    search_sample = visited[::stride][:600]
    trace = trace_all[::stride][:600]

    if not found:
        return Plan3DResult(
            expanded=expanded, open_peak=open_peak,
            elapsed_ms=elapsed, success=False, reason="unreachable",
            search_sample=search_sample, trace=trace,
        )

    cells = [(gi, gk, gj)]
    cur = (gi, gk, gj)
    while cur != (si, sk, sj):
        cur = parent[cur]
        cells.append(cur)
    cells.reverse()

    path = [(float(xs[i]), float(ys[k]), float(xs[j])) for i, k, j in cells]

    return Plan3DResult(
        path=path,
        expanded=expanded,
        open_peak=open_peak,
        cost=g_cost[(gi, gk, gj)],
        elapsed_ms=elapsed,
        success=True,
        reason="ok",
        search_sample=search_sample,
        trace=trace,
    )