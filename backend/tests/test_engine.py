# -*- coding: utf-8 -*-
"""M1 unit tests (stdlib unittest; run from backend/)."""

import unittest

import numpy as np

from app.engine.metrics import compute_metrics
from app.engine.obstacles import Obstacle, generate_trees
from app.engine.plan3d import astar3d
from app.engine.simulator import run_mission
from app.engine.terrain import Terrain, TerrainConfig
from app.engine.trajectory import chaikin, time_parameterize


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


if __name__ == "__main__":
    unittest.main()