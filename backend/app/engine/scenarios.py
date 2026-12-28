# -*- coding: utf-8 -*-
"""Structured demo levels ("scenarios") for the planning console.

Five deterministic, hand-structured low-altitude environments are provided:

* ``pass``    - ridge pass crossing: forest belts flank a saddle, a mid-slope
                no-fly zone blocks the straight line, start/goal sit on
                opposite sides of the north-west / south-east ridge wall.
* ``forest``  - dense-forest corridor: two forest belts sandwich a 30 m wide
                passable corridor with two clearings ("林窗"), isolated trees
                inside the corridor and a small ranger hamlet.
* ``village`` - valley village + NFZ: 10 buildings in a valley cluster and a
                no-fly zone that sits exactly on the straight start-goal line.
* ``birds``   - bird corridor: medium forest + hamlets, 4 birds crossing the
                route; the dynamic layer resolves the conflicts with 2-4 real
                hover windows.
* ``stress``  - stress / low-battery RTH: dense forest + two hamlets + birds +
                NFZ with ``battery_soc = 0.2``; planning succeeds but the
                mission is aborted with ``RETURN`` / ``BATTERY``.

``build_scenario`` returns a :class:`ScenarioLayout` with everything the
simulator needs (terrain, trees, buildings, NFZ, start/goal) plus the
presentation metadata (name, focus, tips, landmarks, camera).

Everything is deterministic: the same scenario id always produces exactly the
same terrain / trees / buildings / start / goal.  ``scenario=None`` in the
simulator keeps using the original ``generate_trees`` / ``generate_buildings``
layout and is not affected by this module.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import math

import numpy as np

from .obstacles import Obstacle
from .terrain import Terrain, TerrainConfig

SCENARIO_IDS = ("pass", "forest", "village", "birds", "stress")
BASE_SEED = 20261210

# 4 m planning grid used by plan3d: terrain.xs[::2]
_GRID_STEP = 2

# endpoint clearance: obstacle centre must be at least radius + this far away
_TREE_END_CLEAR = 13.5
_BUILDING_END_CLEAR = 13.5
_CORRIDOR_TREE_CLEAR = 13.0
_CORRIDOR_BUILDING_CLEAR = 11.0


@dataclass(frozen=True)
class ScenarioLayout:
    """Immutable, deterministic description of one structured level."""

    id: str
    name: str
    focus: str
    tips: tuple[str, ...]
    landmarks: tuple[dict, ...]
    camera: dict | None
    color: str
    terrain: Terrain
    trees: tuple[Obstacle, ...]
    buildings: tuple[Obstacle, ...]
    nfz_zones: tuple[tuple[float, float, float], ...]
    start: tuple[float, float]
    goal: tuple[float, float]
    birds: int
    bird_seed: int | None = None
    battery_soc: float = 1.0
    safety: float = 5.0
    agl: float = 12.0
    wind_speed: float = 3.0
    wind_dir: float = 315.0
    perception_range: float = 0.0
    bird_uncertainty: float = 0.5

    @property
    def seed(self) -> int:
        return int(self.terrain.cfg.seed)

    def all_obstacles(self) -> list[Obstacle]:
        nfz = [
            Obstacle("NFZ", x=x, z=z, ground=0.0, radius=r, height=1000.0)
            for (x, z, r) in self.nfz_zones
        ]
        return list(self.trees) + list(self.buildings) + nfz

    def meta(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "focus": self.focus,
            "tips": list(self.tips),
            "landmarks": [dict(lm) for lm in self.landmarks],
            "camera": self.camera,
            "color": self.color,
        }


# --------------------------------------------------------------------------
# geometry helpers
# --------------------------------------------------------------------------
def _grid_xy(terrain: Terrain, x: float, z: float) -> tuple[float, float]:
    """Snap a target coordinate to the exact 4 m coarse planning grid."""
    gx = terrain.xs[::_GRID_STEP]
    i = int(np.argmin(np.abs(gx - x)))
    j = int(np.argmin(np.abs(gx - z)))
    return float(gx[i]), float(gx[j])


def _slope_at(terrain: Terrain, x: float, z: float) -> float:
    i, j = terrain.index_of(x, z)
    return float(terrain.slope[i, j])


def _poly_dist(x: float, z: float, pts: list[tuple[float, float]]) -> float:
    best = 1e18
    for (ax, az), (bx, bz) in zip(pts[:-1], pts[1:]):
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz
        if l2 < 1e-12:
            d = math.hypot(x - ax, z - az)
        else:
            t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2))
            d = math.hypot(x - (ax + t * dx), z - (az + t * dz))
        best = min(best, d)
    return best


def _camera(
    terrain: Terrain,
    pos_xz: tuple[float, float],
    target_xz: tuple[float, float],
    pos_up: float,
    target_up: float,
) -> dict:
    px, pz = pos_xz
    tx, tz = target_xz
    return {
        "pos": [
            round(px, 1),
            round(terrain.height_at(px, pz) + pos_up, 1),
            round(pz, 1),
        ],
        "target": [
            round(tx, 1),
            round(terrain.height_at(tx, tz) + target_up, 1),
            round(tz, 1),
        ],
    }


def _tree_ok(
    terrain: Terrain,
    x: float,
    z: float,
    r: float,
    *,
    trees: list[Obstacle],
    buildings: list[Obstacle],
    nfz: tuple[tuple[float, float, float], ...],
    endpoints: tuple[tuple[float, float], ...],
    corridor: list[tuple[float, float]] | None = None,
    corridor_clear: float = _CORRIDOR_TREE_CLEAR,
    extra=None,
    ground_max: float = 255.0,
    slope_max: float = 2.85,
    min_spacing: float = 3.0,
    end_clear: float = _TREE_END_CLEAR,
    boundary: float = 0.5,
) -> bool:
    ext = terrain.extent
    if abs(x) > ext - r - boundary or abs(z) > ext - r - boundary:
        return False
    g = terrain.height_at(x, z)
    if g < 6.0 or g > ground_max:
        return False
    if _slope_at(terrain, x, z) > slope_max:
        return False
    for nx, nz, nr in nfz:
        if math.hypot(x - nx, z - nz) < nr + r + 2.5:
            return False
    for ex, ez in endpoints:
        if math.hypot(x - ex, z - ez) < r + end_clear:
            return False
    for b in buildings:
        if math.hypot(x - b.x, z - b.z) < r + b.radius + 3.5:
            return False
    for t in trees:
        if math.hypot(x - t.x, z - t.z) < min_spacing:
            return False
    if corridor is not None and _poly_dist(x, z, corridor) < r + corridor_clear:
        return False
    if extra is not None and extra(x, z, r):
        return False
    return True


def _add_belt(
    trees: list[Obstacle],
    terrain: Terrain,
    rng: np.random.Generator,
    *,
    rows: list[tuple[float, tuple[float, float], tuple[float, float]]],
    x0: float,
    x1: float,
    spacing: float,
    skip=None,
    **check,
) -> None:
    """Place trees in horizontal rows (dense forest belts / corridor walls)."""
    for k, (z_row, r_rng, h_rng) in enumerate(rows):
        x = x0 + (spacing * 0.45 if k % 2 else 0.0)
        while x <= x1:
            jx = float(x + rng.uniform(-1.6, 1.6))
            jz = float(z_row + rng.uniform(-1.0, 1.0))
            r = float(rng.uniform(*r_rng))
            h = float(rng.uniform(*h_rng))
            if (skip is None or not skip(jx, jz)) and _tree_ok(
                terrain, jx, jz, r, trees=trees, **check
            ):
                trees.append(
                    Obstacle("TREE", jx, jz, terrain.height_at(jx, jz), r, h)
                )
            x += spacing


def _add_ridge_belt(
    trees: list[Obstacle],
    terrain: Terrain,
    rng: np.random.Generator,
    *,
    t0: float,
    t1: float,
    step: float,
    offsets: tuple[float, ...],
    skip=None,
    **check,
) -> None:
    """Place a forest belt along the ridge line ``x + z = 0`` (NW-SE wall)."""
    inv = 1.0 / math.sqrt(2.0)
    for k, off in enumerate(offsets):
        t = t0 + (step * 0.5 if k % 2 else 0.0)
        while t <= t1:
            jt = float(t + rng.uniform(-1.8, 1.8))
            ju = float(off + rng.uniform(-1.6, 1.6))
            x = jt + ju * inv
            z = -jt + ju * inv
            r = float(rng.uniform(5.0, 7.0))
            h = float(rng.uniform(30.0, 46.0))
            if (skip is None or not skip(x, z)) and _tree_ok(
                terrain, x, z, r, trees=trees, **check
            ):
                trees.append(
                    Obstacle("TREE", x, z, terrain.height_at(x, z), r, h)
                )
            t += step


def _add_isolated(
    trees: list[Obstacle],
    terrain: Terrain,
    *,
    items: list[tuple[float, float, float, float]],
    **check,
) -> None:
    """Add hand-placed isolated trees (exact position, fixed radius/height)."""
    for x, z, r, h in items:
        if _tree_ok(terrain, x, z, r, trees=trees, **check):
            trees.append(Obstacle("TREE", x, z, terrain.height_at(x, z), r, h))


def _add_patch(
    trees: list[Obstacle],
    terrain: Terrain,
    rng: np.random.Generator,
    *,
    cx: float,
    cz: float,
    radius: float,
    count: int,
    r_rng: tuple[float, float] = (5.0, 7.0),
    h_rng: tuple[float, float] = (28.0, 46.0),
    **check,
) -> int:
    placed = 0
    attempts = 0
    while placed < count and attempts < count * 80:
        attempts += 1
        rr = radius * math.sqrt(float(rng.uniform()))
        a = float(rng.uniform(0.0, 2.0 * math.pi))
        x = cx + rr * math.cos(a)
        z = cz + rr * math.sin(a)
        r = float(rng.uniform(*r_rng))
        h = float(rng.uniform(*h_rng))
        if _tree_ok(terrain, x, z, r, trees=trees, **check):
            trees.append(Obstacle("TREE", x, z, terrain.height_at(x, z), r, h))
            placed += 1
    return placed


def _add_buildings(
    terrain: Terrain,
    rng: np.random.Generator,
    *,
    clusters: list[dict],
    nfz: tuple[tuple[float, float, float], ...],
    endpoints: tuple[tuple[float, float], ...],
    corridor: list[tuple[float, float]] | None = None,
    corridor_clear: float = _CORRIDOR_BUILDING_CLEAR,
    ground_max: float = 130.0,
    slope_max: float = 2.0,
    end_clear: float = _BUILDING_END_CLEAR,
) -> list[Obstacle]:
    """Place buildings around given cluster centres, avoiding blockers.

    Random rejection sampling first; a deterministic grid fallback fills any
    remaining slots so the village / hamlet counts are stable and reproducible.
    """
    buildings: list[Obstacle] = []
    ext = terrain.extent

    def _valid(x: float, z: float, r: float, zone, reject) -> bool:
        if abs(x) > ext - r - 1.0 or abs(z) > ext - r - 1.0:
            return False
        if zone is not None and not (zone[0] <= x <= zone[1] and zone[2] <= z <= zone[3]):
            return False
        g = terrain.height_at(x, z)
        if g < 6.0 or g > ground_max:
            return False
        if _slope_at(terrain, x, z) > slope_max:
            return False
        if any(math.hypot(x - nx, z - nz) < nr + r + 3.0 for nx, nz, nr in nfz):
            return False
        if any(math.hypot(x - ex, z - ez) < r + end_clear for ex, ez in endpoints):
            return False
        if corridor is not None and _poly_dist(x, z, corridor) < r + corridor_clear:
            return False
        if reject is not None and reject(x, z, r):
            return False
        if any(
            math.hypot(x - b.x, z - b.z) < r + b.radius + 1.8 for b in buildings
        ):
            return False
        return True

    for spec in clusters:
        cx, cz = spec["center"]
        count = int(spec["count"])
        sx, sz = spec.get("spread", (18.0, 12.0))
        r_rng = spec.get("radius", (8.0, 12.0))
        h_rng = spec.get("height", (22.0, 36.0))
        zone = spec.get("zone")  # optional (xmin, xmax, zmin, zmax)
        reject = spec.get("reject")  # optional predicate: True -> reject spot
        start_len = len(buildings)
        placed = 0
        attempts = 0
        while placed < count and attempts < count * 500:
            attempts += 1
            rr = math.sqrt(float(rng.uniform()))
            a = float(rng.uniform(0.0, 2.0 * math.pi))
            x = cx + rr * math.cos(a) * sx
            z = cz + rr * math.sin(a) * sz
            r = float(rng.uniform(*r_rng))
            h = float(rng.uniform(*h_rng))
            if not _valid(x, z, r, zone, reject):
                continue
            buildings.append(Obstacle("BUILDING", x, z, terrain.height_at(x, z), r, h))
            placed += 1

        def _fallback_fill(already: int) -> int:
            """Deterministic grid fill; farthest-from-centre first so the
            hamlet spreads out instead of clumping in the middle."""
            bx0 = zone[0] if zone is not None else cx - 1.7 * sx
            bx1 = zone[1] if zone is not None else cx + 1.7 * sx
            bz0 = zone[2] if zone is not None else cz - 1.7 * sz
            bz1 = zone[3] if zone is not None else cz + 1.7 * sz
            r_mid = 0.5 * (r_rng[0] + r_rng[1])
            step = max(3.5, 0.7 * r_mid)
            cand: list[tuple[float, float, float]] = []
            x_scan = [float(v) for v in np.arange(bx0, bx1 + 1e-6, step)]
            if not x_scan or x_scan[-1] < bx1 - 1e-6:
                x_scan.append(bx1)
            z_scan = [float(v) for v in np.arange(bz0, bz1 + 1e-6, step)]
            if not z_scan or z_scan[-1] < bz1 - 1e-6:
                z_scan.append(bz1)
            for x in x_scan:
                for z in z_scan:
                    r = float(rng.uniform(*r_rng))
                    if _valid(x, z, r, zone, reject):
                        cand.append((x, z, r))
            cand.sort(key=lambda c: -((c[0] - cx) ** 2 + (c[1] - cz) ** 2))
            for x, z, r in cand:
                if already >= count:
                    break
                if any(
                    math.hypot(x - b.x, z - b.z) < r + b.radius + 1.8
                    for b in buildings
                ):
                    continue
                h = float(rng.uniform(*h_rng))
                buildings.append(Obstacle("BUILDING", x, z, terrain.height_at(x, z), r, h))
                already += 1
            return already

        if placed < count:
            placed = _fallback_fill(placed)
        if placed < count:
            # the random seeds left no room for the remaining slots: retry this
            # cluster from scratch with the deterministic spreading fill
            del buildings[start_len:]
            placed = _fallback_fill(0)
    return buildings


# --------------------------------------------------------------------------
# direct-flight assessment (straight 3D line at AGL from start to goal)
# --------------------------------------------------------------------------
def assess_direct(
    terrain: Terrain,
    obstacles: list[Obstacle],
    start: tuple[float, float],
    goal: tuple[float, float],
    *,
    flight_agl: float = 12.0,
    safety: float = 5.5,
    samples: int = 240,
) -> dict:
    """Evaluate the naive straight line from start to goal.

    The reference line goes from ``terrain(start) + agl`` to
    ``terrain(goal) + agl`` (linear in x/y/z), matching the front-end
    "direct flight" overlay.  Clearance uses the same 3D cylinder formula as
    :func:`app.engine.metrics.compute_metrics`; terrain and NFZ conflicts are
    reported separately.
    """
    x0, z0 = float(start[0]), float(start[1])
    x1, z1 = float(goal[0]), float(goal[1])
    y0 = terrain.height_at(x0, z0) + float(flight_agl)
    y1 = terrain.height_at(x1, z1) + float(flight_agl)

    ox = np.array([o.x for o in obstacles], dtype=np.float64)
    oz = np.array([o.z for o in obstacles], dtype=np.float64)
    og = np.array([o.ground for o in obstacles], dtype=np.float64)
    otop = og + np.array([o.height for o in obstacles], dtype=np.float64)
    orad = np.array([o.radius for o in obstacles], dtype=np.float64)
    kinds = [o.kind for o in obstacles]
    is_nfz = np.array([k == "NFZ" for k in kinds], dtype=bool)

    min_clear = float("inf")
    min_clear_obs: dict | None = None
    min_agl = float("inf")
    min_agl_pt: dict | None = None
    first_hit: dict | None = None
    reasons: set[str] = set()

    for k in range(samples + 1):
        t = k / samples
        x = x0 + (x1 - x0) * t
        y = y0 + (y1 - y0) * t
        z = z0 + (z1 - z0) * t

        agl = y - terrain.height_at(x, z)
        if agl < min_agl:
            min_agl = agl
            min_agl_pt = {"x": round(x, 1), "y": round(y, 1), "z": round(z, 1), "agl": round(agl, 1)}

        hit_here: list[str] = []
        if len(ox):
            dh = np.sqrt((x - ox) ** 2 + (z - oz) ** 2)
            dh_surf = np.maximum(0.0, dh - orad)
            dy = np.maximum(0.0, np.maximum(og - y, y - otop))
            d3 = np.sqrt(dh_surf ** 2 + dy ** 2)
            idx = int(np.argmin(d3))
            c = float(d3[idx])
            if c < min_clear:
                min_clear = c
                min_clear_obs = {
                    "kind": kinds[idx],
                    "index": idx,
                    "x": round(float(ox[idx]), 1),
                    "z": round(float(oz[idx]), 1),
                    "radius": round(float(orad[idx]), 1),
                    "top": round(float(otop[idx]), 1),
                }
            if c < safety:
                kind = kinds[idx]
                hit_here.append(kind)
                if kind != "NFZ":
                    reasons.add(kind)
            # NFZ: horizontal penetration into the cylinder
            nfz_pen = dh[is_nfz] - orad[is_nfz]
            if nfz_pen.size and float(nfz_pen.min()) < 0.0:
                nfz_i = int(np.argmin(nfz_pen))
                hit_here.append("NFZ")
                reasons.add("NFZ")
        if agl < 0.0:
            hit_here.append("TERRAIN")
            reasons.add("TERRAIN")

        if first_hit is None and hit_here:
            first_hit = {
                "t": round(t, 3),
                "x": round(x, 1),
                "y": round(y, 1),
                "z": round(z, 1),
                "by": sorted(set(hit_here)),
                "clearance": round(min_clear, 2) if min_clear < 1e8 else None,
                "terrain_agl": round(agl, 1),
            }

    order = ["NFZ", "TREE", "BUILDING", "TERRAIN"]
    blocked_by = [k for k in order if k in reasons]
    return {
        "length": round(math.hypot(x1 - x0, z1 - z0), 1),
        "start": [round(v, 2) for v in start],
        "goal": [round(v, 2) for v in goal],
        "flight_agl": float(flight_agl),
        "safety": round(float(safety), 2),
        "min_clearance": round(min_clear, 2) if min_clear < 1e8 else None,
        "min_clearance_obstacle": min_clear_obs,
        "min_terrain_agl": round(min_agl, 2),
        "min_terrain_agl_point": min_agl_pt,
        "crosses_nfz": "NFZ" in reasons,
        "blocked": bool(blocked_by),
        "blocked_by": blocked_by,
        "hit": first_hit,
    }


# --------------------------------------------------------------------------
# corridor builder (forest / birds / stress)
# --------------------------------------------------------------------------
def _build_corridor(
    sid: str,
    *,
    meta: dict,
    north_rows: list[tuple[float, tuple[float, float], tuple[float, float]]],
    south_rows: list[tuple[float, tuple[float, float], tuple[float, float]]],
    south_skip,
    hamlets: list[dict],
    isolated: list[tuple[float, float, float, float]],
    patches: list[dict],
    birds: int,
    bird_seed: int | None,
    battery_soc: float,
    nfz: tuple[tuple[float, float, float], ...] = (),
    corridor_clear: float = 13.0,
) -> ScenarioLayout:
    terrain = Terrain(TerrainConfig(seed=BASE_SEED))
    start = _grid_xy(terrain, -144.0, 164.0)
    goal = _grid_xy(terrain, 144.0, 164.0)
    endpoints = (start, goal)
    corridor = [start, goal]
    rng = np.random.default_rng(BASE_SEED + 41)

    # 1) buildings first (hamlets sit in explicit clearings of the south belt)
    groups: list[list[Obstacle]] = []
    for spec in hamlets:
        groups.append(
            _add_buildings(
                terrain,
                rng,
                clusters=[spec],
                nfz=nfz,
                endpoints=endpoints,
                corridor=corridor,
                corridor_clear=_CORRIDOR_BUILDING_CLEAR,
                ground_max=120.0,
                slope_max=2.2,
                end_clear=11.0,
            )
        )
    buildings = [b for g in groups for b in g]

    trees: list[Obstacle] = []
    check = dict(
        buildings=buildings,
        nfz=nfz,
        endpoints=endpoints,
        corridor=corridor,
        corridor_clear=corridor_clear,
    )

    # 2) corridor walls: north belt (dense, 4-5 rows) and south belt (2-3 rows)
    _add_belt(
        trees, terrain, rng,
        rows=north_rows, x0=-168.0, x1=168.0, spacing=7.0,
        skip=lambda x, z: -120.0 <= x <= -40.0,
        ground_max=255.0, slope_max=2.85,
        **check,
    )
    _add_belt(
        trees, terrain, rng,
        rows=south_rows, x0=-168.0, x1=168.0, spacing=7.0,
        skip=south_skip,
        ground_max=255.0, slope_max=2.85,
        **check,
    )

    # 3) isolated trees inside the corridor (bypassed through the clearings)
    _add_isolated(
        trees, terrain, items=isolated,
        buildings=buildings, nfz=nfz, endpoints=endpoints,
        extra=None, ground_max=255.0, slope_max=2.85, end_clear=11.0,
    )

    # 4) optional extra forest patches (behind the belts / outside the corridor)
    for spec in patches:
        _add_patch(
            trees, terrain, rng,
            cx=spec["center"][0], cz=spec["center"][1],
            radius=spec["radius"], count=spec["count"],
            ground_max=255.0, slope_max=2.85,
            **check,
        )

    # village landmarks follow the actual placed hamlet centroid
    landmarks = []
    for lm in meta["landmarks"]:
        item = dict(lm)
        if item["kind"] == "village" and groups:
            if "东" in item["label"] and len(groups) > 1:
                grp = groups[-1]
            else:
                grp = groups[0]
            if grp:
                item["x"] = round(sum(b.x for b in grp) / len(grp), 1)
                item["z"] = round(sum(b.z for b in grp) / len(grp), 1)
        landmarks.append(item)

    camera = meta.pop("camera")
    return ScenarioLayout(
        id=sid,
        name=meta["name"],
        focus=meta["focus"],
        tips=tuple(meta["tips"]),
        landmarks=tuple(landmarks),
        camera=camera,
        color=meta["color"],
        terrain=terrain,
        trees=tuple(trees),
        buildings=tuple(buildings),
        nfz_zones=tuple(nfz),
        start=start,
        goal=goal,
        birds=birds,
        bird_seed=bird_seed,
        battery_soc=battery_soc,
    )


def _south_skip(south_clear_x: tuple[float, float] = (8.0, 74.0)):
    """Skip south-belt trees in the 林窗 clearing, the two hamlets and edges."""

    def _skip(x: float, z: float) -> bool:
        if south_clear_x[0] <= x <= south_clear_x[1]:
            return True
        if x <= -147.0 or x >= 147.0:  # west / east hamlet clearings
            return True
        return False

    return _skip


# --------------------------------------------------------------------------
# scenario: pass (垭口穿越)
# --------------------------------------------------------------------------
def _build_pass() -> ScenarioLayout:
    terrain = Terrain(TerrainConfig(seed=BASE_SEED))
    start = _grid_xy(terrain, 0.0, -160.0)
    goal = _grid_xy(terrain, 140.0, 20.0)
    endpoints = (start, goal)
    nfz = ((70.0, -70.0, 22.0),)
    gate = _grid_xy(terrain, 95.0, -95.0)  # (93.47, -95.48) saddle

    landmarks = (
        {"x": round(gate[0], 1), "z": round(gate[1], 1), "label": "垭口", "kind": "pass"},
        {"x": 30.0, "z": -30.0, "label": "林带·西坡", "kind": "forest"},
        {"x": 147.0, "z": -147.0, "label": "林带·东坡", "kind": "forest"},
        {"x": 70.0, "z": -70.0, "label": "山腰禁飞区", "kind": "nfz"},
    )

    # route corridor kept free of trees: start -> pass -> goal
    route = [
        start,
        (40.0, -140.0),
        (72.0, -116.0),
        gate,
        (114.0, -88.0),
        (134.0, -62.0),
        (142.0, -34.0),
        goal,
    ]

    rng = np.random.default_rng(BASE_SEED + 7)
    buildings = _add_buildings(
        terrain,
        rng,
        clusters=[
            {
                "center": (150.0, -100.0),
                "count": 3,
                "spread": (14.0, 9.0),
                "radius": (7.5, 9.0),
                "height": (22.0, 32.0),
                "zone": (134.0, 170.0, -120.0, -82.0),
            }
        ],
        nfz=nfz,
        endpoints=endpoints,
        corridor=route,
        corridor_clear=12.0,
        ground_max=150.0,
        slope_max=2.1,
        end_clear=13.0,
    )

    trees: list[Obstacle] = []
    common = dict(buildings=buildings, nfz=nfz, endpoints=endpoints)

    def _route_skip(x: float, z: float) -> bool:
        if math.hypot(x - gate[0], z - gate[1]) < 28.0:
            return True
        return False

    # ridge flanking belts: NW of the pass, SE of the pass
    _add_ridge_belt(
        trees, terrain, rng,
        t0=20.0, t1=48.0, step=6.0, offsets=(-16.0, -8.0, 0.0, 8.0, 16.0),
        skip=_route_skip, corridor=route, corridor_clear=12.0,
        ground_max=255.0, slope_max=3.0, min_spacing=3.0, **common,
    )
    _add_ridge_belt(
        trees, terrain, rng,
        t0=100.0, t1=172.0, step=6.0, offsets=(-16.0, -8.0, 0.0, 8.0, 16.0),
        skip=_route_skip, corridor=route, corridor_clear=12.0,
        ground_max=255.0, slope_max=3.0, min_spacing=3.0, **common,
    )
    # ridge crest belt above the pass (makes "climb over the wall" expensive)
    _add_ridge_belt(
        trees, terrain, rng,
        t0=-10.0, t1=18.0, step=6.0, offsets=(-7.0, 7.0),
        skip=_route_skip, corridor=route, corridor_clear=12.0,
        ground_max=255.0, slope_max=3.0, min_spacing=3.0, **common,
    )
    # lowland forest patches on both approach sides
    for cx, cz, rad, cnt in (
        (18.0, -136.0, 20.0, 15),
        (68.0, -150.0, 18.0, 13),
        (120.0, -132.0, 18.0, 13),
        (42.0, -106.0, 14.0, 9),
        (160.0, -140.0, 14.0, 8),
        (150.0, -162.0, 14.0, 8),
        (10.0, -112.0, 16.0, 12),
        (90.0, -160.0, 14.0, 10),
    ):
        _add_patch(
            trees, terrain, rng,
            cx=cx, cz=cz, radius=rad, count=cnt,
            ground_max=255.0, slope_max=2.85,
            corridor=route, corridor_clear=12.0,
            **common,
        )

    camera = _camera(terrain, (-24.0, -190.0), (82.0, -82.0), 118.0, 26.0)
    return ScenarioLayout(
        id="pass",
        name="垭口穿越",
        focus="不直翻山脊，改走垭口：地形爬升 + 两侧林带 + 山腰 NFZ 的联合约束",
        tips=(
            "看它为什么不直翻山脊：直飞在 (70,-70) 穿过山腰禁飞区，并撞上 180 m 以上的山脊（直飞最小净空 0 m、最小离地 -41.5 m）",
            "看 3D 高度层：路径从 (93,-95) 的垭口穿过（垭口地面仅 77 m，两侧山脊 180–250 m），最高飞到 184 m、累计爬升约 95 m",
            "看绕行代价：路径 307 m 比直飞 229 m 多 78 m（1.34×），换来全程最小净空 10.27 m（阈值 5.5 m）",
        ),
        landmarks=landmarks,
        camera=camera,
        color="#3b82f6",
        terrain=terrain,
        trees=tuple(trees),
        buildings=tuple(buildings),
        nfz_zones=nfz,
        start=start,
        goal=goal,
        birds=1,
        bird_seed=BASE_SEED,
        battery_soc=1.0,
    )


# --------------------------------------------------------------------------
# scenario: forest (密林走廊)
# --------------------------------------------------------------------------
def _build_forest() -> ScenarioLayout:
    meta = dict(
        name="密林走廊",
        focus="两道密林带夹出走廊：林窗缺口 + 孤立树绕行，展示净空与绕行",
        tips=(
            "看它为什么不直穿：直飞在 (-89,166) 就撞上走廊里的孤立树（净空 4.45 m 低于 5.5 m 阈值），还压到地形（最小离地 -29.7 m），直飞最小净空 0 m",
            "看两处林窗：北侧林带在 x∈[-120,-40] 留缺口（路径从 (-80,166) 北侧绕过孤立树），南侧林带在 x∈[8,74] 留缺口（路径从 (42,162) 南侧绕过），两次都回到走廊中线 z≈166",
            "看绕行代价：路径 367 m 比直飞 289 m 多 78 m（1.27×），最小净空 10.49 m；走廊两侧林带距航线 ≥19 m",
        ),
        landmarks=[
            {"x": 0.0, "z": 133.0, "label": "北侧林带", "kind": "forest"},
            {"x": -80.0, "z": 136.0, "label": "林窗·北", "kind": "clearing"},
            {"x": 42.0, "z": 162.0, "label": "孤立树·绕行", "kind": "tree"},
            {"x": -168.4, "z": 184.8, "label": "林场小屋", "kind": "village"},
        ],
        camera=None,
        color="#16a34a",
    )
    layout = _build_corridor(
        "forest",
        meta=meta,
        north_rows=[
            (124.0, (5.0, 7.0), (28.0, 44.0)),
            (130.0, (5.0, 7.0), (28.0, 46.0)),
            (136.0, (5.0, 7.0), (30.0, 46.0)),
            (142.0, (5.0, 7.0), (30.0, 46.0)),
        ],
        south_rows=[
            (186.0, (5.0, 7.0), (28.0, 44.0)),
            (190.0, (5.0, 7.0), (28.0, 42.0)),
        ],
        south_skip=_south_skip(),
        hamlets=[
            {
                "center": (-160.0, 183.0),
                "count": 3,
                "spread": (20.0, 6.0),
                "radius": (7.5, 9.0),
                "height": (22.0, 32.0),
                "zone": (-188.0, -140.0, 176.0, 190.0),
            }
        ],
        isolated=[
            (-80.0, 166.0, 5.0, 42.0),
            (42.0, 162.0, 5.0, 44.0),
        ],
        patches=[
            {"center": (-162.0, 104.0), "radius": 16.0, "count": 12},
            {"center": (164.0, 106.0), "radius": 14.0, "count": 10},
        ],
        birds=2,
        bird_seed=BASE_SEED,
        battery_soc=1.0,
    )
    object.__setattr__(
        layout,
        "camera",
        _camera(layout.terrain, (-190.0, 190.0), (20.0, 166.0), 120.0, 18.0),
    )
    return layout


# --------------------------------------------------------------------------
# scenario: village (村落禁飞区)
# --------------------------------------------------------------------------
def _build_village() -> ScenarioLayout:
    terrain = Terrain(TerrainConfig(seed=BASE_SEED))
    start = _grid_xy(terrain, -132.0, 160.0)
    goal = _grid_xy(terrain, 148.0, 160.0)
    endpoints = (start, goal)
    nfz = ((16.0, 164.0, 29.0),)
    rng = np.random.default_rng(BASE_SEED + 13)

    # detour corridor north of the NFZ and past the village
    route = [
        start,
        (-110.0, 148.0),
        (-80.0, 134.0),
        (-50.0, 129.0),
        (-15.0, 127.0),
        (20.0, 128.0),
        (50.0, 135.0),
        (72.0, 146.0),
        (94.0, 150.0),
        (122.0, 154.0),
        (140.0, 158.0),
        goal,
    ]

    # 10 buildings in a valley village on the south-east slope
    buildings = _add_buildings(
        terrain,
        rng,
        clusters=[
            {
                "center": (98.0, 168.0),
                "count": 11,
                "spread": (42.0, 22.0),
                "radius": (7.0, 8.5),
                "height": (22.0, 36.0),
                "zone": (50.0, 142.0, 142.0, 190.0),
            }
        ],
        nfz=nfz,
        endpoints=endpoints,
        corridor=None,
        ground_max=140.0,
        slope_max=2.2,
        end_clear=10.0,
    )

    trees: list[Obstacle] = []
    common = dict(buildings=buildings, nfz=nfz, endpoints=endpoints)

    patches = [
        (-148.0, 136.0, 22.0, 14),
        (-105.0, 112.0, 22.0, 14),
        (-58.0, 105.0, 22.0, 14),
        (-15.0, 102.0, 22.0, 13),
        (50.0, 104.0, 24.0, 15),
        (115.0, 112.0, 22.0, 14),
        (172.0, 140.0, 18.0, 12),
        (60.0, 188.0, 14.0, 9),
        (128.0, 188.0, 14.0, 9),
        (-40.0, 188.0, 14.0, 9),
    ]
    for cx, cz, rad, cnt in patches:
        _add_patch(
            trees, terrain, rng,
            cx=cx, cz=cz, radius=rad, count=cnt,
            ground_max=255.0, slope_max=2.85,
            corridor=route, corridor_clear=13.0,
            **common,
        )

    camera = _camera(terrain, (176.0, 196.0), (98.0, 168.0), 122.0, 22.0)
    if buildings:
        vcx = sum(b.x for b in buildings) / len(buildings)
        vcz = sum(b.z for b in buildings) / len(buildings)
    else:
        vcx, vcz = 102.0, 171.0
    return ScenarioLayout(
        id="village",
        name="村落禁飞区",
        focus="谷地村落建筑群 + 卡在直线航路上的禁飞区：路径北绕 NFZ，再沿村缘绕过建筑",
        tips=(
            "看禁飞区为什么卡死直飞：直飞在 (16,164) 穿过半径 29 m 的 NFZ 圆心，并低于地形（最小离地 -42 m），直飞最小净空 0 m",
            "看村落建筑群：11 栋建筑分布在 x≈50–142、z≈147–190 的谷地南坡；路径从北侧绕过 NFZ 后沿村北缘上空（z≈146）通过，建筑/NFZ 净空均 ≥5.5 m",
            "看代价权衡：路径 486 m 比直飞 281 m 多 205 m（1.73×），换来全程最小净空 10.45 m；若去掉 NFZ 航程可降到约 387 m（消融对照）",
        ),
        landmarks=(
            {"x": round(vcx, 1), "z": round(vcz, 1), "label": "谷地村落", "kind": "village"},
            {"x": 16.0, "z": 164.0, "label": "禁飞区", "kind": "nfz"},
            {"x": -58.0, "z": 105.0, "label": "北坡林带", "kind": "forest"},
            {"x": 128.0, "z": 188.0, "label": "南坡林带", "kind": "forest"},
        ),
        camera=camera,
        color="#d97706",
        terrain=terrain,
        trees=tuple(trees),
        buildings=tuple(buildings),
        nfz_zones=nfz,
        start=start,
        goal=goal,
        birds=2,
        bird_seed=BASE_SEED,
        battery_soc=1.0,
    )


# --------------------------------------------------------------------------
# scenario: birds (飞鸟走廊)
# --------------------------------------------------------------------------
def _build_birds() -> ScenarioLayout:
    meta = dict(
        name="飞鸟走廊",
        focus="飞鸟横穿密林走廊：2–4 次真实悬停让行，展示动态避障与时间轴变化",
        tips=(
            "看它为什么停下来等：4 只鸟横穿航线中段，hover_log 记录了 3 次真实 6 s 让行，实际悬停窗口约 19.3–25.3、31.2–37.2、49.2–55.2 s",
            "看时间轴与几何：悬停只把后续时间整体后移、不改路径几何；3 次等待让 4 只鸟与航线的最小距离保持 7.75 m 以上，冲突全部消解（resolved=true）",
            "看掠近与净空：dynamic.birds 中鸟 1 / 鸟 3 最近 8.64 m / 7.75 m（均 >5.5 m 阈值）；路径最小净空 10.85 m，飞行时间 83.2 s 中含 18 s 悬停",
        ),
        landmarks=[
            {"x": 0.0, "z": 136.0, "label": "北侧林带", "kind": "forest"},
            {"x": 42.0, "z": 162.0, "label": "孤立树·绕行", "kind": "tree"},
            {"x": -174.0, "z": 180.0, "label": "西口村落", "kind": "village"},
            {"x": 0.0, "z": 166.0, "label": "鸟道走廊", "kind": "birdlane"},
        ],
        camera=None,
        color="#db2777",
    )
    layout = _build_corridor(
        "birds",
        meta=meta,
        north_rows=[
            (130.0, (5.0, 7.0), (28.0, 46.0)),
            (136.0, (5.0, 7.0), (30.0, 46.0)),
            (142.0, (5.0, 7.0), (30.0, 46.0)),
        ],
        south_rows=[
            (186.0, (5.0, 7.0), (28.0, 44.0)),
            (190.0, (5.0, 7.0), (28.0, 42.0)),
        ],
        south_skip=_south_skip(),
        hamlets=[
            {
                "center": (-160.0, 183.0),
                "count": 3,
                "spread": (20.0, 6.0),
                "radius": (7.5, 9.0),
                "height": (22.0, 32.0),
                "zone": (-188.0, -140.0, 176.0, 190.0),
            },
            {
                "center": (174.0, 186.0),
                "count": 3,
                "spread": (14.0, 4.5),
                "radius": (7.0, 8.5),
                "height": (22.0, 32.0),
                "zone": (148.0, 190.0, 180.0, 189.0),
            },
        ],
        isolated=[
            (-80.0, 166.0, 5.0, 42.0),
            (42.0, 162.0, 5.0, 44.0),
        ],
        patches=[
            {"center": (164.0, 106.0), "radius": 14.0, "count": 10},
        ],
        birds=4,
        bird_seed=None,  # tuned below / in tests
        battery_soc=1.0,
    )
    object.__setattr__(
        layout,
        "camera",
        _camera(layout.terrain, (-190.0, 190.0), (10.0, 166.0), 122.0, 18.0),
    )
    return layout


# --------------------------------------------------------------------------
# scenario: stress (低电压力返航)
# --------------------------------------------------------------------------
def _build_stress() -> ScenarioLayout:
    meta = dict(
        name="低电压力返航",
        focus="密林 + 双村落 + 飞鸟 + 禁飞区 + 低电量（battery_soc=0.2）：规划成功但电量保护中止返航",
        tips=(
            "看低电返航：battery_soc=0.2 时可用电量只剩 17.8 Wh，连 22.2 Wh 的返航余量都不够（25% × 88.8 Wh），到达后预计仅剩 11.8% → RETURN / BATTERY",
            "看规划并未失败：outcome=RETURN 只来自电量保护——3D 搜索 561 节点、轨迹 368 m、最小净空 10.89 m、3 次悬停后动态冲突已消解、风场可行，失败原因只有电量一项",
            "看压力叠加：北 6 排 + 南 3 排密林（290 棵树）+ 双村落 6 栋建筑 + 4 只飞鸟 + 林间禁飞区；3 次悬停照常完成，只是电量先触发保护",
        ),
        landmarks=[
            {"x": -100.0, "z": 136.0, "label": "密林·北", "kind": "forest"},
            {"x": 0.0, "z": 128.0, "label": "林间禁飞区", "kind": "nfz"},
            {"x": -174.0, "z": 180.0, "label": "西口村落", "kind": "village"},
            {"x": 166.0, "z": 186.0, "label": "东口村落", "kind": "village"},
        ],
        camera=None,
        color="#dc2626",
    )
    layout = _build_corridor(
        "stress",
        meta=meta,
        north_rows=[
            (112.0, (5.0, 7.0), (28.0, 42.0)),
            (118.0, (5.0, 7.0), (28.0, 44.0)),
            (124.0, (5.0, 7.0), (28.0, 46.0)),
            (130.0, (5.0, 7.0), (28.0, 46.0)),
            (136.0, (5.0, 7.0), (30.0, 46.0)),
            (142.0, (5.0, 7.0), (30.0, 46.0)),
        ],
        south_rows=[
            (186.0, (5.0, 7.0), (28.0, 44.0)),
            (190.0, (5.0, 7.0), (28.0, 44.0)),
            (194.0, (5.0, 5.5), (28.0, 40.0)),
        ],
        south_skip=_south_skip(),
        hamlets=[
            {
                "center": (-160.0, 183.0),
                "count": 3,
                "spread": (20.0, 6.0),
                "radius": (7.5, 9.0),
                "height": (22.0, 32.0),
                "zone": (-188.0, -140.0, 176.0, 190.0),
            },
            {
                "center": (174.0, 186.0),
                "count": 3,
                "spread": (14.0, 4.5),
                "radius": (7.0, 8.5),
                "height": (22.0, 32.0),
                "zone": (148.0, 190.0, 180.0, 189.0),
            },
        ],
        isolated=[
            (-80.0, 166.0, 5.0, 42.0),
            (42.0, 162.0, 5.0, 44.0),
        ],
        patches=[
            {"center": (-162.0, 104.0), "radius": 16.0, "count": 12},
            {"center": (164.0, 106.0), "radius": 14.0, "count": 10},
            {"center": (-150.0, 96.0), "radius": 18.0, "count": 14},
            {"center": (158.0, 96.0), "radius": 16.0, "count": 12},
        ],
        birds=4,
        bird_seed=None,
        battery_soc=0.2,
        nfz=((0.0, 128.0, 20.0),),
    )
    object.__setattr__(
        layout,
        "camera",
        _camera(layout.terrain, (-190.0, 190.0), (10.0, 166.0), 128.0, 18.0),
    )
    return layout


# --------------------------------------------------------------------------
# public API
# --------------------------------------------------------------------------
@lru_cache(maxsize=None)
def build_scenario(scenario_id: str) -> ScenarioLayout:
    """Build (and cache) one structured scenario layout by id."""
    sid = str(scenario_id).strip().lower()
    if sid == "pass":
        return _build_pass()
    if sid == "forest":
        return _build_forest()
    if sid == "village":
        return _build_village()
    if sid == "birds":
        return _build_birds()
    if sid == "stress":
        return _build_stress()
    raise KeyError(f"unknown scenario: {scenario_id!r}")


def list_scenarios() -> list[str]:
    return list(SCENARIO_IDS)