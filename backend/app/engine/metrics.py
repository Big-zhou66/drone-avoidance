# -*- coding: utf-8 -*-
"""Mission metrics, including a *strict* success definition."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

import numpy as np

from .obstacles import Obstacle


@dataclass
class MissionMetrics:
    arrived: bool = False
    safety_met: bool = False
    success: bool = False          # arrived AND clearance >= safety
    path_length: float = 0.0
    flight_time: float = 0.0
    energy: float = 0.0            # Wh (electrical energy used)
    min_clearance: float = 0.0
    hull_clearance: float = 0.0    # min_clearance - vehicle radius
    collision_count: int = 0
    smoothness: float = 0.0        # mean |turn angle| per metre
    replans: int = 0

    # ---- vehicle dynamics -------------------------------------------------
    max_speed: float = 0.0
    max_accel: float = 0.0
    max_lat_accel: float = 0.0
    max_climb: float = 0.0
    max_descent: float = 0.0
    max_jerk: float = 0.0
    min_turn_radius: float = 0.0
    dynamic_ok: bool = True

    # ---- environment / energy --------------------------------------------
    wind_max: float = 0.0
    wind_infeasible: bool = False
    battery_pct: float = 100.0
    battery_ok: bool = True
    feasible: bool = False         # success AND dynamic_ok AND battery_ok

    def to_dict(self) -> dict:
        d = asdict(self)
        for k in (
            "path_length", "flight_time", "energy", "min_clearance", "hull_clearance", "smoothness",
            "max_speed", "max_accel", "max_lat_accel", "max_climb", "max_descent",
            "max_jerk", "min_turn_radius", "wind_max", "battery_pct",
        ):
            d[k] = round(d[k], 2)
        return d


def compute_metrics(
    trajectory: list[tuple[float, float, float]],
    obstacles: list[Obstacle],
    *,
    safety: float = 5.0,
    obstacle_radius: float = 3.5,
    speed: float = 6.0,
    arrived: bool = False,
    replans: int = 0,
) -> MissionMetrics:
    """Metrics from a 3-D trajectory.

    ``min_clearance`` is the true 3-D distance to the nearest obstacle
    surface: horizontal gap to the crown plus the vertical gap to the crown
    top (trees flown over count as safe).
    """
    m = MissionMetrics(arrived=arrived, replans=replans)
    if len(trajectory) < 2:
        return m

    pts = np.array(trajectory, dtype=np.float64)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    m.path_length = float(seg.sum())
    m.flight_time = m.path_length / max(speed, 1e-6)
    climb = float(np.maximum(np.diff(pts[:, 1]), 0).sum())
    m.energy = float(m.path_length * 1.2 + climb * 2.5)

    if obstacles:
        ox = np.array([o.x for o in obstacles], dtype=np.float64)
        oz = np.array([o.z for o in obstacles], dtype=np.float64)
        ground = np.array([o.ground for o in obstacles], dtype=np.float64)
        top = ground + np.array([o.height for o in obstacles], dtype=np.float64)

        cx = pts[:, 0][:, None]
        cy = pts[:, 1][:, None]
        cz = pts[:, 2][:, None]

        radii = np.array([o.radius for o in obstacles], dtype=np.float64)
        radii = np.maximum(radii, obstacle_radius)
        dh = np.sqrt((cx - ox[None, :]) ** 2 + (cz - oz[None, :]) ** 2)
        dh_surf = np.maximum(0.0, dh - radii[None, :])
        dy = np.maximum(0.0, np.maximum(ground[None, :] - cy, cy - top[None, :]))
        d3 = np.sqrt(dh_surf ** 2 + dy ** 2)
        clearance = d3.min(axis=1)
        m.min_clearance = float(clearance.min())
        m.collision_count = int((clearance < 0).sum())
    else:
        m.min_clearance = float("inf")

    # smoothness: mean absolute turn angle per metre travelled
    if len(pts) > 2:
        v = np.diff(pts, axis=0)
        norms = np.linalg.norm(v, axis=1)
        norms[norms < 1e-9] = 1e-9
        u = v / norms[:, None]
        dots = np.clip((u[:-1] * u[1:]).sum(axis=1), -1.0, 1.0)
        angles = np.arccos(dots)
        total_len = max(m.path_length, 1e-6)
        m.smoothness = float(angles.sum() / total_len)

    m.safety_met = m.min_clearance >= safety
    m.success = bool(m.arrived and m.safety_met)
    return m