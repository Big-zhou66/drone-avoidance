// Synthetic regression tests for the replay bird motion planner.
// Run with:  node --test src/replay/birdMotion.test.js

import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBirdMotion, verifyBirdMotion, resolveHoverWindows } from './birdMotion.js'

// ---------------------------------------------------------------------------
// synthetic scene builders
// ---------------------------------------------------------------------------

const EXTENT = 100
const GRID_N = 40

function terrainHeight(x, z) {
  return 5 + 6 * Math.exp(-((x - 40) ** 2 + (z - 40) ** 2) / 800) + 4 * Math.exp(-((x - 10) ** 2 + (z - 85) ** 2) / 500)
}

function makeTerrain() {
  const heights = []
  for (let i = 0; i < GRID_N; i++) {
    const row = []
    for (let j = 0; j < GRID_N; j++) {
      const x = -EXTENT + (2 * EXTENT * i) / (GRID_N - 1)
      const z = -EXTENT + (2 * EXTENT * j) / (GRID_N - 1)
      row.push(Number(terrainHeight(x, z).toFixed(1)))
    }
    heights.push(row)
  }
  return { size: GRID_N, extent: EXTENT, heights }
}

// Drone: take-off at (0,0), cruise to (30,20,0), hold at (30,20,0) during
// [6, 12], cruise to (60,20,0), land.  Hover window is a duplicated timeline
// point exactly as the backend produces it.
function makeTimeline({ holdStart = 6, holdEnd = 12, holdX = 30, holdZ = 0 } = {}) {
  return [
    [0, 0, 0, 0],
    [0, 20, 0, 1],
    [holdX, 20, holdZ, holdStart],
    [holdX, 20, holdZ, holdEnd],
    [60, 20, 0, 18],
    [60, 2, 0, 21],
  ]
}

function baseScene() {
  const terrain = makeTerrain()
  return {
    terrain,
    trees: [
      // [x, z, ground, radius, height]  -> top = ground + height
      [55, 40, 8, 6, 20], // tree on the lift bird's path (top 28)
      [20, 25, 6, 5, 10], // small tree near the approach corridor (top 16)
    ],
    buildings: [[42, 40, 8, 8, 16]], // top 24 on the lift bird's path
    birds: [
      // hover bird: nominal straight line towards the hold point
      { id: 1, spawn_t: 3.5, x0: 10, y0: 18, z0: 20, vx: 2.0, vy: 0, vz: 0, radius: 0.5 },
      // two straight-line birds whose nominal lines pass 3 m apart at (30, 15, 10);
      // avoidance must open that to >= 3.2 m (+ target margin) smoothly
      { id: 2, spawn_t: 0.5, x0: 10, y0: 15, z0: 10, vx: 3.0, vy: 0, vz: 0, radius: 0.5 },
      { id: 3, spawn_t: 0.5, x0: 27, y0: 15, z0: -10, vx: 0, vy: 0, vz: 3.0, radius: 0.5 },
      // canopy / building / hill crossing bird (slow, heading west at z=40)
      { id: 4, spawn_t: 0.2, x0: 80, y0: 12, z0: 40, vx: -3.0, vy: 0, vz: 0, radius: 0.5 },
    ],
    timeline: makeTimeline(),
    dynamic: { hover_log: [{ bird_id: 1, t_hover: 6, duration: 6, reason: 'bird intercept' }] },
  }
}

// ---------------------------------------------------------------------------
// 1. hover window resolution (timeline plateaus, not raw insertion times)
// ---------------------------------------------------------------------------

test('resolveHoverWindows pairs real hold plateaus with shifted raw hover_log', () => {
  // raw log says 6 s but the real hold is 8-14 s (a later pause got inserted
  // before it, shifting the plateau).  Sorted pairing must still pick 8-14.
  const result = {
    timeline: makeTimeline({ holdStart: 8, holdEnd: 14 }),
    dynamic: { hover_log: [{ bird_id: 1, t_hover: 6, duration: 6, reason: 'bird intercept' }] },
  }
  const resolved = resolveHoverWindows(result)
  assert.equal(resolved.hovers.length, 1)
  const h = resolved.hovers[0]
  assert.equal(h.birdId, 1)
  assert.equal(h.t0, 8)
  assert.equal(h.t1, 14)
  assert.equal(h.tRaw, 6)
  assert.equal(h.source, 'timeline')
})

test('resolveHoverWindows falls back to raw log time when no plateau matches', () => {
  const result = {
    timeline: [
      [0, 0, 0, 0],
      [0, 20, 0, 1],
      [30, 20, 0, 6],
      [60, 20, 0, 12],
    ],
    dynamic: { hover_log: [{ bird_id: 2, t_hover: 4, duration: 6 }] },
  }
  const resolved = resolveHoverWindows(result)
  assert.equal(resolved.hovers.length, 1)
  assert.equal(resolved.hovers[0].t0, 4)
  assert.equal(resolved.hovers[0].source, 'log')
})

test('resolveHoverWindows pairs multiple holds sorted (default-like shift)', () => {
  // three holds in the final timeline at 10, 18, 28; raw logs inserted in a
  // different order with earlier t_hover values.
  const timeline = [
    [0, 0, 0, 0],
    [0, 20, 0, 1],
    [28, 20, 0, 7],
    [30, 20, 0, 10],
    [30, 20, 0, 16],
    [40, 20, 0, 18],
    [40, 20, 0, 24],
    [50, 20, 0, 28],
    [50, 20, 0, 34],
    [60, 20, 0, 36],
  ]
  const result = {
    timeline,
    dynamic: {
      hover_log: [
        { bird_id: 4, t_hover: 16.5, duration: 6 },
        { bird_id: 2, t_hover: 9.5, duration: 6 },
        { bird_id: 1, t_hover: 5.5, duration: 6 },
      ],
    },
  }
  const resolved = resolveHoverWindows(result)
  assert.deepEqual(resolved.hovers.map((h) => [h.birdId, h.t0, h.t1]), [
    [1, 10, 16],
    [2, 18, 24],
    [4, 28, 34],
  ])
})

// ---------------------------------------------------------------------------
// 2. default synthetic scene: hover rendezvous + non-hover avoidance
// ---------------------------------------------------------------------------

test('synthetic scene: zero safety violations, hover pass 7-9 m in the real window', () => {
  const result = baseScene()
  const motion = buildBirdMotion({ result })
  const report = verifyBirdMotion(motion, undefined, { step: 0.1 })
  assert.equal(report.ok, true, `violations: ${JSON.stringify(report.violations.slice(0, 5))}`)
  assert.equal(report.violationCount, 0)

  // real hover window 6-12 s (raw log was 6 s too, unshifted here)
  assert.equal(motion.hovers.length, 1)
  assert.equal(motion.hovers[0].t0, 6)
  assert.equal(motion.hovers[0].t1, 12)
  assert.equal(report.hover.windows[0].ok, true)
  const hp = report.hover.windows[0]
  assert.ok(hp.minDistance >= 7.0 && hp.minDistance <= 9.0, `hover pass ${hp.minDistance} m`)
  assert.ok(hp.passDistance >= 7.0 && hp.passDistance <= 9.0)
  // the pass happens near 0.55 * duration (36.5 / 48.5 / 79.5 in the default seed)
  assert.ok(Math.abs(hp.passTime - 9.3) < 0.05)

  // all hard margins are positive with slack
  assert.ok(report.margins.terrain.min >= 4.5)
  assert.ok(report.margins.tree.min >= 0)
  assert.ok(report.margins.building.min >= 0)
  assert.ok(report.margins.drone.min >= 6.2)
  assert.ok(report.margins.birdBird.min >= 3.2)
  assert.ok(report.margins.speed.max <= 12)
  assert.ok(report.margins.accel.max <= 25)

  // hover bird spawns safely and is advanced by at most ~10 s
  const spawnT = motion.spawnTime(1)
  assert.ok(spawnT <= 3.5, 'visual spawn may only move earlier than nominal')
  assert.ok(3.5 - spawnT <= 10.0, 'spawn advance capped at ~10 s')
  const sp = motion.spawnPosition(1)
  const d = motion.env.droneAt(spawnT)
  assert.ok(sp.y - motion.env.terrainAt(sp.x, sp.z) >= 4.5)
  assert.ok(Math.hypot(sp.x - d.x, sp.y - d.y, sp.z - d.z) >= 6.2)

  // non-hover birds fly straight in x/z, lift over canopy/building and stay
  // clear of each other (their nominal lines cross at 30,15,10)
  const b2Start = motion.at(1).find((b) => b.id === 2)
  const b2Later = motion.at(10).find((b) => b.id === 2)
  assert.ok(b2Start && b2Later)
  // x/z follow the nominal straight line (lift only changes y)
  const ell = 10 - 1
  assert.ok(Math.abs((b2Later.x - b2Start.x) - 3.0 * ell) < 0.08)
  assert.ok(Math.abs(b2Later.z - b2Start.z) < 1e-3)
  assert.ok(report.margins.birdBird.min >= 3.2)

  // the lift bird climbs above the tree/building tops on its path
  const b4AtTree = motion.at(4.6).find((b) => b.id === 4)
  assert.ok(b4AtTree, 'lift bird visible near the tree')
  assert.ok(b4AtTree.y >= 8 + 20 + 2.2 - 0.4, `lift bird y=${b4AtTree.y}`)
})

test('hover bird is invisible before its visual spawn and visible at spawn', () => {
  const motion = buildBirdMotion({ result: baseScene() })
  const spawnT = motion.spawnTime(1)
  assert.ok(spawnT > 0)
  assert.equal(motion.at(spawnT - 0.05).some((b) => b.id === 1), false)
  assert.equal(motion.at(spawnT).some((b) => b.id === 1), true)
  const s = motion.at(spawnT).find((b) => b.id === 1)
  const p = motion.spawnPosition(1)
  assert.ok(Math.abs(s.x - p.x) < 1e-6 && Math.abs(s.y - p.y) < 1e-6 && Math.abs(s.z - p.z) < 1e-6)
  // at() is sorted by id and every component is finite
  for (const t of [0.5, 3, 6.1, 9.3, 12.2, 20]) {
    const birds = motion.at(t)
    assert.deepEqual(birds.map((b) => b.id), [...birds.map((b) => b.id)].sort((a, b) => a - b))
    for (const b of birds) {
      for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(Number.isFinite(b[k]))
    }
  }
})

test('hover rendezvous follows the resolved window when hover_log is shifted', () => {
  const result = baseScene()
  // real plateau is 8-14, raw log still says 6
  result.timeline = makeTimeline({ holdStart: 8, holdEnd: 14 })
  result.dynamic.hover_log = [{ bird_id: 1, t_hover: 6, duration: 6 }]
  const motion = buildBirdMotion({ result })
  const report = verifyBirdMotion(motion, undefined, { step: 0.1 })
  assert.equal(report.ok, true, JSON.stringify(report.violations.slice(0, 5)))
  assert.equal(motion.hovers[0].t0, 8)
  assert.equal(motion.hovers[0].t1, 14)
  assert.ok(report.hover.windows[0].minDistance >= 7.0 && report.hover.windows[0].minDistance <= 9.0)
  // check the geometric distance during the real window, independently
  for (let t = 8; t <= 14 + 1e-9; t += 0.25) {
    const b = motion.at(t).find((x) => x.id === 1)
    assert.ok(b, `hover bird visible at ${t}`)
    const d = motion.env.droneAt(t)
    const dist = Math.hypot(b.x - d.x, b.y - d.y, b.z - d.z)
    assert.ok(dist >= 6.2, `too close at ${t}: ${dist.toFixed(2)} m`)
    assert.ok(dist <= 9.5, `too far at ${t}: ${dist.toFixed(2)} m`)
  }
})

// ---------------------------------------------------------------------------
// 3. no-hover / empty edge cases
// ---------------------------------------------------------------------------

test('empty bird list and no hover_log produce a valid empty motion', () => {
  const result = baseScene()
  result.birds = []
  result.dynamic = { hover_log: [] }
  const motion = buildBirdMotion({ result })
  assert.equal(motion.tracks.length, 0)
  assert.equal(motion.spawnPosition(1), null)
  assert.equal(motion.spawnTime(1), null)
  assert.deepEqual(motion.at(5), [])
  assert.equal(motion.hovers.length, 0)
  const report = verifyBirdMotion(motion, undefined, { step: 0.1 })
  assert.equal(report.ok, true)
  assert.equal(report.violationCount, 0)
})

test('non-hover birds with no hover_log still follow nominal straight lines', () => {
  const result = baseScene()
  result.birds = result.birds.filter((b) => b.id === 2 || b.id === 4)
  result.dynamic = { hover_log: [] }
  const motion = buildBirdMotion({ result })
  assert.equal(motion.hovers.length, 0)
  assert.equal(motion.tracks.length, 2)
  const c = motion.tracks.find((t) => t.id === 4)
  assert.equal(c.hover, false)
  // x/z follow the nominal straight line (lift only changes y)
  const atStart = motion.at(2).find((b) => b.id === 4)
  const atLater = motion.at(6).find((b) => b.id === 4)
  assert.ok(atStart && atLater)
  assert.ok(Math.abs((atLater.x - atStart.x) - -3.0 * 4) < 0.08)
  assert.ok(Math.abs(atLater.z - atStart.z) < 1e-6)
  // the lift bird still clears the tree/building on its path
  assert.ok(atLater.y >= 8 + 16 + 2.2 - 0.5, `lift y=${atLater.y}`)
  const report = verifyBirdMotion(motion, undefined, { step: 0.1 })
  assert.equal(report.ok, true, JSON.stringify(report.violations.slice(0, 5)))
})

test('droneAt / headingAt overrides are used and spawn stays safe near the UAV', () => {
  const result = baseScene()
  const customDroneAt = (t) => {
    // continuous UAV: cruise 0->30, hold at (30,20,0) during [6,12], cruise on
    if (t < 6) return { x: 5 * t, y: 20, z: 0 }
    if (t < 12) return { x: 30, y: 20, z: 0 }
    return { x: 30 + 5 * (t - 12), y: 20, z: 0 }
  }
  const customHeadingAt = () => ({ x: 1, z: 0 })
  const motion = buildBirdMotion({ result, droneAt: customDroneAt, headingAt: customHeadingAt })
  const report = verifyBirdMotion(motion, { result, droneAt: customDroneAt, headingAt: customHeadingAt }, { step: 0.1 })
  assert.equal(report.ok, true, JSON.stringify(report.violations.slice(0, 5)))
  // verify uses the supplied env drone model: distance during the hold is 7-9 m
  assert.ok(report.hover.windows[0].minDistance >= 7.0 && report.hover.windows[0].minDistance <= 9.0)
})

// ---------------------------------------------------------------------------
// 4. determinism / diagnostic shape
// ---------------------------------------------------------------------------

test('build is deterministic and the report exposes usable margins', () => {
  const result = baseScene()
  const a = buildBirdMotion({ result })
  const b = buildBirdMotion({ result })
  assert.equal(a.tracks.length, b.tracks.length)
  assert.equal(a.stats.hoverCount, b.stats.hoverCount)
  for (const t of [2, 6.5, 9.3, 12, 18]) {
    const ba = a.at(t)
    const bb = b.at(t)
    assert.equal(ba.length, bb.length)
    for (let i = 0; i < ba.length; i++) {
      assert.equal(ba[i].x, bb[i].x)
      assert.equal(ba[i].y, bb[i].y)
      assert.equal(ba[i].z, bb[i].z)
    }
  }
  const report = verifyBirdMotion(a, undefined, { step: 0.1 })
  assert.equal(typeof report.ok, 'boolean')
  assert.equal(report.samples > 0, true)
  assert.equal(report.counts.terrain, 0)
  assert.equal(report.counts.drone, 0)
  assert.ok(Array.isArray(report.hover.windows))
  assert.ok(Array.isArray(report.perBird))
  for (const m of ['terrain', 'tree', 'building', 'drone', 'birdBird']) {
    assert.ok(report.margins[m] && typeof report.margins[m].min === 'number', `margin ${m}`)
  }
})