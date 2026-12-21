# -*- coding: utf-8 -*-
"""Behavior decision layer: risk assessment + atomic behavior selection."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .obstacles import Obstacle

BEHAVIORS = ("CRUISE", "DETOUR", "CLIMB", "HOVER", "RETURN")


@dataclass(frozen=True)
class DecisionConfig:
    safe_clearance: float = 10.0
    warn_clearance: float = 5.0
    safety: float = 5.0
    ttc_warn: float = 4.0
    ttc_danger: float = 2.0


@dataclass
class RiskPoint:
    t: float
    x: float
    y: float
    z: float
    clearance: float
    ttc: float
    risk: int                     # 0 safe, 1 warn, 2 danger


@dataclass
class BehaviorSegment:
    start_t: float
    end_t: float
    behavior: str
    reason: str = ""


@dataclass
class DecisionResult:
    risk_points: list[RiskPoint] = field(default_factory=list)
    segments: list[BehaviorSegment] = field(default_factory=list)
    unresolved: bool = False

    def summary(self) -> dict:
        return {
            "points": len(self.risk_points),
            "segments": [(round(s.start_t, 1), round(s.end_t, 1), s.behavior, s.reason) for s in self.segments],
            "unresolved": self.unresolved,
        }


def assess_path(
    trajectory: list[tuple[float, float, float]],
    obstacles: list[Obstacle],
    radius: float,
    cfg: DecisionConfig | None = None,
    dt: float = 0.8,
    times: list[float] | None = None,
) -> list[RiskPoint]:
    """Per-point clearance and a crude TTC estimate against static obstacles.

    ``times`` (optional) aligns each risk point with the real flight time of
    the trajectory point; otherwise a uniform ``dt`` grid is assumed.
    """
    c = cfg or DecisionConfig()
    ox = np.array([o.x for o in obstacles], dtype=np.float64)
    oz = np.array([o.z for o in obstacles], dtype=np.float64)
    radii = np.maximum(np.array([o.radius for o in obstacles], dtype=np.float64), radius)

    points: list[RiskPoint] = []
    prev_clear: float | None = None
    prev_t: float | None = None

    for i, (x, y, z) in enumerate(trajectory):
        t_cur = (
            float(times[i])
            if times is not None and i < len(times)
            else i * dt
        )
        if len(ox):
            d = np.sqrt((ox - x) ** 2 + (oz - z) ** 2) - radii
            clearance = float(d.min())
        else:
            clearance = 1e9

        # closing speed from the clearance trend
        if prev_clear is not None:
            span = (t_cur - prev_t) if prev_t is not None else dt
            closing = max(0.0, (prev_clear - clearance) / max(span, 1e-3))
            ttc = clearance / closing if closing > 1e-3 else float("inf")
        else:
            ttc = float("inf")
        prev_clear = clearance
        prev_t = t_cur

        if clearance < c.safety or ttc < c.ttc_danger:
            risk = 2
        elif clearance < c.safe_clearance or ttc < c.ttc_warn:
            risk = 1
        else:
            risk = 0

        points.append(RiskPoint(t_cur, x, y, z, clearance, ttc, risk))

    return points


def decide(points: list[RiskPoint], cfg: DecisionConfig | None = None) -> DecisionResult:
    """Select an atomic behavior for each risk point, then merge runs."""
    c = cfg or DecisionConfig()
    if not points:
        return DecisionResult(unresolved=True)

    raw: list[tuple[float, str, str]] = []
    for p in points:
        if p.risk == 2:
            if p.clearance < c.safety:
                raw.append((p.t, "HOVER", "clearance below safety distance"))
            else:
                raw.append((p.t, "DETOUR", "danger-level risk"))
        elif p.risk == 1:
            raw.append((p.t, "DETOUR", "warning-level risk"))
        else:
            raw.append((p.t, "CRUISE", "clearance ok"))

    segments: list[BehaviorSegment] = []
    cur = raw[0]
    start = cur[0]
    for t, beh, reason in raw[1:]:
        if beh != cur[1]:
            segments.append(BehaviorSegment(start, t, cur[1], cur[2]))
            start = t
            cur = (t, beh, reason)
    segments.append(BehaviorSegment(start, raw[-1][0], cur[1], cur[2]))

    unresolved = any(s.behavior in ("HOVER", "RETURN") for s in segments)
    return DecisionResult(risk_points=points, segments=segments, unresolved=unresolved)