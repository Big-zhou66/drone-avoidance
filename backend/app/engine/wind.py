# -*- coding: utf-8 -*-
"""Terrain-modified wind field for the mountain scenario.

The model is deliberately simple but physically motivated:

* a background wind (speed + direction) over the domain;
* speed-up over ridges / slopes (terrain blocking);
* vertical deflection: wind blowing *into* a slope produces an updraft,
  and the lee side a downdraft;
* weak wind shear with height above ground.

It is deterministic for a given seed/config (no stochastic gusts yet).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, asdict

from .terrain import Terrain


@dataclass(frozen=True)
class WindConfig:
    speed: float = 3.0             # m/s reference wind (at 10 m AGL)
    direction_deg: float = 315.0   # azimuth the wind blows *towards* (0 = +x, 90 = +z)
    shear: float = 0.03            # fractional speed increase per 10 m above 10 m AGL
    terrain_gain: float = 0.20     # speed-up multiplier per unit terrain slope
    updraft_gain: float = 0.35     # vertical wind per (wind · terrain gradient)
    max_vertical: float = 1.8      # m/s clamp for vertical wind
    max_multiplier: float = 1.45

    def to_dict(self) -> dict:
        return asdict(self)


def wind_at(terrain: Terrain, cfg: WindConfig, x: float, z: float, y: float) -> tuple[float, float, float]:
    """Wind vector (wx, wy, wz) in m/s at world point (x, y, z)."""
    if cfg.speed <= 0.0:
        return 0.0, 0.0, 0.0

    # terrain gradient (central differences, 2 m step)
    d = 2.0
    hx = (terrain.height_at(x + d, z) - terrain.height_at(x - d, z)) / (2 * d)
    hz = (terrain.height_at(x, z + d) - terrain.height_at(x, z - d)) / (2 * d)
    slope = math.sqrt(hx * hx + hz * hz)

    agl = max(0.0, y - terrain.height_at(x, z))
    shear = 1.0 + cfg.shear * max(0.0, agl - 10.0) / 10.0
    mult = min(cfg.max_multiplier, shear * (1.0 + cfg.terrain_gain * slope))

    ang = math.radians(cfg.direction_deg)
    wx = cfg.speed * math.cos(ang) * mult
    wz = cfg.speed * math.sin(ang) * mult

    # blowing uphill => updraft, blowing downhill (lee side) => downdraft
    vertical = cfg.updraft_gain * (wx * hx + wz * hz)
    vertical = max(-cfg.max_vertical, min(cfg.max_vertical, vertical))
    return wx, vertical, wz


def wind_summary(cfg: WindConfig) -> dict:
    return {
        "speed": cfg.speed,
        "direction_deg": cfg.direction_deg,
        "label": f"{cfg.speed:.1f} m/s @ {cfg.direction_deg:.0f}°",
    }