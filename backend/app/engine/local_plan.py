# -*- coding: utf-8 -*-
"""Local avoidance: improved artificial potential field (APF) path tracking."""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .obstacles import surface_distance
from .terrain import Terrain


@dataclass(frozen=True)
class LocalConfig:
    k_att: float = 1.0
    k_rep: float = 60.0
    influence: float = 10.0
    step: float = 0.8
    lookahead: int = 4
    max_steps: int = 6000
    stuck_window: int = 40
    stuck_eps: float = 0.35
    safety: float = 5.0
    capture_radius: float = 1.5
    waypoint_radius: float = 3.0
    escape_radius: float = 9.0      # when trapped, steer toward the goal
    escape_gain: float = 0.6
    corridor: float = 14.0          # max allowed distance from the global path
    k_corridor: float = 1.4         # pull-back gain


@dataclass
class LocalResult:
    trajectory: list[tuple[float, float, float]] = field(default_factory=list)
    status: str = "unknown"          # arrived / stuck / zero-force / timeout
    steps: int = 0
    min_clearance: float = 1e9
    replans: int = 0
    forces: list[dict] = field(default_factory=list)

    def summary(self) -> dict:
        return {
            "status": self.status,
            "steps": self.steps,
            "min_clearance": round(self.min_clearance, 2),
            "replans": self.replans,
            "points": len(self.trajectory),
        }


def apf_track(
    terrain: Terrain,
    obstacles: list,
    path_xy: list[tuple[float, float]],
    *,
    flight_agl: float = 12.0,
    cfg: LocalConfig | None = None,
    obstacle_radius: float = 3.5,
    record_forces: bool = False,
) -> LocalResult:
    """Follow an A* path with a potential field, avoiding tree crowns."""
    c = cfg or LocalConfig()
    if not path_xy:
        return LocalResult(status="no_path")

    px, pz = float(path_xy[0][0]), float(path_xy[0][1])
    gx, gz = float(path_xy[-1][0]), float(path_xy[-1][1])

    ox = np.array([o.x for o in obstacles], dtype=np.float64)
    oz = np.array([o.z for o in obstacles], dtype=np.float64)
    radii = np.array([o.radius for o in obstacles], dtype=np.float64)
    path_arr = np.array(path_xy, dtype=np.float64)

    traj: list[tuple[float, float, float]] = []
    forces: list[dict] = []
    min_clear = 1e9
    wp_i = 0
    replans = 0
    status = "timeout"

    def clearance_at(x: float, z: float) -> float:
        if len(ox) == 0:
            return 1e9
        d = (np.sqrt((ox - x) ** 2 + (oz - z) ** 2) - radii).min()
        return float(d)

    for step in range(c.max_steps):
        # ---- pick the current waypoint (look ahead along the global path)
        while wp_i < len(path_xy) - 1:
            wx, wz = path_xy[wp_i]
            if math.hypot(wx - px, wz - pz) < c.waypoint_radius:
                wp_i += 1
            else:
                break
        tx, tz = path_xy[min(wp_i + c.lookahead, len(path_xy) - 1)]

        # ---- attractive term
        ddx, ddz = tx - px, tz - pz
        dn = math.hypot(ddx, ddz)
        if dn < 1e-9:
            status = "arrived"
            break
        fx = c.k_att * ddx / dn
        fz = c.k_att * ddz / dn

        # ---- repulsive term (tree crowns only)
        rep_mag = 0.0
        if len(ox):
            tdx = px - ox
            tdz = pz - oz
            dist = np.sqrt(tdx ** 2 + tdz ** 2)
            d = dist - radii
            d = np.maximum(d, 0.05)
            min_clear = min(min_clear, float(d.min()))
            mask = d < c.influence
            if mask.any():
                dd = d[mask]
                ux = tdx[mask] / np.maximum(dist[mask], 1e-9)
                uz = tdz[mask] / np.maximum(dist[mask], 1e-9)
                mag = c.k_rep * (1.0 / dd - 1.0 / c.influence) / (dd ** 2)
                fx += float((mag * ux).sum())
                fz += float((mag * uz).sum())
                rep_mag = float(mag.sum())

        # ---- escape term when the field balances out
        fn = math.hypot(fx, fz)
        if fn < 1e-6:
            # steer around: perpendicular to the goal direction
            ex, ez = gx - px, gz - pz
            en = math.hypot(ex, ez) or 1.0
            fx += -ez / en
            fz += ex / en
            fn = math.hypot(fx, fz)
            status = "zero-force"

        # ---- corridor: pull back when drifting away from the global guide
        d2 = (path_arr[:, 0] - px) ** 2 + (path_arr[:, 1] - pz) ** 2
        kk = int(np.argmin(d2))
        d_path = math.sqrt(float(d2[kk]))
        if d_path > c.corridor:
            fx += c.k_corridor * (path_arr[kk, 0] - px) / d_path
            fz += c.k_corridor * (path_arr[kk, 1] - pz) / d_path
            fn = math.hypot(fx, fz)

        if record_forces:
            forces.append(
                {
                    "x": round(px, 2), "z": round(pz, 2),
                    "fx": round(fx, 3), "fz": round(fz, 3),
                    "rep": round(rep_mag, 3),
                }
            )

        px += c.step * fx / fn
        pz += c.step * fz / fn

        y = terrain.height_at(px, pz) + flight_agl
        traj.append((px, y, pz))

        if math.hypot(px - gx, pz - gz) < c.capture_radius:
            status = "arrived"
            break

        # ---- stuck / oscillation detection over a sliding window
        if len(traj) > c.stuck_window:
            win = traj[-c.stuck_window:]
            xs = [p[0] for p in win]
            zs = [p[2] for p in win]
            span = math.hypot(max(xs) - min(xs), max(zs) - min(zs))
            if span < c.stuck_eps:
                status = "stuck"
                break

    if min_clear >= 1e8:
        min_clear = 1e9

    return LocalResult(
        trajectory=traj,
        status=status,
        steps=len(traj),
        min_clearance=min_clear,
        replans=replans,
        forces=forces,
    )