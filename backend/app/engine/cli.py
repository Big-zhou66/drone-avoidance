# -*- coding: utf-8 -*-
"""Command line entry:  python -m app.engine.cli run --seed 20261210"""

from __future__ import annotations

import argparse
import json

from .simulator import run_mission


def main() -> int:
    parser = argparse.ArgumentParser(description="UAV avoidance engine (M1)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    run_p = sub.add_parser("run", help="run one mission")
    run_p.add_argument("--seed", type=int, default=20261210)
    run_p.add_argument("--trees", type=int, default=85)
    run_p.add_argument("--agl", type=float, default=12.0)
    run_p.add_argument("--safety", type=float, default=5.0)
    run_p.add_argument("--out", type=str, default=None, help="write result JSON")
    run_p.add_argument("--forces", action="store_true", help="record APF force vectors")

    args = parser.parse_args()

    if args.cmd == "run":
        res = run_mission(
            seed=args.seed,
            n_trees=args.trees,
            flight_agl=args.agl,
            safety=args.safety,
            record_forces=args.forces,
        )
        print("=" * 62)
        print(f"seed={args.seed}  trees={args.trees}  AGL={args.agl}  safety={args.safety}")
        print(f"terrain : {res['terrain']}")
        print(f"start   : {res['start']}")
        print(f"goal    : {res['goal']}")
        print(f"plan    : {res['plan']}")
        if "local" in res:
            print(f"local   : {res['local']}")
            print(f"decision: {res['decision']}")
            print(f"metrics : {res['metrics']}")
        print("=" * 62)

        if args.out:
            with open(args.out, "w", encoding="utf-8") as f:
                json.dump(res, f, ensure_ascii=False, indent=2)
            print(f"written {args.out}")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())