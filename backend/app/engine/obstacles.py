# -*- coding: utf-8 -*-
"""Static obstacles (trees / buildings) and the distance field used by planners."""

from __future__ import annotations

from dataclasses import dataclass, asdict

import numpy as np

from .terrain import Terrain


@dataclass
class Obstacle:
    kind: str          # TREE / BUILDING / TOWER
    x: float
    z: float
    ground: float      # terrain height under the obstacle
    radius: float      # crown / body radius (m)
    height: float      # obstacle height above ground (m)

    def top(self) -> float:
        return self.ground + self.height

    def to_dict(self) -> dict:
        return asdict(self)


def generate_trees(
    terrain: Terrain,
    count: int = 200,
    seed: int = 20261210,
    min_ground: float = 6.0,
    max_ground: float = 190.0,
    max_slope: float = 1.6,
    radius_range: tuple[float, float] = (5.0, 7.0),
    height_range: tuple[float, float] = (28.0, 48.0),
) -> list[Obstacle]:
    """Deterministic tree placement filtered by terrain height and slope.

    Trees cluster into forest patches (Gaussian masks) so the scene has dense
    forest belts and open clearings instead of a uniform sprinkle.
    """
    rng = np.random.default_rng(seed)

    # deterministic forest patches
    n_clusters = 9
    cxs = rng.uniform(-terrain.extent * 0.78, terrain.extent * 0.78, n_clusters)
    czs = rng.uniform(-terrain.extent * 0.78, terrain.extent * 0.78, n_clusters)
    sigmas = rng.uniform(30.0, 60.0, n_clusters)

    trees: list[Obstacle] = []
    attempts = 0
    while len(trees) < count and attempts < 60000:
        attempts += 1
        ix = int(rng.integers(0, terrain.size))
        iz = int(rng.integers(0, terrain.size))
        gy = float(terrain.heights[ix, iz])
        if gy < min_ground or gy > max_ground:
            continue
        if terrain.slope[ix, iz] > max_slope:
            continue
        x = float(terrain.xs[ix])
        z = float(terrain.xs[iz])
        mask = float(np.exp(-((x - cxs) ** 2 + (z - czs) ** 2) / (2 * sigmas ** 2)).max())
        if rng.random() > 0.15 + 0.85 * mask:
            continue
        trees.append(
            Obstacle(
                kind="TREE",
                x=x,
                z=z,
                ground=gy,
                radius=float(rng.uniform(*radius_range)),
                height=float(rng.uniform(*height_range)),
            )
        )
    return trees


def generate_buildings(
    terrain: Terrain,
    trees: list[Obstacle] | None = None,
    count: int = 3,
    seed: int = 20261210,
    min_ground: float = 6.0,
    max_ground: float = 85.0,
    max_slope: float = 0.9,
    radius_range: tuple[float, float] = (8.0, 14.0),
    height_range: tuple[float, float] = (24.0, 48.0),
) -> list[Obstacle]:
    """Deterministic building placement, kept clear of existing trees."""
    rng = np.random.default_rng(seed + 777)
    buildings: list[Obstacle] = []
    attempts = 0
    limit = 40000
    village_size = max(1, int(round(count * 0.6)))
    while len(buildings) < count and attempts < limit:
        attempts += 1
        if buildings and len(buildings) < village_size and attempts < 20000:
            # cluster around the first building: a small village
            vx, vz = buildings[0].x, buildings[0].z
            x = vx + float(rng.normal(0.0, 42.0))
            z = vz + float(rng.normal(0.0, 42.0))
            if abs(x) > terrain.extent - 8 or abs(z) > terrain.extent - 8:
                continue
            ix, iz = terrain.index_of(x, z)
        else:
            ix = int(rng.integers(0, terrain.size))
            iz = int(rng.integers(0, terrain.size))
        gy = float(terrain.heights[ix, iz])
        if gy < min_ground or gy > max_ground:
            continue
        if terrain.slope[ix, iz] > max_slope:
            continue
        x, z = float(terrain.xs[ix]), float(terrain.xs[iz])
        radius = float(rng.uniform(*radius_range))
        ok = True
        for t in trees or []:
            if (t.x - x) ** 2 + (t.z - z) ** 2 < (radius + t.radius + 3.0) ** 2:
                ok = False
                break
        if not ok:
            continue
        for b in buildings:
            if (b.x - x) ** 2 + (b.z - z) ** 2 < (radius + b.radius + 4.0) ** 2:
                ok = False
                break
        if not ok:
            continue
        buildings.append(
            Obstacle(
                kind="BUILDING",
                x=x,
                z=z,
                ground=gy,
                radius=radius,
                height=float(rng.uniform(*height_range)),
            )
        )
    return buildings


def distance_field(terrain: Terrain, obstacles: list[Obstacle]) -> np.ndarray:
    """Horizontal distance from every cell centre to the nearest obstacle axis."""
    if not obstacles:
        return np.full((terrain.size, terrain.size), 1e9)

    ox = np.array([o.x for o in obstacles], dtype=np.float64)
    oz = np.array([o.z for o in obstacles], dtype=np.float64)

    cx = terrain.gx.ravel()[:, None]
    cz = terrain.gz.ravel()[:, None]
    d = np.sqrt((cx - ox[None, :]) ** 2 + (cz - oz[None, :]) ** 2)
    return d.min(axis=1).reshape(terrain.size, terrain.size)


def surface_distance(dist_field: np.ndarray, radius: float) -> np.ndarray:
    """Distance to the crown surface (negative inside the crown)."""
    return dist_field - radius


def crown_field(terrain: Terrain, obstacles: list[Obstacle]) -> np.ndarray:
    """2-D horizontal clearance to the nearest obstacle *surface*.

    Unlike :func:`surface_distance` this uses each obstacle's own radius
    (tree crowns 5-7 m, buildings 8-14 m) instead of one global radius.
    """
    if not obstacles:
        return np.full((terrain.size, terrain.size), 1e9)

    ox = np.array([o.x for o in obstacles], dtype=np.float64)
    oz = np.array([o.z for o in obstacles], dtype=np.float64)
    rr = np.array([o.radius for o in obstacles], dtype=np.float64)

    cx = terrain.gx.ravel()[:, None]
    cz = terrain.gz.ravel()[:, None]
    d = np.sqrt((cx - ox[None, :]) ** 2 + (cz - oz[None, :]) ** 2) - rr[None, :]
    return d.min(axis=1).reshape(terrain.size, terrain.size)