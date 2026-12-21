# -*- coding: utf-8 -*-
"""Dynamic obstacles (birds): straight-line motion and clearance assessment."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

import numpy as np


@dataclass
class Bird:
    id: int
    spawn_t: float
    x0: float
    y0: float
    z0: float
    vx: float
    vy: float
    vz: float
    radius: float = 0.5

    def position(self, t: float):
        if t < self.spawn_t:
            return None
        dt = t - self.spawn_t
        return (self.x0 + self.vx * dt, self.y0 + self.vy * dt, self.z0 + self.vz * dt)

    def to_dict(self) -> dict:
        return asdict(self)


def generate_birds(
    timed: list[tuple[float, float, float, float]],
    count: int = 3,
    seed: int = 20261210,
    speed_range: tuple[float, float] = (2.0, 8.0),
    offset_range: tuple[float, float] = (20.0, 45.0),
) -> list[Bird]:
    """Spawn birds that cross the planned trajectory at mid-flight.

    Each bird starts at a horizontal offset from a point on the path and flies
    towards it at a constant speed, arriving near that point at the same time
    the UAV does, so that a real conflict is produced.
    """
    if len(timed) < 10 or count <= 0:
        return []

    rng = np.random.default_rng(seed + 999)
    n = len(timed)
    birds: list[Bird] = []

    for i in range(count):
        idx = int(rng.integers(int(n * 0.30), max(int(n * 0.30) + 1, int(n * 0.70))))
        x, y, z, t = timed[idx]
        ang = float(rng.uniform(0, 2 * math.pi))
        dist = float(rng.uniform(*offset_range))
        bx = x + math.cos(ang) * dist
        bz = z + math.sin(ang) * dist
        by = y + float(rng.uniform(-4.0, 4.0))

        speed = float(rng.uniform(*speed_range))
        dx, dz = x - bx, z - bz
        dn = math.hypot(dx, dz) or 1.0
        vx = dx / dn * speed
        vz = dz / dn * speed
        spawn_t = max(0.0, t - dist / speed)

        birds.append(
            Bird(id=i + 1, spawn_t=round(spawn_t, 2),
                 x0=round(bx, 2), y0=round(by, 2), z0=round(bz, 2),
                 vx=round(vx, 2), vy=0.0, vz=round(vz, 2))
        )
    return birds


def assess_dynamic(
    timed: list[tuple[float, float, float, float]],
    birds: list[Bird],
    safety: float = 5.0,
    uncertainty: float = 0.0,
) -> dict:
    """Minimum distance between the UAV and every bird, plus risk events."""
    if not birds or not timed:
        return {"min_distance": None, "events": [], "birds": []}

    events = []
    bird_stats = []
    overall = 1e9

    for b in birds:
        best_d, best_t = 1e9, None
        for x, y, z, t in timed:
            p = b.position(t)
            if p is None:
                continue
            d = math.sqrt((x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2) - (b.radius + uncertainty)
            if d < best_d:
                best_d, best_t = d, t
        overall = min(overall, best_d)
        bird_stats.append({
            "bird_id": b.id,
            "min_distance": round(float(best_d), 2),
            "t": round(float(best_t), 2) if best_t is not None else None,
        })
        if best_d < safety:
            events.append({
                "bird_id": b.id,
                "t": round(float(best_t), 2) if best_t is not None else None,
                "distance": round(float(best_d), 2),
            })

    return {
        "min_distance": round(float(overall), 2),
        "events": events,
        "birds": bird_stats,
    }


def insert_wait(
    timed: list[tuple[float, float, float, float]],
    idx: int,
    wait: float,
) -> list[tuple[float, float, float, float]]:
    """Insert a hover of ``wait`` seconds at index ``idx`` (position unchanged)."""
    if not timed:
        return timed
    idx = max(0, min(idx, len(timed) - 1))
    p = timed[idx]
    out = list(timed[: idx + 1])
    out.append((p[0], p[1], p[2], p[3] + wait))
    for q in timed[idx + 1:]:
        out.append((q[0], q[1], q[2], q[3] + wait))
    return out


def resolve_birds(
    timed: list[tuple[float, float, float, float]],
    birds: list[Bird],
    *,
    safety: float = 5.0,
    wait: float = 6.0,
    max_iter: int = 14,
    lead_steps: int = 10,
    uncertainty: float = 0.0,
) -> tuple[list[tuple[float, float, float, float]], list[dict], dict]:
    """Resolve bird conflicts by hovering before the intercept.

    Returns ``(new_timeline, hover_log, final_assessment)``.  ``unresolved``
    in the final assessment is True when conflicts remain after ``max_iter``.
    """
    timeline = [tuple(p) for p in timed]
    log: list[dict] = []

    for _ in range(max_iter):
        ev = assess_dynamic(timeline, birds, safety=safety, uncertainty=uncertainty)
        if not ev["events"]:
            break
        worst = min(ev["events"], key=lambda e: e["distance"])
        t_hit = worst["t"]
        idx = min(range(len(timeline)), key=lambda i: abs(timeline[i][3] - t_hit))
        insert_at = max(0, idx - lead_steps)
        t0 = timeline[insert_at][3]
        timeline = insert_wait(timeline, insert_at, wait)
        log.append(
            {
                "bird_id": worst["bird_id"],
                "t_hover": round(float(t0), 2),
                "duration": wait,
                "reason": "bird intercept",
            }
        )

    final = assess_dynamic(timeline, birds, safety=safety, uncertainty=uncertainty)
    final["unresolved"] = bool(final["events"])
    return timeline, log, final