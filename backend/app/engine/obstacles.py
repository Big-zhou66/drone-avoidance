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
    count: int = 85,
    seed: int = 20261210,
    min_ground: float = 6.0,
    max_ground: float = 58.0,
    max_slope: float = 1.0,
    radius_range: tuple[float, float] = (3.0, 3.8),
    height_range: tuple[float, float] = (18.0, 28.0),
) -> list[Obstacle]:
    """Deterministic tree placement filtered by terrain height and slope."""
    rng = np.random.default_rng(seed)
    trees: list[Obstacle] = []
    attempts = 0
    while len(trees) < count and attempts < 20000:
        attempts += 1
        ix = int(rng.integers(0, terrain.size))
        iz = int(rng.integers(0, terrain.size))
        gy = float(terrain.heights[ix, iz])
        if gy < min_ground or gy > max_ground:
            continue
        if terrain.slope[ix, iz] > max_slope:
            continue
        trees.append(
            Obstacle(
                kind="TREE",
                x=float(terrain.xs[ix]),
                z=float(terrain.xs[iz]),
                ground=gy,
                radius=float(rng.uniform(*radius_range)),
                height=float(rng.uniform(*height_range)),
            )
        )
    return trees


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