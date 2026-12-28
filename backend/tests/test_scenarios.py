# -*- coding: utf-8 -*-
"""Tests for the structured demo scenarios and the planner comparison API.

Run from ``backend/``::

    .venv/Scripts/python.exe -m unittest discover -s tests

Covers:
* the five structured levels (``pass`` / ``forest`` / ``village`` /
  ``birds`` / ``stress``): layout ranges, obstacle/endpoint constraints,
  determinism, direct-flight conflict, 3D A* outcomes, real hover windows,
  metadata completeness;
* the default free scene (``scenario=None``) staying identical to the legacy
  results;
* scenario request overrides / ablations (birds:0, use_dynamics:false,
  use_nfz:false, nfz:[], wind_speed:0, use_wind:false, use_takeoff:false,
  stale form fields) keeping the same terrain/trees/start/goal;
* the P3 comparison: 2.5D A*+APF and pure APF on the same scene.
"""

from __future__ import annotations

import json
import math
import unittest

from fastapi import HTTPException

from app.api.plan import PlanRequest, plan
from app.engine.scenarios import SCENARIO_IDS, assess_direct, build_scenario

SAFETY_EFF = 5.5  # requested 5.0 + vehicle radius 0.5


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _run(scenario: str | None = None, **kw) -> dict:
    return plan(PlanRequest(scenario=scenario, **kw))


def _layout_sig(res: dict) -> tuple:
    """Everything that makes up the *scene* (must not change across planners
    or ablation overrides)."""
    return (
        json.dumps(res["trees"], sort_keys=True),
        json.dumps(res["buildings"], sort_keys=True),
        json.dumps(res["start"]),
        json.dumps(res["goal"]),
        json.dumps(res["nfz"]),
        json.dumps(res["terrain"]["heights"][:3]),
    )


def _hover_windows(timeline: list) -> list[tuple[float, float, float]]:
    """Real hover windows from static timeline platforms (same rule as the
    front-end playback: adjacent identical xyz with dt >= 1.2 s)."""
    wins: list[tuple[float, float, float]] = []
    i, n = 0, len(timeline)
    while i < n - 1:
        x0, y0, z0, t0 = timeline[i]
        j = i + 1
        while (
            j < n
            and abs(timeline[j][0] - x0) < 0.011
            and abs(timeline[j][1] - y0) < 0.011
            and abs(timeline[j][2] - z0) < 0.011
        ):
            j += 1
        if j - 1 > i and timeline[j - 1][3] - t0 >= 1.2:
            wins.append((round(t0, 2), round(timeline[j - 1][3], 2), round(timeline[j - 1][3] - t0, 2)))
        i = max(j, i + 1)
    return wins


def _total_climb(traj: list) -> float:
    return sum(max(0.0, b[1] - a[1]) for a, b in zip(traj, traj[1:]))


def _resolve_sample(value: float, axis: list[float]) -> bool:
    return any(abs(value - v) <= 1e-6 for v in axis)


EXPECTED_RANGES = {
    # id: (trees min, trees max, buildings min, buildings max, birds min, birds max)
    "pass": (140, 220, 2, 4, 0, 2),
    "forest": (200, 280, 2, 4, 2, 4),
    "village": (100, 160, 8, 12, 0, 2),
    "birds": (160, 240, 4, 8, 4, 4),
    "stress": (280, 320, 6, 8, 4, 4),
}


# --------------------------------------------------------------------------
# layouts / metadata
# --------------------------------------------------------------------------
class TestScenarioLayouts(unittest.TestCase):
    def test_five_scenarios_with_metadata(self):
        self.assertEqual(
            SCENARIO_IDS, ("pass", "forest", "village", "birds", "stress")
        )
        for sid in SCENARIO_IDS:
            layout = build_scenario(sid)
            meta = layout.meta()
            for key in ("id", "name", "focus", "tips", "landmarks", "camera", "color"):
                self.assertIn(key, meta, f"{sid}: scenario metadata missing {key}")
            self.assertEqual(meta["id"], sid)
            self.assertTrue(meta["name"].strip())
            self.assertTrue(meta["focus"].strip())
            self.assertEqual(len(meta["tips"]), 3, f"{sid}: exactly 3 tips")
            self.assertTrue(all(isinstance(t, str) and t.strip() for t in meta["tips"]))
            self.assertTrue(1 <= len(meta["landmarks"]) <= 4, f"{sid}: 1-4 landmarks")
            for lm in meta["landmarks"]:
                self.assertEqual(set(lm), {"x", "z", "label", "kind"})
                self.assertTrue(lm["label"].strip())
                self.assertTrue(-layout.terrain.extent <= lm["x"] <= layout.terrain.extent)
                self.assertTrue(-layout.terrain.extent <= lm["z"] <= layout.terrain.extent)
            cam = meta["camera"]
            self.assertIsNotNone(cam)
            for key in ("pos", "target"):
                self.assertEqual(len(cam[key]), 3)
                self.assertTrue(all(isinstance(v, (int, float)) for v in cam[key]))
            self.assertTrue(str(meta["color"]).startswith("#"))

    def test_counts_inside_task_ranges(self):
        for sid, (tmin, tmax, bmin, bmax, birdmin, birdmax) in EXPECTED_RANGES.items():
            layout = build_scenario(sid)
            self.assertTrue(
                tmin <= len(layout.trees) <= tmax,
                f"{sid}: trees={len(layout.trees)} not in [{tmin},{tmax}]",
            )
            self.assertTrue(
                bmin <= len(layout.buildings) <= bmax,
                f"{sid}: buildings={len(layout.buildings)} not in [{bmin},{bmax}]",
            )
            self.assertTrue(birdmin <= layout.birds <= birdmax, f"{sid}: birds={layout.birds}")
        # stress-specific: low battery + readable NFZ
        stress = build_scenario("stress")
        self.assertAlmostEqual(stress.battery_soc, 0.2, places=2)
        self.assertGreaterEqual(len(stress.nfz_zones), 1)
        # pass: ridge-side NFZ; forest/birds: no NFZ
        self.assertEqual(len(build_scenario("pass").nfz_zones), 1)
        self.assertEqual(build_scenario("forest").nfz_zones, ())
        self.assertEqual(build_scenario("birds").nfz_zones, ())

    def test_obstacles_and_endpoints_respect_engine_constraints(self):
        for sid in SCENARIO_IDS:
            layout = build_scenario(sid)
            terrain = layout.terrain
            ext = terrain.extent
            # trees / buildings fully inside the map
            for o in list(layout.trees) + list(layout.buildings):
                self.assertLessEqual(abs(o.x) + o.radius, ext + 1e-6, f"{sid}: x oob {o}")
                self.assertLessEqual(abs(o.z) + o.radius, ext + 1e-6, f"{sid}: z oob {o}")
                self.assertGreaterEqual(o.ground, 6.0)
                self.assertFalse(
                    any(
                        math.hypot(o.x - nx, o.z - nz) < nr
                        for nx, nz, nr in layout.nfz_zones
                    ),
                    f"{sid}: obstacle inside NFZ {o}",
                )
            # start / goal: exact 4 m coarse planning grid cells (plan3d grid)
            coarse = terrain.xs[::2]
            for ex, ez in (layout.start, layout.goal):
                self.assertTrue(_resolve_sample(ex, coarse), f"{sid}: start x not on 4 m grid")
                self.assertTrue(_resolve_sample(ez, coarse), f"{sid}: start z not on 4 m grid")
                # clear of every static obstacle and every NFZ with safety margin
                for o in layout.all_obstacles():
                    gap = math.hypot(o.x - ex, o.z - ez) - o.radius
                    self.assertGreaterEqual(gap, SAFETY_EFF, f"{sid}: endpoint {ex,ez} too close to {o.kind}")
            # structured layout must not be a degenerate uniform sprinkle:
            # each scenario has obstacles in at least 4 distinct x/z bands
            xs = [o.x for o in layout.trees]
            self.assertGreaterEqual(len(set(round(v / 20.0) for v in xs)), 4, f"{sid}: trees not structured enough")

    def test_deterministic_layouts(self):
        for sid in SCENARIO_IDS:
            build_scenario.cache_clear()
            a = build_scenario(sid)
            sig_a = (
                [(round(t.x, 3), round(t.z, 3), round(t.radius, 3), round(t.height, 3)) for t in a.trees],
                [(round(b.x, 3), round(b.z, 3), round(b.radius, 3)) for b in a.buildings],
                a.start,
                a.goal,
                a.nfz_zones,
                a.camera,
                a.landmarks,
            )
            build_scenario.cache_clear()
            b = build_scenario(sid)
            sig_b = (
                [(round(t.x, 3), round(t.z, 3), round(t.radius, 3), round(t.height, 3)) for t in b.trees],
                [(round(b2.x, 3), round(b2.z, 3), round(b2.radius, 3)) for b2 in b.buildings],
                b.start,
                b.goal,
                b.nfz_zones,
                b.camera,
                b.landmarks,
            )
            self.assertEqual(sig_a, sig_b, f"{sid}: layout is not deterministic")

    def test_direct_flight_conflicts(self):
        expected = {
            "pass": {"NFZ", "TERRAIN"},
            "forest": {"TREE", "TERRAIN"},
            "village": {"NFZ", "TERRAIN"},
            "birds": {"TREE"},
            "stress": {"TREE"},
        }
        for sid in SCENARIO_IDS:
            layout = build_scenario(sid)
            d = assess_direct(
                layout.terrain, layout.all_obstacles(), layout.start, layout.goal,
                flight_agl=12.0, safety=SAFETY_EFF,
            )
            self.assertTrue(d["blocked"], f"{sid}: direct line should be blocked")
            self.assertIsNotNone(d["hit"])
            for kind in expected[sid]:
                self.assertIn(kind, d["blocked_by"], f"{sid}: direct should hit {kind}")
            self.assertLess(d["min_clearance"], SAFETY_EFF)
        # pass / village: the straight line really crosses the NFZ cylinder
        for sid in ("pass", "village"):
            layout = build_scenario(sid)
            d = assess_direct(
                layout.terrain, layout.all_obstacles(), layout.start, layout.goal,
                safety=SAFETY_EFF,
            )
            self.assertTrue(d["crosses_nfz"], f"{sid}: direct should cross the NFZ")
        # pass: the straight line also hits terrain far below AGL
        pass_layout = build_scenario("pass")
        d = assess_direct(
            pass_layout.terrain, pass_layout.all_obstacles(),
            pass_layout.start, pass_layout.goal, safety=SAFETY_EFF,
        )
        self.assertLess(d["min_terrain_agl"], -10.0)


# --------------------------------------------------------------------------
# 3D missions
# --------------------------------------------------------------------------
class TestScenarioMissions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_scenario.cache_clear()
        cls.res = {sid: _run(sid) for sid in SCENARIO_IDS}

    def test_response_fields_and_scenario_trees(self):
        for sid in SCENARIO_IDS:
            res = self.res[sid]
            layout = build_scenario(sid)
            self.assertEqual(res["planner"], "3d")
            self.assertIn("scenario", res)
            self.assertIn("params", res)
            self.assertIn("direct", res)
            self.assertIn("local", res)
            sc = res["scenario"]
            self.assertEqual(sc["id"], sid)
            self.assertEqual(set(sc), {"id", "name", "focus", "tips", "landmarks", "camera", "color"})
            # the API must return the scenario's real trees, not generate_trees()
            expected_trees = [
                [round(o.x, 1), round(o.z, 1), round(o.ground, 1), round(o.radius, 1), round(o.height, 1)]
                for o in layout.trees
            ]
            self.assertEqual(res["trees"], expected_trees, f"{sid}: /api/plan trees differ from scenario")
            self.assertEqual(len(res["buildings"]), len(layout.buildings))
            params = res["params"]
            self.assertEqual(
                set(params),
                {
                    "seed", "trees", "buildings", "birds", "planner", "safety", "agl",
                    "wind_speed", "wind_dir", "battery_soc", "perception_range", "nfz",
                },
            )
            self.assertEqual(params["trees"], len(layout.trees))
            self.assertEqual(params["buildings"], len(layout.buildings))
            self.assertEqual(params["birds"], layout.birds)
            self.assertEqual(params["planner"], "3d")
            self.assertEqual(params["seed"], layout.seed)
            self.assertEqual(params["safety"], 5.0)
            self.assertEqual(params["agl"], 12.0)
            self.assertEqual(params["perception_range"], 0.0)
            self.assertEqual(params["nfz"], [list(z) for z in layout.nfz_zones])
            self.assertAlmostEqual(params["battery_soc"], layout.battery_soc, places=2)
            self.assertEqual(res["start"], [round(v, 2) for v in layout.start])
            self.assertEqual(res["goal"], [round(v, 2) for v in layout.goal])
            self.assertTrue(res["direct"]["blocked"])
            # timeline / decision sanity shared by every scenario
            self.assertGreater(len(res["timeline"]), 10)
            self.assertGreater(len(res["trajectory"]), 10)
            segs = res["decision"]["segments"]
            self.assertGreaterEqual(len(segs), 2)
            self.assertEqual(segs[0][0], 0.0)
            self.assertAlmostEqual(segs[-1][1], res["metrics"]["flight_time"], delta=0.3)
            self.assertIn("trace", res["search"])
            self.assertGreater(len(res["search"]["trace"]), 0)

    def test_complete_scenarios_are_strictly_safe(self):
        for sid in ("pass", "forest", "village", "birds"):
            res = self.res[sid]
            m = res["metrics"]
            self.assertEqual(res["outcome"], "COMPLETE", f"{sid}: {res['failure_reason']}")
            self.assertEqual(res["action"], "GO")
            self.assertEqual(res["failure_code"], "")
            self.assertEqual(res["outcome_label"], "任务成功")
            self.assertTrue(res["plan"]["success"])
            self.assertTrue(m["success"], f"{sid}: strict success failed")
            self.assertTrue(m["safety_met"])
            self.assertTrue(m["feasible"])
            self.assertGreaterEqual(m["min_clearance"], SAFETY_EFF, f"{sid}: {m['min_clearance']}")
            self.assertAlmostEqual(m["hull_clearance"], m["min_clearance"] - 0.5, places=1)
            self.assertEqual(m["collision_count"], 0)
            self.assertGreater(m["path_length"], 0)
            self.assertGreater(m["flight_time"], 0)
            self.assertTrue(res["dynamic"]["resolved"], f"{sid}: dynamic conflicts not resolved")
            self.assertEqual(res["dynamic"]["events"], [])

    def test_pass_crosses_the_gate_and_climbs(self):
        res = self.res["pass"]
        tr = res["trajectory"]
        gate = build_scenario("pass").landmarks[0]
        self.assertEqual(gate["label"], "垭口")
        best = min(tr, key=lambda p: math.hypot(p[0] - gate["x"], p[2] - gate["z"]))
        self.assertLess(math.hypot(best[0] - gate["x"], best[2] - gate["z"]), 10.0)
        terrain = build_scenario("pass").terrain
        gate_ground = terrain.height_at(gate["x"], gate["z"])
        # crosses the saddle above its ground (3-D height layer), climbs a lot
        self.assertGreater(best[1] - gate_ground, 20.0)
        self.assertGreater(max(p[1] for p in tr), 170.0)
        self.assertGreater(_total_climb(tr), 60.0)
        # direct is blocked; path detours around the NFZ to the gate
        self.assertTrue(res["direct"]["crosses_nfz"])
        self.assertGreater(res["metrics"]["path_length"], res["direct"]["length"] * 1.15)

    def test_forest_follows_corridor_and_uses_clearings(self):
        res = self.res["forest"]
        tr = res["trajectory"]
        terrain = build_scenario("forest").terrain
        self.assertGreater(res["metrics"]["path_length"], res["direct"]["length"] * 1.15)
        # corridor walls: route stays between the north and south forest belts
        for x, y, z in tr:
            if -135.0 <= x <= 135.0:
                self.assertGreaterEqual(z, 145.0, "left the corridor northwards")
                self.assertLessEqual(z, 185.0, "left the corridor southwards")
        # detour north around isolated tree A (-80,166) ...
        north_pts = [z for x, y, z in tr if -95.0 <= x <= -65.0]
        self.assertTrue(north_pts)
        self.assertLessEqual(min(north_pts), 155.0, "did not use the north clearing")
        # ... and south around isolated tree B (42,162)
        south_pts = [z for x, y, z in tr if 28.0 <= x <= 56.0]
        self.assertTrue(south_pts)
        self.assertGreaterEqual(max(south_pts), 174.0, "did not use the south clearing")
        # the direct line hits the isolated tree
        nearest = res["direct"]["min_clearance_obstacle"]
        self.assertEqual(nearest["kind"], "TREE")
        self.assertLess(res["direct"]["min_clearance"], SAFETY_EFF)
        # AGL stays low (terrain following)
        agls = [y - terrain.height_at(x, z) for x, y, z in tr]
        self.assertLess(max(agls), 60.0)

    def test_village_detours_nfz_and_buildings(self):
        res = self.res["village"]
        tr = res["trajectory"]
        layout = build_scenario("village")
        self.assertTrue(res["direct"]["crosses_nfz"])
        self.assertGreater(res["metrics"]["path_length"], res["direct"]["length"] * 1.5)
        self.assertGreaterEqual(len(res["buildings"]), 8)
        nx, nz, nr = layout.nfz_zones[0]
        min_h = min(math.hypot(x - nx, z - nz) - nr for x, y, z in tr)
        self.assertGreaterEqual(min_h, SAFETY_EFF, "trajectory penetrates the NFZ safety margin")
        # the route goes north of the NFZ (z < 135 while crossing x in [-10, 50])
        north_band = [z for x, y, z in tr if -10.0 <= x <= 50.0]
        self.assertTrue(north_band)
        self.assertLess(min(north_band), 140.0)
        # ... then passes the village on its north edge (z <= 165 over x 80..140)
        village_band = [z for x, y, z in tr if 80.0 <= x <= 140.0]
        self.assertTrue(village_band)
        self.assertLessEqual(min(village_band), 165.0)
        self.assertGreaterEqual(max(village_band), 140.0)
        # and climbs above the valley to clear the buildings
        self.assertGreater(max(p[1] for p in tr), 160.0)

    def test_birds_real_hover_windows(self):
        res = self.res["birds"]
        self.assertEqual(res["outcome"], "COMPLETE")
        self.assertEqual(res["bird_count"], 4)
        self.assertEqual(len(res["birds"]), 4)
        dyn = res["dynamic"]
        hovers = dyn["hover_log"]
        self.assertTrue(2 <= len(hovers) <= 4, f"expected 2-4 real hovers, got {len(hovers)}")
        self.assertTrue(dyn["resolved"])
        self.assertEqual(dyn["unresolved"], False)
        # every hover is a real 6 s wait; real static windows match the log
        wins = _hover_windows(res["timeline"])
        self.assertEqual(len(wins), len(hovers), f"windows {wins} vs log {hovers}")
        for h in hovers:
            self.assertEqual(h["duration"], 6.0)
            self.assertEqual(h["reason"], "bird intercept")
        for t0, t1, dur in wins:
            self.assertAlmostEqual(dur, 6.0, delta=0.05)
            self.assertGreater(t0, 0.0)
            self.assertLess(t1, res["metrics"]["flight_time"])
        total_hover = sum(w[2] for w in wins)
        self.assertAlmostEqual(total_hover, 6.0 * len(hovers), delta=0.2)
        # hovering only shifts the timeline: geometric path is unchanged
        self.assertAlmostEqual(res["profile"]["hover_time"], total_hover, delta=0.2)
        # every bird's closest approach stays outside the safety threshold
        for b in dyn["birds"]:
            self.assertGreaterEqual(b["min_distance"], SAFETY_EFF, f"bird {b}")
        self.assertGreaterEqual(dyn["min_distance"], SAFETY_EFF)
        self.assertEqual(dyn["events"], [])

    def test_stress_returns_for_battery_with_plan_intact(self):
        res = self.res["stress"]
        m = res["metrics"]
        self.assertEqual(res["outcome"], "RETURN")
        self.assertEqual(res["action"], "RTH")
        self.assertEqual(res["failure_code"], "BATTERY")
        self.assertEqual(res["outcome_label"], "中止任务并返航")
        self.assertIn("电量不足", res["failure_reason"])
        self.assertIn("保护动作", res["failure_reason"])
        self.assertTrue(res["plan"]["success"], "battery RTH must still keep the plan")
        self.assertGreater(len(res["search"]["order"]), 0)
        self.assertGreater(len(res["search"]["trace"]), 0)
        self.assertGreater(len(res["trajectory"]), 10)
        self.assertTrue(m["success"], "3D path itself should still be strictly safe")
        self.assertGreaterEqual(m["min_clearance"], SAFETY_EFF)
        self.assertFalse(m["battery_ok"])
        self.assertFalse(m["feasible"])
        self.assertLess(m["battery_pct"], 25.0)
        self.assertFalse(m["wind_infeasible"])
        # the only failure is the battery: dynamic + dynamics are fine
        self.assertTrue(res["dynamic"]["resolved"])
        self.assertEqual(res["dynamic"]["events"], [])
        self.assertTrue(m["dynamic_ok"])
        # stress: dense forest + hamlets + birds + NFZ are all present
        self.assertGreaterEqual(len(res["trees"]), 280)
        self.assertGreaterEqual(len(res["buildings"]), 6)
        self.assertEqual(res["bird_count"], 4)
        self.assertEqual(len(res["nfz"]), 1)

    def test_scenario_mission_is_deterministic(self):
        a = _run("forest")
        b = _run("forest")
        self.assertEqual(a["trees"], b["trees"])
        self.assertEqual(a["start"], b["start"])
        self.assertEqual(a["trajectory"], b["trajectory"])
        self.assertEqual(a["timeline"], b["timeline"])
        for key in ("path_length", "flight_time", "min_clearance", "energy", "battery_pct"):
            self.assertEqual(a["metrics"][key], b["metrics"][key], key)
        self.assertEqual(a["outcome"], b["outcome"])
        self.assertEqual(a["dynamic"]["hover_log"], b["dynamic"]["hover_log"])


# --------------------------------------------------------------------------
# default free scene + planner comparison
# --------------------------------------------------------------------------
class TestFreeScene(unittest.TestCase):
    def test_default_scene_is_unchanged(self):
        res = plan(PlanRequest())
        m = res["metrics"]
        # historical default values (seed 20261210, 260 trees, 8 buildings, 4 birds, 2 NFZ)
        self.assertEqual(res["outcome"], "COMPLETE")
        self.assertEqual(res["failure_code"], "")
        self.assertEqual(res["planner"], "3d")
        self.assertEqual(res["seed"], 20261210)
        self.assertEqual(len(res["trees"]), 260)
        self.assertEqual(res["building_count"], 8)
        self.assertEqual(len(res["nfz"]), 2)
        self.assertEqual(res["bird_count"], 4)
        self.assertEqual(res["start"], [-123.62, -123.62])
        self.assertEqual(res["goal"], [125.63, 105.53])
        self.assertEqual(m["path_length"], 588.35)
        self.assertEqual(m["flight_time"], 121.78)
        self.assertEqual(m["min_clearance"], 9.19)
        self.assertEqual(res["plan"]["expanded"], 12358)
        self.assertEqual(len(res["dynamic"]["hover_log"]), 3)
        self.assertTrue(m["success"])
        self.assertTrue(m["feasible"])
        # scenario-only fields are not emitted for the free scene
        for key in ("scenario", "params", "direct"):
            self.assertNotIn(key, res)
        # additive comparison fields are present
        self.assertIn("local", res)
        self.assertEqual(res["local"]["status"], "arrived")

    def test_free_scene_same_layout_across_planners(self):
        kw = dict(trees=85, buildings=4, birds=0, safety=5.0, agl=12.0)
        r3 = plan(PlanRequest(planner="3d", **kw))
        r25 = plan(PlanRequest(planner="2.5d", **kw))
        rapf = plan(PlanRequest(planner="apf", **kw))
        for r in (r3, r25, rapf):
            self.assertIn("local", r)
            self.assertNotIn("scenario", r)
            self.assertNotIn("params", r)
        self.assertEqual(r3["trees"], r25["trees"])
        self.assertEqual(r3["trees"], rapf["trees"])
        self.assertEqual(r3["start"], r25["start"])
        self.assertEqual(r3["start"], rapf["start"])
        self.assertEqual(r3["goal"], r25["goal"])
        self.assertEqual(r3["goal"], rapf["goal"])
        self.assertEqual(r3["nfz"], r25["nfz"])
        self.assertEqual(r3["nfz"], rapf["nfz"])
        self.assertEqual(r25["planner"], "2.5d")
        self.assertEqual(r25["local"]["lookahead"], 4)  # legacy default kept for free scenes
        # pure APF response is compatible with the plan response
        self.assertEqual(rapf["planner"], "apf")
        self.assertEqual(rapf["search"]["mode"], "apf")
        self.assertEqual(rapf["plan"]["guide"], "straight")
        self.assertIsInstance(rapf["plan"]["success"], bool)
        self.assertEqual(rapf["local"]["arrived"], rapf["plan"]["success"])
        self.assertGreater(len(rapf["path"]), 2)
        self.assertGreater(len(rapf["trajectory"]), 2)
        self.assertIn(rapf["outcome"], ("COMPLETE", "RETURN", "HOVER", "ABORT"))
        if not rapf["plan"]["success"]:
            self.assertEqual(rapf["outcome"], "RETURN")
            self.assertEqual(rapf["failure_code"], "NO_SOLUTION")
            self.assertIn("纯 APF", rapf["failure_reason"])
            self.assertIsNotNone(rapf["metrics"]["min_clearance"])
            self.assertIsNotNone(rapf["metrics"]["path_length"])


class TestPlannerComparison(unittest.TestCase):
    def test_25d_uses_same_scene_and_reaches(self):
        for sid in ("pass", "village", "stress"):
            r3 = _run(sid)
            r25 = _run(sid, planner="2.5d")
            self.assertEqual(_layout_sig(r3), _layout_sig(r25), f"{sid}: 2.5D layout differs")
            self.assertEqual(r25["planner"], "2.5d")
            self.assertEqual(r25["params"]["planner"], "2.5d")
            self.assertEqual(r25["search"]["mode"], "2.5d")
            self.assertGreater(len(r25["search"]["order"]), 0)
            self.assertGreater(len(r25["search"]["trace"]), 0)
            self.assertEqual(r25["local"]["status"], "arrived")
            self.assertTrue(r25["local"]["arrived"])
            self.assertEqual(r25["local"]["lookahead"], 2)  # scenario comparison default
            self.assertGreater(r25["metrics"]["path_length"], 0)
            self.assertGreaterEqual(r25["metrics"]["min_clearance"], SAFETY_EFF)
            if sid == "stress":
                self.assertEqual(r25["outcome"], "RETURN")
                self.assertEqual(r25["failure_code"], "BATTERY")
                self.assertTrue(r25["metrics"]["success"])
            else:
                self.assertEqual(r25["outcome"], "COMPLETE", f"{sid}: {r25['failure_reason']}")
                self.assertTrue(r25["metrics"]["success"])
                self.assertTrue(r25["metrics"]["feasible"])
            # 2.5D is a weaker baseline: noisier route / tighter clearance
            self.assertGreater(r25["metrics"]["path_length"], r3["metrics"]["path_length"] * 1.02)

    def test_25d_default_lookahead_is_reproducible(self):
        """With the historical lookahead=4 the APF tracker locks onto a skipped
        waypoint and times out (local status), even though the global 2.5D A*
        path is valid.  The knob lets the comparison reproduce the legacy run."""
        r3 = _run("pass")
        r25 = _run("pass", planner="2.5d", local_lookahead=4)
        self.assertEqual(_layout_sig(r3), _layout_sig(r25))
        self.assertEqual(r25["local"]["lookahead"], 4)
        self.assertEqual(r25["local"]["status"], "timeout")
        self.assertFalse(r25["local"]["arrived"])
        self.assertTrue(r25["plan"]["success"])  # global A* still found a path
        self.assertIn(r25["outcome"], ("RETURN", "HOVER"))
        self.assertGreater(r25["metrics"]["path_length"], 1000.0)

    def test_pure_apf_on_scenario_is_honest_partial(self):
        r3 = _run("forest")
        rapf = _run("forest", planner="apf")
        self.assertEqual(_layout_sig(r3), _layout_sig(rapf))
        self.assertEqual(rapf["planner"], "apf")
        self.assertEqual(rapf["params"]["planner"], "apf")
        self.assertEqual(rapf["scenario"]["id"], "forest")
        self.assertEqual(rapf["search"], {"mode": "apf", "order": [], "trace": []})
        self.assertEqual(rapf["plan"]["guide"], "straight")
        self.assertFalse(rapf["plan"]["success"])
        self.assertFalse(rapf["local"]["arrived"])
        self.assertEqual(rapf["local"]["status"], "timeout")
        self.assertEqual(rapf["outcome"], "RETURN")
        self.assertEqual(rapf["action"], "RTH")
        self.assertEqual(rapf["failure_code"], "NO_SOLUTION")
        self.assertIn("纯 APF", rapf["failure_reason"])
        self.assertIn("未到达终点", rapf["failure_reason"])
        self.assertIn("保护动作", rapf["failure_reason"])
        # partial trajectory + real metrics are returned (not nulled/fabricated)
        self.assertGreater(len(rapf["path"]), 10)
        self.assertGreater(len(rapf["trajectory"]), 10)
        self.assertGreater(rapf["metrics"]["path_length"], 100.0)
        self.assertIsNotNone(rapf["metrics"]["min_clearance"])
        self.assertFalse(rapf["metrics"]["success"])
        self.assertFalse(rapf["metrics"]["feasible"])
        # the failed local run is not polluted with hover windows / birds
        self.assertEqual(rapf["birds"], [])
        self.assertEqual(rapf["dynamic"]["hover_log"], [])
        self.assertGreater(rapf["bird_count"], 0)  # configured count is preserved
        self.assertEqual(rapf["decision"]["action"], "RTH")
        self.assertIn("纯 APF", rapf["decision"]["reason"])


# --------------------------------------------------------------------------
# scenario overrides / ablations
# --------------------------------------------------------------------------
class TestScenarioOverrides(unittest.TestCase):
    def test_stale_form_fields_are_ignored(self):
        stale = dict(
            seed=1, trees=999, buildings=50, birds=4, safety=8.0, agl=30.0,
            battery_soc=1.0, perception_range=80.0,
            nfz=[[0, 40, 30], [60, -70, 26]], start=[-100, -100], goal=[100, 100],
        )
        for sid in ("pass", "stress"):
            base = _run(sid)
            r = _run(sid, **stale)
            self.assertEqual(_layout_sig(base), _layout_sig(r), f"{sid}: stale fields changed the scene")
            self.assertEqual(r["params"], base["params"], f"{sid}: stale fields leaked into params")
            self.assertEqual(r["outcome"], base["outcome"])
            if sid == "stress":
                self.assertEqual(r["failure_code"], "BATTERY")
                self.assertAlmostEqual(r["params"]["battery_soc"], 0.2, places=2)
            else:
                self.assertEqual(r["outcome"], "COMPLETE")

    def test_no_dynamic_ablation(self):
        base = _run("birds")
        self.assertGreaterEqual(len(base["dynamic"]["hover_log"]), 2)
        sig = _layout_sig(base)
        no_birds = _run("birds", birds=0)
        self.assertEqual(_layout_sig(no_birds), sig)
        self.assertEqual(no_birds["params"]["birds"], 0)
        self.assertEqual(no_birds["bird_count"], 0)
        self.assertEqual(no_birds["birds"], [])
        self.assertEqual(no_birds["dynamic"]["hover_log"], [])
        self.assertEqual(no_birds["outcome"], "COMPLETE")
        self.assertLess(no_birds["metrics"]["flight_time"], base["metrics"]["flight_time"])
        no_dyn = _run("birds", use_dynamics=False)
        self.assertEqual(_layout_sig(no_dyn), sig)
        self.assertEqual(no_dyn["params"]["birds"], 0)
        self.assertEqual(no_dyn["bird_count"], 0)
        self.assertFalse(no_dyn["realism"]["dynamics"])
        self.assertEqual(no_dyn["dynamic"]["hover_log"], [])
        self.assertEqual(no_dyn["outcome"], "COMPLETE")
        self.assertLess(no_dyn["metrics"]["flight_time"], base["metrics"]["flight_time"])
        # explicit non-zero birds does not override the level's own bird count
        r = _run("birds", birds=2)
        self.assertEqual(_layout_sig(r), sig)
        self.assertEqual(r["bird_count"], 4)
        self.assertEqual(r["params"]["birds"], 4)

    def test_nfz_ablation(self):
        base = _run("village")
        self.assertEqual(len(base["nfz"]), 1)
        sig = _layout_sig(base)
        for kw in (dict(use_nfz=False), dict(nfz=[])):
            r = _run("village", **kw)
            # removing the NFZ must not move anything else in the scene
            self.assertEqual(r["trees"], base["trees"])
            self.assertEqual(r["buildings"], base["buildings"])
            self.assertEqual(r["start"], base["start"])
            self.assertEqual(r["goal"], base["goal"])
            self.assertEqual(r["terrain"], base["terrain"])
            self.assertEqual(r["nfz"], [])
            self.assertEqual(r["params"]["nfz"], [])
            self.assertEqual(r["outcome"], "COMPLETE")
            self.assertTrue(r["metrics"]["success"])
            self.assertLess(r["metrics"]["path_length"], base["metrics"]["path_length"])
        # stress keeps its battery failure with or without the NFZ
        stress = _run("stress", nfz=[])
        self.assertEqual(stress["outcome"], "RETURN")
        self.assertEqual(stress["failure_code"], "BATTERY")
        self.assertEqual(stress["nfz"], [])
        self.assertEqual(stress["params"]["nfz"], [])

    def test_wind_and_takeoff_ablations(self):
        base = _run("pass")
        sig = _layout_sig(base)
        r_w0 = _run("pass", wind_speed=0.0)
        self.assertEqual(_layout_sig(r_w0), sig)
        self.assertEqual(r_w0["params"]["wind_speed"], 0.0)
        self.assertEqual(r_w0["metrics"]["wind_max"], 0.0)
        self.assertEqual(r_w0["outcome"], "COMPLETE")
        r_woff = _run("pass", use_wind=False)
        self.assertEqual(_layout_sig(r_woff), sig)
        self.assertEqual(r_woff["params"]["wind_speed"], 0.0)
        self.assertFalse(r_woff["realism"]["wind"])
        self.assertEqual(r_woff["metrics"]["wind_max"], 0.0)
        self.assertEqual(r_woff["outcome"], "COMPLETE")
        r_notakeoff = _run("pass", use_takeoff=False)
        self.assertEqual(_layout_sig(r_notakeoff), sig)
        self.assertFalse(r_notakeoff["realism"]["takeoff_landing"])
        self.assertEqual(r_notakeoff["outcome"], "COMPLETE")
        self.assertLess(r_notakeoff["metrics"]["path_length"], base["metrics"]["path_length"])
        self.assertEqual(r_notakeoff["params"], base["params"])

    def test_invalid_requests(self):
        with self.assertRaises(HTTPException) as ctx:
            _run("does-not-exist")
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("未知场景", ctx.exception.detail)
        with self.assertRaises(HTTPException) as ctx:
            _run("")
        self.assertEqual(ctx.exception.status_code, 400)
        with self.assertRaises(HTTPException) as ctx:
            _run("pass", planner="rrt")
        self.assertEqual(ctx.exception.status_code, 400)
        with self.assertRaises(HTTPException) as ctx:
            _run("pass", nfz=[[1, 2]])
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()