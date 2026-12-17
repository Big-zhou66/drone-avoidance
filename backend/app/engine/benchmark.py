# -*- coding: utf-8 -*-
"""Benchmark: 2.5D A*+APF vs 3D A* vs pure APF (strict success)."""

from __future__ import annotations

import argparse
import json

import numpy as np

from .local_plan import LocalConfig, apf_track
from .metrics import compute_metrics
from .obstacles import distance_field, generate_trees, surface_distance
from .plan3d import astar3d
from .simulator import pick_endpoints, run_mission
from .terrain import Terrain, TerrainConfig


def _safe_metrics(traj, trees, arrived, speed=6.0, safety=5.0, radius=3.5):
    return compute_metrics(
        traj, trees, safety=safety, obstacle_radius=radius, speed=speed, arrived=arrived
    )


def run_benchmark(n_trials: int = 30, base_seed: int = 20261210, n_trees: int = 85) -> dict:
    rows = {"2.5d_apf": [], "3d_astar": [], "pure_apf": []}

    for i in range(n_trials):
        seed = base_seed + i

        terrain = Terrain(TerrainConfig(seed=seed))
        trees = generate_trees(terrain, count=n_trees, seed=seed)
        dist = distance_field(terrain, trees)
        surf = surface_distance(dist, 3.5)
        start, goal = pick_endpoints(terrain, surf, 5.0)

        # ---- 2.5D A* + APF ------------------------------------------------
        r25 = run_mission(seed=seed, n_trees=n_trees)
        if "metrics" in r25:
            rows["2.5d_apf"].append(r25["metrics"])

        # ---- 3D A* -------------------------------------------------------
        r3 = astar3d(terrain, trees, start, goal)
        if r3.success:
            m = _safe_metrics(r3.path, trees, arrived=True)
            m.replans = 0
            rows["3d_astar"].append({**m.to_dict(), "plan_expanded": r3.expanded,
                                     "plan_ms": round(r3.elapsed_ms, 1)})
        else:
            rows["3d_astar"].append({"success": False, "arrived": False,
                                     "reason": r3.reason})

        # ---- pure APF (no global guide) ----------------------------------
        loc = apf_track(
            terrain, trees, [start, goal],
            flight_agl=12.0, cfg=LocalConfig(safety=5.0),
        )
        m = _safe_metrics(loc.trajectory, trees, arrived=(loc.status == "arrived"))
        rows["pure_apf"].append({**m.to_dict(), "status": loc.status})

    def summarize(items):
        if not items:
            return {}
        succ = sum(1 for r in items if r.get("success"))
        clr = [r["min_clearance"] for r in items if "min_clearance" in r]
        ln = [r["path_length"] for r in items if "path_length" in r]
        return {
            "trials": len(items),
            "strict_success_rate": round(100.0 * succ / len(items), 1),
            "mean_min_clearance": round(float(np.mean(clr)), 2) if clr else None,
            "mean_path_length": round(float(np.mean(ln)), 1) if ln else None,
        }

    summary = {k: summarize(v) for k, v in rows.items()}
    return {"summary": summary, "rows": rows}


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--trials", type=int, default=30)
    p.add_argument("--seed", type=int, default=20261210)
    p.add_argument("--trees", type=int, default=85)
    p.add_argument("--out", type=str, default="benchmark.json")
    args = p.parse_args()

    res = run_benchmark(args.trials, args.seed, args.trees)

    print("=" * 78)
    print(f"trials={args.trials}  base_seed={args.seed}  trees={args.trees}")
    print(f"{'method':<14}{'trials':>7}{'strict success':>16}{'mean clearance':>16}{'mean length':>14}")
    for k, s in res["summary"].items():
        if not s:
            continue
        print(f"{k:<14}{s['trials']:>7}{s['strict_success_rate']:>15.1f}%"
              f"{str(s['mean_min_clearance']):>17}{str(s['mean_path_length']):>14}")
    print("=" * 78)

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2)
    print("written", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())