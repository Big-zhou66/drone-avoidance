# -*- coding: utf-8 -*-
"""Path smoothing and time parameterization."""

from __future__ import annotations

import math

import numpy as np

from .vehicle import VehicleConfig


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


def dynamic_timing(
    points: list[tuple[float, float, float]],
    vehicle: VehicleConfig | None = None,
    *,
    wind=None,
) -> tuple[list[tuple[float, float, float, float]], dict]:
    """Time-parameterise a 3-D path with vehicle dynamics and wind.

    * curvature limit:  v^2 * kappa <= max_lat_accel
    * climb / descent: |vz| <= limits
    * acceleration / deceleration: |a| <= limits
    * optional wind callable (x, y, z) -> (wx, wy, wz) shifts ground speed

    Returns ``(timed, info)`` where ``info`` carries the dynamic metrics,
    wind statistics and the estimated energy (Wh).
    """
    vcfg = vehicle or VehicleConfig()
    if not points:
        return [], {"energy_wh": 0.0, "wind_max": 0.0, "wind_infeasible": False}
    if len(points) == 1:
        p = points[0]
        return [(p[0], p[1], p[2], 0.0)], {"energy_wh": 0.0, "wind_max": 0.0, "wind_infeasible": False}

    P = np.asarray(points, dtype=np.float64)
    n = len(P)
    d = np.diff(P, axis=0)
    ds = np.linalg.norm(d, axis=1)

    # ---- curvature (horizontal) at interior vertices ---------------------
    kappa = np.zeros(n)
    for i in range(1, n - 1):
        a = P[i] - P[i - 1]
        b = P[i + 1] - P[i]
        la = math.hypot(float(a[0]), float(a[2]))
        lb = math.hypot(float(b[0]), float(b[2]))
        if la < 1e-6 or lb < 1e-6:
            continue
        cosang = max(-1.0, min(1.0, float(a[0] * b[0] + a[2] * b[2]) / (la * lb)))
        ang = math.acos(cosang)
        arc = 0.5 * (max(float(np.linalg.norm(a)), 1e-6) + max(float(np.linalg.norm(b)), 1e-6))
        kappa[i] = ang / arc

    # ---- per-point speed limit -------------------------------------------
    vlim = np.full(n, min(vcfg.cruise_speed, vcfg.max_speed), dtype=np.float64)
    for i in range(1, n - 1):
        if kappa[i] > 1e-6:
            vlim[i] = min(vlim[i], math.sqrt(vcfg.max_lat_accel / kappa[i]))
    for i in range(n - 1):
        if ds[i] > 1e-6:
            dv = float(d[i, 1]) / float(ds[i])
            if dv > 1e-6:
                lim = vcfg.max_climb_rate / dv
            elif dv < -1e-6:
                lim = vcfg.max_descent_rate / (-dv)
            else:
                lim = vcfg.max_speed
            lim = min(lim, vcfg.max_speed)
            vlim[i] = min(vlim[i], lim)
            vlim[i + 1] = min(vlim[i + 1], lim)
    vlim = np.clip(vlim, 0.3, vcfg.max_speed)

    # ---- acceleration / deceleration passes ------------------------------
    v = vlim.copy()
    for i in range(1, n):
        if ds[i - 1] > 1e-6:
            v[i] = min(v[i], math.sqrt(max(v[i - 1] ** 2 + 2.0 * vcfg.max_accel * ds[i - 1], 0.0)))
    for i in range(n - 2, -1, -1):
        if ds[i] > 1e-6:
            v[i] = min(v[i], math.sqrt(max(v[i + 1] ** 2 + 2.0 * vcfg.max_decel * ds[i], 0.0)))
    v = np.maximum(v, 0.3)

    # ---- times (wind-aware) and energy -----------------------------------
    times = np.zeros(n)
    wind_max = 0.0
    wind_infeasible = False
    wind_infeasible_segments = 0
    energy_wh = 0.0
    accel = np.zeros(max(n - 1, 1))
    ground_vertical = np.zeros(max(n - 1, 1))

    max_airspeed = 0.0
    for i in range(n - 1):
        vg = 0.5 * float(v[i] + v[i + 1])      # target ground speed
        dsi = float(ds[i])
        uy = (float(d[i, 1]) / dsi) if dsi > 1e-9 else 0.0
        along = 0.0
        if dsi > 1e-9 and wind is not None:
            u = d[i] / dsi
            mid = 0.5 * (P[i] + P[i + 1])
            w = wind(float(mid[0]), float(mid[1]), float(mid[2]))
            wind_max = max(wind_max, math.hypot(math.hypot(w[0], w[1]), w[2]))
            along = float(w[0] * u[0] + w[1] * u[1] + w[2] * u[2])

        # airspeed needed to hold the target ground speed in this wind
        va = max(0.3, vg - along)
        va = min(va, vcfg.max_speed)
        if abs(uy) > 1e-6:
            lim = (vcfg.max_climb_rate if uy > 0 else vcfg.max_descent_rate) / abs(uy)
            va = min(va, lim)
        max_airspeed = max(max_airspeed, va)

        gs = va + along
        if dsi <= 1e-9:
            dt = 0.0
        else:
            if gs <= 0.2:
                wind_infeasible = True
                wind_infeasible_segments += 1
                gs = 0.2
            dt = dsi / gs
        times[i + 1] = times[i] + dt
        accel[i] = (float(v[i + 1]) ** 2 - float(v[i]) ** 2) / (2.0 * dsi) if dsi > 1e-9 else 0.0
        ground_vertical[i] = va * uy
        if dt > 0.0:
            power = (
                vcfg.hover_power_w
                + vcfg.speed_power_w * va * va
                + vcfg.climb_power_w * max(0.0, float(ground_vertical[i]))
            )
            energy_wh += power * dt / 3600.0

    max_lat_accel = 0.0
    for i in range(1, n - 1):
        max_lat_accel = max(max_lat_accel, float(v[i]) ** 2 * float(kappa[i]))

    max_jerk = 0.0
    for i in range(1, n - 1):
        span = float(times[i + 1] - times[i - 1])
        if span > 1e-9:
            max_jerk = max(max_jerk, abs(float(accel[i]) - float(accel[i - 1])) / span)

    kappa_max = float(kappa.max()) if n else 0.0
    info = {
        "max_speed": max_airspeed,
        "max_ground_target": float(v.max()),
        "max_accel": float(np.max(np.abs(accel))) if len(accel) else 0.0,
        "max_lat_accel": max_lat_accel,
        "max_climb": float(np.max(ground_vertical)) if len(ground_vertical) else 0.0,
        "max_descent": float(-np.min(ground_vertical)) if len(ground_vertical) else 0.0,
        "max_jerk": max_jerk,
        "min_turn_radius": (1.0 / kappa_max) if kappa_max > 1e-9 else None,
        "wind_max": wind_max,
        "wind_infeasible": bool(wind_infeasible),
        "wind_infeasible_segments": int(wind_infeasible_segments),
        "energy_wh": energy_wh,
        "speeds": [round(float(x), 2) for x in v],
    }
    timed = [(float(P[i, 0]), float(P[i, 1]), float(P[i, 2]), float(times[i])) for i in range(n)]
    return timed, info