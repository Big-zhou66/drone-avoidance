# -*- coding: utf-8 -*-
"""Benchmark: 3D A* vs 2.5D A*+APF vs pure APF on a dense scene (strict success)."""

from __future__ import annotations

import argparse
import json

import numpy as np

from .local_plan import LocalConfig, apf_track
from .metrics import compute_metrics
from .obstacles import crown_field, generate_buildings, generate_trees, surface_distance
from .plan3d import astar3d
from .simulator import pick_endpoints, run_mission
from .terrain import Terrain, TerrainConfig


def run_benchmark(n_trials: int = 30, base_seed: int = 20261210, n_trees: int = 260) -> dict:
    rows = {"3d_astar": [], "2.5d_apf": [], "pure_apf": []}

    for i in range(n_trials):
        seed = base_seed + i

        # ---- 3D A* (dense-scene planner) ---------------------------------
        r3d = run_mission(seed=seed, n_trees=n_trees, n_buildings=8, n_birds=0, planner="3d")
        rows["3d_astar"].append(r3d.get("metrics", {"success": False}))

        # ---- 2.5D A* + APF ----------------------------------------------
        r25 = run_mission(seed=seed, n_trees=n_trees, n_buildings=8, n_birds=0, planner="2.5d")
        rows["2.5d_apf"].append(r25.get("metrics", {"success": False}))

        # ---- pure APF, straight-line guide ------------------------------
        terrain = Terrain(TerrainConfig(seed=seed))
        trees = generate_trees(terrain, count=n_trees, seed=seed)
        buildings = generate_buildings(terrain, trees, count=8, seed=seed)
        obstacles = trees + buildings
        surf = crown_field(terrain, obstacles)
        start, goal = pick_endpoints(terrain, surf, 5.0, obstacles=obstacles)
        loc = apf_track(
            terrain, obstacles, [start, goal],
            flight_agl=12.0, cfg=LocalConfig(safety=5.0),
        )
        m = compute_metrics(
            loc.trajectory, obstacles, safety=5.0, obstacle_radius=3.5,
            arrived=(loc.status == "arrived"),
        )
        m.feasible = bool(m.success)
        rows["pure_apf"].append({**m.to_dict(), "status": loc.status})

    def summarize(items):
        if not items:
            return {}
        succ = sum(1 for r in items if r.get("success"))
        feas = sum(1 for r in items if r.get("feasible"))
        clr = [r["min_clearance"] for r in items if r.get("min_clearance") is not None]
        ln = [r["path_length"] for r in items if r.get("path_length")]
        tm = [r["flight_time"] for r in items if r.get("flight_time")]
        en = [r["energy"] for r in items if r.get("energy")]
        return {
            "trials": len(items),
            "strict_success_rate": round(100.0 * succ / len(items), 1),
            "feasible_rate": round(100.0 * feas / len(items), 1),
            "mean_min_clearance": round(float(np.mean(clr)), 2) if clr else None,
            "mean_path_length": round(float(np.mean(ln)), 1) if ln else None,
            "mean_flight_time": round(float(np.mean(tm)), 1) if tm else None,
            "mean_energy_wh": round(float(np.mean(en)), 2) if en else None,
        }

    summary = {k: summarize(v) for k, v in rows.items()}
    return {"summary": summary, "rows": rows}


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--trials", type=int, default=30)
    p.add_argument("--seed", type=int, default=20261210)
    p.add_argument("--trees", type=int, default=260)
    p.add_argument("--out", type=str, default="benchmark.json")
    args = p.parse_args()

    res = run_benchmark(args.trials, args.seed, args.trees)

    print("=" * 78)
    print(f"trials={args.trials}  base_seed={args.seed}  trees={args.trees}")
    print(f"{'method':<14}{'trials':>7}{'strict success':>16}{'feasible':>10}{'clearance':>11}{'length':>9}{'time':>8}{'Wh':>7}")
    for k, s in res["summary"].items():
        if not s:
            continue
        print(
            f"{k:<14}{s['trials']:>7}{s['strict_success_rate']:>15.1f}%"
            f"{s['feasible_rate']:>9.1f}%{str(s['mean_min_clearance']):>11}"
            f"{str(s['mean_path_length']):>9}{str(s['mean_flight_time']):>8}{str(s['mean_energy_wh']):>7}"
        )
    print("=" * 78)

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2)
    print("written", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())