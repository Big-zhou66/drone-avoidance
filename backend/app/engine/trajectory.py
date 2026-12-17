# -*- coding: utf-8 -*-
"""Path smoothing and time parameterization."""

from __future__ import annotations

import numpy as np


def chaikin(points: list[tuple[float, float, float]], iterations: int = 2) -> list[tuple[float, float, float]]:
    """Corner-cutting subdivision for an open polyline (endpoints kept)."""
    if len(points) < 3:
        return list(points)
    pts = [tuple(p) for p in points]
    for _ in range(iterations):
        out = [pts[0]]
        for a, b in zip(pts[:-1], pts[1:]):
            q = tuple(0.75 * x + 0.25 * y for x, y in zip(a, b))
            r = tuple(0.25 * x + 0.75 * y for x, y in zip(a, b))
            out.extend([q, r])
        out.append(pts[-1])
        pts = out
    return pts


def time_parameterize(
    points: list[tuple[float, float, float]],
    speed: float = 6.0,
) -> list[tuple[float, float, float, float]]:
    """Assign a timestamp to each point using a constant cruise speed."""
    if not points:
        return []
    out = [(points[0][0], points[0][1], points[0][2], 0.0)]
    t = 0.0
    for a, b in zip(points[:-1], points[1:]):
        seg = float(np.linalg.norm(np.array(b) - np.array(a)))
        t += seg / max(speed, 1e-6)
        out.append((b[0], b[1], b[2], t))
    return out


def check_speed(
    timed: list[tuple[float, float, float, float]],
    v_max: float = 8.0,
) -> list[float]:
    """Return segments whose speed exceeds the limit."""
    bad: list[float] = []
    for a, b in zip(timed[:-1], timed[1:]):
        dt = b[3] - a[3]
        if dt <= 1e-9:
            continue
        d = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2) ** 0.5
        v = d / dt
        if v > v_max:
            bad.append(v)
    return bad