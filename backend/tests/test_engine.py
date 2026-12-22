# -*- coding: utf-8 -*-
"""M1 unit tests (stdlib unittest; run from backend/)."""

import unittest

import numpy as np

from app.engine.metrics import compute_metrics
from app.engine.obstacles import Obstacle, generate_trees
from app.engine.plan3d import astar3d
from app.engine.simulator import run_mission
from app.engine.terrain import Terrain, TerrainConfig
from app.engine.trajectory import chaikin, dynamic_timing, time_parameterize
from app.engine.vehicle import VehicleConfig
from app.engine.wind import WindConfig, wind_at


class TestTerrain(unittest.TestCase):
    def test_reproducible_with_same_seed(self):
        a = Terrain(TerrainConfig(seed=123))
        b = Terrain(TerrainConfig(seed=123))
        np.testing.assert_allclose(a.heights, b.heights)

    def test_different_seed_differs(self):
        a = Terrain(TerrainConfig(seed=1))
        b = Terrain(TerrainConfig(seed=2))
        self.assertFalse(np.allclose(a.heights, b.heights))

    def test_height_lookup(self):
        t = Terrain()
        h = t.height_at(0.0, 0.0)
        self.assertGreaterEqual(h, 0.0)


class TestObstacles(unittest.TestCase):
    def test_tree_generation_deterministic(self):
        t = Terrain(TerrainConfig(seed=7))
        a = generate_trees(t, 40, seed=3)
        b = generate_trees(t, 40, seed=3)
        self.assertEqual([(o.x, o.z) for o in a], [(o.x, o.z) for o in b])


class TestMission(unittest.TestCase):
    def test_end_to_end(self):
        res = run_mission(seed=20261210, n_trees=85)
        self.assertTrue(res["plan"]["success"])
        self.assertEqual(res["local"]["status"], "arrived")
        self.assertTrue(res["metrics"]["success"])
        self.assertGreaterEqual(res["metrics"]["min_clearance"], 5.0)
        self.assertEqual(res["metrics"]["collision_count"], 0)

    def test_decision_segments_follow_flight_time(self):
        """Decision beats must use the real timeline clock, not a fixed 0.8 s grid."""
        res = run_mission(seed=20261210, n_trees=260, n_birds=4)
        segs = res["decision"]["segments"]
        flight = res["metrics"]["flight_time"]
        self.assertGreaterEqual(len(segs), 2)
        self.assertEqual(segs[0][0], 0.0)
        self.assertAlmostEqual(segs[-1][1], flight, delta=0.3)
        for a, b in zip(segs, segs[1:]):
            self.assertAlmostEqual(a[1], b[0], delta=1e-6)

    def test_strict_success_definition(self):
        """Arriving while below the safety distance must NOT count as success."""
        obs = [Obstacle("TREE", 5.0, 0.0, 0.0, 3.5, 20.0)]
        traj = [(0.0, 12.0, 0.0), (5.0, 12.0, 0.0), (10.0, 12.0, 0.0)]
        m = compute_metrics(traj, obs, safety=5.0, obstacle_radius=3.5, arrived=True)
        self.assertLess(m.min_clearance, 5.0)
        self.assertFalse(m.safety_met)
        self.assertFalse(m.success)


class TestTrajectory(unittest.TestCase):
    def test_chaikin_keeps_endpoints(self):
        pts = [(0.0, 0.0, 0.0), (10.0, 0.0, 0.0), (10.0, 10.0, 0.0)]
        out = chaikin(pts, 1)
        self.assertEqual(out[0], pts[0])
        self.assertEqual(out[-1], pts[-1])
        self.assertGreater(len(out), len(pts))

    def test_time_parameterize(self):
        pts = [(0.0, 0.0, 0.0), (6.0, 0.0, 0.0), (12.0, 0.0, 0.0)]
        timed = time_parameterize(pts, 6.0)
        self.assertEqual(timed[0][3], 0.0)
        self.assertAlmostEqual(timed[-1][3], 2.0, places=5)
        ts = [t[3] for t in timed]
        self.assertEqual(ts, sorted(ts))


class TestPlan3D(unittest.TestCase):
    def test_3d_plan_succeeds(self):
        terrain = Terrain(TerrainConfig(seed=20261210))
        trees = generate_trees(terrain, 85, seed=20261210)
        from app.engine.obstacles import distance_field, surface_distance
        from app.engine.simulator import pick_endpoints

        dist = distance_field(terrain, trees)
        surf = surface_distance(dist, 3.5)
        start, goal = pick_endpoints(terrain, surf, 5.0)
        r = astar3d(terrain, trees, start, goal)
        self.assertTrue(r.success)
        self.assertGreater(r.expanded, 0)


class TestReality(unittest.TestCase):
    def test_dynamic_timing_respects_limits(self):
        pts = [(0.0, 0.0, 0.0), (6.0, 0.0, 0.0), (12.0, 2.0, 0.0), (18.0, 2.0, 0.0), (24.0, 2.0, 6.0)]
        v = VehicleConfig(cruise_speed=10.0)
        timed, info = dynamic_timing(pts, v)
        self.assertEqual(len(timed), len(pts))
        self.assertTrue(all(b[3] >= a[3] for a, b in zip(timed, timed[1:])))
        self.assertLessEqual(info["max_speed"], v.max_speed + 1e-6)
        self.assertLessEqual(info["max_lat_accel"], v.max_lat_accel + 1e-6)
        self.assertLessEqual(info["max_climb"], v.max_climb_rate + 1e-6)
        self.assertGreater(info["energy_wh"], 0.0)

    def test_wind_nonzero_with_terrain(self):
        t = Terrain(TerrainConfig(seed=5))
        cfg = WindConfig(speed=5.0, updraft_gain=0.5)
        x, z = 60.0, -40.0
        y = t.height_at(x, z) + 10.0
        w = wind_at(t, cfg, x, z, y)
        self.assertGreater(abs(w[0]) + abs(w[1]) + abs(w[2]), 0.1)

    def test_mission_reports_reality(self):
        r = run_mission(seed=20261210, n_birds=0)
        self.assertTrue(r["plan"]["success"])
        m = r["metrics"]
        for k in ("energy", "battery_pct", "max_speed", "max_lat_accel", "wind_max", "min_clearance", "hull_clearance"):
            self.assertIn(k, m)
        self.assertTrue(m["feasible"])
        self.assertGreater(m["flight_time"], 0)
        self.assertAlmostEqual(m["hull_clearance"], m["min_clearance"] - r["vehicle"]["radius"], places=2)
        t = Terrain(TerrainConfig(seed=20261210))
        first = r["trajectory"][0]
        last = r["trajectory"][-1]
        self.assertLess(first[1] - t.height_at(first[0], first[2]), 1.5)
        self.assertLess(last[1] - t.height_at(last[0], last[2]), 1.5)

    def test_low_battery_marks_infeasible(self):
        r = run_mission(seed=20261210, n_birds=0, battery_soc=0.2)
        self.assertTrue(r["plan"]["success"])
        self.assertFalse(r["metrics"]["battery_ok"])
        self.assertFalse(r["metrics"]["feasible"])
        self.assertEqual(r["outcome"], "RETURN")
        self.assertEqual(r["action"], "RTH")
        self.assertEqual(r["failure_code"], "BATTERY")
        self.assertIn("电量不足", r["failure_reason"])

    def test_nfz_and_no_solution_return(self):
        r = run_mission(seed=20261210, n_birds=0)
        self.assertEqual(len(r["nfz"]), 2)

        # start point inside a no-fly zone -> planner reports no solution -> RETURN
        rn = run_mission(seed=20261210, n_birds=0, start=(0.0, 40.0), goal=(125.0, 105.0))
        self.assertFalse(rn["plan"]["success"])
        self.assertEqual(rn["outcome"], "RETURN")
        self.assertEqual(rn["decision"]["segments"][0][:3], [0, 0, "RETURN"])
        self.assertEqual(rn["failure_code"], "NO_SOLUTION")
        self.assertIn("无路径", rn["failure_reason"])
        self.assertIn("保护动作", rn["failure_reason"])
        self.assertIsNone(rn["metrics"]["min_clearance"])
        self.assertIsNone(rn["metrics"]["path_length"])
        self.assertIsNone(rn["dynamic"])

    def test_custom_nfz_and_search_sample(self):
        r = run_mission(seed=20261210, n_birds=0, nfz_zones=[])
        self.assertEqual(r["nfz"], [])
        self.assertTrue(r["plan"]["success"])
        self.assertEqual(r["search"]["mode"], "3d")
        self.assertTrue(len(r["search"]["order"]) > 0)
        self.assertIn("trace", r["search"])
        self.assertEqual(len(r["search"]["trace"]), len(r["search"]["order"]))
        self.assertEqual(len(r["search"]["trace"][0]), 6)
        self.assertGreater(r["search"]["expanded"], 0)
        self.assertGreaterEqual(r["search"]["open_peak"], 1)
        self.assertEqual(r["outcome_label"], "任务成功")
        self.assertEqual(r["action_label"], "继续执行")
        self.assertIn("bird_count", r)

    def test_25d_search_trace(self):
        r = run_mission(seed=20261210, n_trees=85, n_birds=0, planner="2.5d")
        self.assertEqual(r["search"]["mode"], "2.5d")
        self.assertTrue(len(r["search"]["trace"]) > 0)
        self.assertEqual(len(r["search"]["trace"][0]), 6)
        self.assertGreater(r["search"]["expanded"], 0)

    def test_perception_failure_reason(self):
        r = run_mission(seed=20261210, n_birds=0, perception_range=10.0)
        self.assertEqual(r["outcome"], "RETURN")
        self.assertEqual(r["failure_code"], "PERCEPTION")
        self.assertIn("感知半径", r["failure_reason"])

    def test_perception_limited_replanning(self):
        r = run_mission(seed=20261210, n_birds=0, perception_range=80.0)
        self.assertTrue(r["plan"]["success"])
        self.assertGreaterEqual(r["local"]["replans"], 1)
        self.assertTrue(r["metrics"]["success"])


if __name__ == "__main__":
    unittest.main()