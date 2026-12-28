// Tests for the replay explain model (pure Node, no API / Vue / Three).
// Run: node --test src/replay/explain.test.js
//
// Fixtures are synthetic so the expected geometry, clearance numbers, hover
// windows and pairings are exact.  Real-API spot checks (default seed:
// metrics.min_clearance 9.19, direct conflict, real hold windows
// 33.2–39.2 / 45.18–51.18 / 76.19–82.19) were done out-of-band with the local
// server; see the delivery notes.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildExplain, buildTour, clearanceToObstacle } from './explain.js'

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function close(actual, expected, eps = 0.02, msg = '') {
  assert.ok(
    typeof actual === 'number' && Number.isFinite(actual),
    `${msg}: expected a finite number, got ${actual}`
  )
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: expected ≈${expected}, got ${actual}`)
}

function flatTerrain(extent = 100, size = 3) {
  return {
    size,
    extent,
    heights: Array.from({ length: size }, () => Array(size).fill(0)),
  }
}

function trajectoryOf(timeline) {
  return timeline.map(([x, y, z]) => [x, y, z])
}

function baseResult(over = {}) {
  const timeline = over.timeline || []
  return {
    seed: 1,
    planner: '3d',
    terrain: flatTerrain(100),
    trees: [],
    buildings: [],
    nfz: [],
    start: [0, 0],
    goal: [100, 0],
    timeline,
    trajectory: trajectoryOf(timeline),
    metrics: {
      path_length: 100,
      flight_time: 20,
      energy: 2,
      battery_pct: 95,
      min_clearance: 20,
      success: true,
      arrived: true,
    },
    decision: { segments: [] },
    outcome: 'COMPLETE',
    action: 'GO',
    outcome_label: '任务成功',
    action_label: '继续执行',
    failure_code: '',
    failure_reason: '',
    outcome_reason: '任务完成',
    safety: { requested: 5, effective: 5.5, vehicle_radius: 0.5 },
    dynamic: { hover_log: [], birds: [], min_distance: null, events: [], unresolved: false },
    birds: [],
    search: { mode: '3d', order: [[0, 20, 0]], trace: [[0, 20, 0, 0, 20, 0]], expanded: 10, open_peak: 5 },
    plan: { success: true, elapsed_ms: 12.5 },
    ...over,
  }
}

function checkTourShape(model, { min = 5, max = 7 } = {}) {
  const tour = model.tour
  assert.ok(Array.isArray(tour), 'tour is an array')
  assert.ok(tour.length >= min && tour.length <= max, `tour length ${tour.length} in [${min}, ${max}]`)
  assert.equal(Number(tour.reduce((s, x) => s + x.duration, 0).toFixed(2)), 30)
  const ids = new Set()
  for (const step of tour) {
    assert.equal(typeof step.id, 'string')
    assert.ok(step.id.length > 0)
    assert.equal(typeof step.title, 'string')
    assert.equal(typeof step.text, 'string')
    assert.ok(step.text.length > 8, `tour step ${step.id} text is non-trivial`)
    assert.ok(Number.isFinite(step.t) && step.t >= 0, `tour step ${step.id} t >= 0`)
    assert.ok(Number.isFinite(step.duration) && step.duration > 0)
    assert.ok(Array.isArray(step.layerHints))
    assert.equal(ids.has(step.id), false, `duplicate tour id ${step.id}`)
    ids.add(step.id)
  }
  if (model.duration > 0) {
    for (const step of tour) assert.ok(step.t <= model.duration + 1e-9, `tour t ${step.t} within duration`)
  }
  return tour
}

// ---------------------------------------------------------------------------
// 1. clearanceToObstacle matches the backend cylinder formula
// ---------------------------------------------------------------------------

test('clearanceToObstacle: side / above-top / below-ground / inside cases', () => {
  const tree = { x: 0, z: 0, ground: 0, radius: 5, height: 30 } // top = 30
  close(clearanceToObstacle({ x: 0, y: 10, z: 0 }, tree), 0, 1e-9, 'inside crown → 0')
  close(clearanceToObstacle({ x: 8, y: 10, z: 0 }, tree), 3, 1e-9, 'beside crown: d - r')
  close(clearanceToObstacle({ x: 8, y: 40, z: 0 }, tree), Math.hypot(3, 10), 1e-9, 'above top: hypot(surface gap, y-top)')
  close(clearanceToObstacle({ x: 0, y: 35, z: 0 }, tree), 5, 1e-9, 'over the axis above top → vertical gap')
  close(clearanceToObstacle({ x: 8, y: -2, z: 0 }, tree), Math.hypot(3, 2), 1e-9, 'below ground: ground - y')
  close(clearanceToObstacle({ x: 8, y: 30, z: 0 }, tree), 3, 1e-9, 'y == top boundary uses horizontal gap')
  close(clearanceToObstacle({ x: 8, y: 30.0001, z: 0 }, tree), 3, 1e-3, 'just above top ≈ horizontal gap')
  // array forms
  close(clearanceToObstacle([3, 40, 4], [0, 0, 0, 5, 30]), 10, 1e-9, 'array point + API row')
  // explicit top overrides ground+height
  close(clearanceToObstacle({ x: 8, y: 40, z: 0 }, { x: 0, z: 0, ground: 0, radius: 5, height: 100, top: 30 }), Math.hypot(3, 10), 1e-9)
  // NFZ-like tall cylinder: 1000 m high, clearance is horizontal margin
  close(clearanceToObstacle({ x: 10, y: 12, z: 0 }, { x: 0, z: 40, ground: 0, radius: 30, height: 1000 }), Math.hypot(10, 40) - 30, 1e-9)
  // invalid inputs never look like a collision
  assert.equal(clearanceToObstacle(null, tree), Infinity)
  assert.equal(clearanceToObstacle({ x: 0, y: 0, z: 0 }, null), Infinity)
  assert.equal(clearanceToObstacle({ x: NaN, y: 0, z: 0 }, tree), Infinity)
  assert.equal(clearanceToObstacle({ x: 0, y: 0, z: 0 }, { x: NaN }), Infinity)
})

// ---------------------------------------------------------------------------
// 2. clearance profile + min alignment with metrics (fixture A)
// ---------------------------------------------------------------------------

function fixtureA() {
  const timeline = []
  for (let i = 0; i <= 40; i++) {
    const t = i * 0.5
    timeline.push([5 * t, 20, 0, t]) // x 0→100 at y=20, z=0
  }
  return baseResult({
    start: [0, 0],
    goal: [100, 0],
    timeline,
    trees: [
      [20, 0, 0, 5, 10], // tree #0: top 10 → flown over at y=20, clearance 10 at x=20
      [50, 8, 0, 5, 30], // tree #1: crown in the path plane → clearance 3 at x=50
    ],
    buildings: [[80, 20, 0, 8, 40]], // building #0 → clearance 12 at x=80
    metrics: { path_length: 100, flight_time: 20, energy: 2, battery_pct: 95, min_clearance: 3.0, success: true, arrived: true },
    decision: { segments: [[0, 10, 'CRUISE', 'clearance ok'], [10, 20, 'DETOUR', 'warning-level risk']] },
  })
}

test('clearance profile: nearest obstacle per sample + aligns with metrics.min_clearance', () => {
  const r = fixtureA()
  const m = buildExplain(r)
  const c = m.clearance

  assert.equal(m.threshold, 5.5)
  assert.equal(m.thresholdSource, 'safety.effective')
  close(c.min, 3.0, 0.01, 'computed min')
  close(c.metricsMin, 3.0, 0.01)
  close(c.metricsDelta, 0, 0.011)
  assert.equal(c.aligned, true)
  close(c.margin, -2.5, 0.011, 'margin = min - threshold')
  assert.equal(c.profile.length, 41)
  close(c.profile[c.profile.length - 1].t, 20, 1e-9)

  // min point: x=50 → t=10, tree #1, clearance 7? no: 50 is 8 m off-axis, radius 5 → 3 m
  assert.equal(c.minAt.t, 10)
  assert.equal(c.minAt.x, 50)
  close(c.minAt.y, 20, 1e-9)
  assert.equal(c.obstacle.kind, 'TREE')
  assert.equal(c.obstacle.index, 1)
  assert.equal(c.obstacle.label, '树 #2')
  close(c.obstacle.clearance, 3.0, 0.01)
  close(c.obstacle.top, 30, 1e-9)
  close(c.obstacle.radius, 5, 1e-9)

  // profile records the nearest obstacle and its kind/index
  const atX = (x) => c.profile.find((p) => Math.abs(p.x - x) < 1e-6)
  const p20 = atX(20)
  assert.equal(p20.kind, 'TREE')
  assert.equal(p20.index, 0)
  close(p20.clearance, 10.0, 0.01, 'above tree #0 top: hypot(0, 20-10)')
  const p50 = atX(50)
  assert.equal(p50.kind, 'TREE')
  assert.equal(p50.index, 1)
  close(p50.clearance, 3.0, 0.01)
  const p80 = atX(80)
  assert.equal(p80.kind, 'BUILDING')
  assert.equal(p80.index, 0)
  close(p80.clearance, 12.0, 0.01)

  // structural fields required by the API
  for (const key of ['profile', 'min', 'minAt', 'obstacle', 'margin', 'metricsMin', 'metricsDelta', 'aligned']) {
    assert.ok(key in c, `clearance.${key} present`)
  }
  for (const p of c.profile) {
    for (const key of ['t', 'x', 'y', 'z', 'clearance', 'kind', 'index']) assert.ok(key in p, `profile.${key}`)
  }
})

test('clearance profile is sampled at ~0.5 s and decimates very dense timelines while keeping the min', () => {
  // 1 s cadence: every point kept (spacing > 0.48 s).
  const m1 = buildExplain(fixtureA())
  const gaps = m1.clearance.profile.slice(1).map((p, i) => p.t - m1.clearance.profile[i].t)
  assert.ok(Math.max(...gaps) <= 1.0001)
  assert.ok(Math.min(...gaps) >= 0.5 - 1e-9)

  // 2.5D-like dense timeline: 2000 points at 0.05 s over 100 s; a tree gives a
  // sharp minimum at t=50 → profile is capped, min + that min point are kept.
  const timeline = []
  for (let i = 0; i < 2000; i++) {
    const t = i * 0.05
    timeline.push([t, 20, 0, t])
  }
  const r = fixtureA()
  r.timeline = timeline
  r.trajectory = trajectoryOf(timeline)
  r.trees = [[50, 6, 0, 5, 30]] // min clearance 1 at x=50 (t=50)
  r.buildings = []
  r.metrics.min_clearance = 1.0
  r.decision = { segments: [[0, 100, 'DETOUR', 'warning-level risk']] }
  const m = buildExplain(r)
  close(m.clearance.min, 1.0, 0.011)
  assert.equal(m.clearance.minAt.t, 50)
  assert.ok(m.clearance.profile.length <= 305, `decimated profile length ${m.clearance.profile.length}`)
  assert.ok(m.clearance.profile.some((p) => p.t === 50 && Math.abs(p.clearance - 1) < 0.011), 'global min point kept in profile')
  assert.equal(m.clearance.profile[m.clearance.profile.length - 1].t, 99.95)
  // min is computed on all timeline points, not just the decimated profile
  close(m.clearance.min, 1.0, 0.011)
})

test('clearance aligns with backend metrics when an NFZ cylinder is the nearest "obstacle"', () => {
  const timeline = []
  for (let i = 0; i <= 20; i++) {
    const t = i * 0.5
    timeline.push([2 * t, 12, 0, t]) // x 0→20
  }
  const r = baseResult({
    start: [0, 0],
    goal: [20, 0],
    timeline,
    trees: [[10, 30, 0, 5, 30]], // clearance 25 at x=10
    nfz: [[10, 10, 5]], // horizontal margin 5 at x=10
    metrics: { path_length: 20, flight_time: 10, energy: 1, battery_pct: 99, min_clearance: 5.0, success: true, arrived: true },
    decision: { segments: [[0, 10, 'DETOUR', 'warning-level risk']] },
  })
  const m = buildExplain(r)
  close(m.clearance.min, 5.0, 0.011)
  assert.equal(m.clearance.aligned, true)
  assert.equal(m.clearance.obstacle.kind, 'NFZ')
  assert.equal(m.clearance.obstacle.index, 0)
  assert.equal(m.clearance.obstacle.label, '禁飞区 #1')
  assert.equal(m.clearance.minAt.t, 5)
  const p = m.clearance.profile.find((q) => q.t === 5)
  assert.equal(p.kind, 'NFZ')
  close(p.clearance, 5.0, 0.011)
  // direct line also stays 5 m from the NFZ edge → not crossed
  assert.equal(m.direct.nfz.crossed, false)
  close(m.direct.nfz.margin, 5.0, 0.011)
  // segment with an NFZ-triggered low clearance gets trigger.type 'nfz'
  assert.equal(m.segments[0].trigger.type, 'nfz')
  close(m.segments[0].trigger.actual, 5.0, 0.011)
  assert.ok(m.findings.some((f) => f.kind === 'nfz'), 'NFZ segment finding present')
  assert.equal(m.episodes[0].kind, 'nfz')
  assert.equal(m.episodes[0].title, '禁飞区边缘绕行')
  // the NFZ episode also yields an event of kind 'nfz'
  assert.ok(m.events.some((e) => e.kind === 'nfz' && /禁飞区边缘绕行/.test(e.title)))
})

// ---------------------------------------------------------------------------
// 3. direct-flight reference line
// ---------------------------------------------------------------------------

function fixtureB() {
  // Flat terrain, direct y = 12; tree #0 crown at (50, 8, r=5, top=30):
  // at x=50 the direct reference is 8 m off-axis → clearance 3.0 m.
  return baseResult({
    start: [0, 0],
    goal: [100, 0],
    timeline: [],
    trees: [[50, 8, 0, 5, 30]],
    metrics: {
      path_length: null, flight_time: null, energy: null, battery_pct: null, min_clearance: null,
      success: false, arrived: false,
    },
    decision: { segments: [[0, 0, 'RETURN', 'no safe plan']] },
    outcome: 'RETURN',
    action: 'RTH',
    outcome_label: '中止任务并返航',
    action_label: '返航保护',
    failure_code: 'NO_SOLUTION',
    failure_reason: '无路径（3D A*）：搜索空间内无法到达终点；保护动作：返航（RTH）',
    outcome_reason: '无路径（3D A*）：搜索空间内无法到达终点；保护动作：返航（RTH）',
    dynamic: null,
  })
}

test('direct: blocked by a tree crown with traceable min, hit, deficit and explanation', () => {
  const m = buildExplain(fixtureB())
  const d = m.direct
  assert.equal(d.available, true)
  assert.equal(d.blocked, true)
  assert.equal(d.blockedBy, 'TREE')
  assert.equal(d.agl, 12)
  close(d.from.y, 12, 1e-9)
  close(d.to.y, 12, 1e-9)
  close(d.length, 100, 0.01)
  close(d.horizontalLength, 100, 0.01)
  assert.ok(d.sampleCount >= 200, `sampleCount ${d.sampleCount} >= 200`)

  close(d.minClearance, 3.0, 0.01)
  assert.equal(d.obstacle.kind, 'TREE')
  assert.equal(d.obstacle.index, 0)
  assert.equal(d.obstacle.label, '树 #1')
  assert.equal(d.minAt.u, 0.5)
  close(d.minAt.x, 50, 0.01)
  close(d.minAt.along, 50, 0.01)
  close(d.deficit, 2.5, 0.011) // threshold 5.5 - 3.0

  assert.ok(d.hit, 'first conflict point exists')
  assert.ok(Array.isArray(d.hit), 'direct.hit is an [x,y,z] array (ConsoleView buildDirect indexes it)')
  assert.equal(d.hit[0], d.hit.x)
  assert.equal(d.hit[1], d.hit.y)
  assert.equal(d.hit[2], d.hit.z)
  assert.ok(Number.isFinite(d.hit[0]) && Number.isFinite(d.hit[1]) && Number.isFinite(d.hit[2]))
  assert.equal(d.hit.kind, 'TREE')
  assert.equal(d.hit.index, 0)
  assert.ok(d.hit.clearance < 5.5)
  assert.ok(d.hit.along > 40 && d.hit.along < 50, `first conflict along ${d.hit.along}`)
  assert.equal(d.terrain.crossed, false)
  close(d.terrain.minClearance, 12, 0.01)
  assert.equal(d.nfz.crossed, false)
  assert.equal(d.nfz.margin, null)
  assert.equal(d.causes.length, 1)
  assert.equal(d.causes[0].kind, 'TREE')
  assert.match(d.explanation, /直飞参考线不可行/)
  assert.match(d.explanation, /最小净空 3\.00 m（树 #1，阈值 5\.50 m，差 2\.50 m）/)
  assert.ok(d.profile.length === d.sampleCount)
  // findings / tour pick up the direct conflict
  assert.ok(m.findings.some((f) => f.kind === 'direct' && f.strength === 'high'))
  const directStep = checkTourShape(m).find((s) => s.id === 'direct')
  assert.ok(directStep, 'tour has a direct step')
  assert.match(directStep.text, /树 #1/)
  assert.match(directStep.text, /3\.00 m/)
})

test('direct: opts.agl changes the reference altitude; higher line clears the tree', () => {
  const r = fixtureB()
  const low = buildExplain(r)
  assert.equal(low.direct.blocked, true)

  const high = buildExplain(r, { agl: 40 })
  assert.equal(high.agl, 40)
  assert.equal(high.direct.from.y, 40)
  // tree top = 30 → 10 m vertical gap above the axis; horizontal surface gap 3
  close(high.direct.minClearance, Math.hypot(3, 10), 0.02)
  assert.equal(high.direct.blocked, false)
  assert.equal(high.direct.blockedBy, null)
  assert.equal(high.direct.hit, null)
  assert.equal(high.direct.deficit, 0)
  assert.match(high.direct.explanation, /直飞参考线可行/)
  assert.ok(high.direct.minClearance > 5.5)

  // safetyThreshold override: 3.0 m clearance is fine below a 2.0 m threshold
  const loose = buildExplain(r, { safetyThreshold: 2.0 })
  assert.equal(loose.threshold, 2.0)
  assert.equal(loose.thresholdSource, 'opts')
  assert.equal(loose.direct.blocked, false)
  assert.equal(loose.direct.blockedBy, null)
})

test('direct: terrain conflict uses nearest-grid terrain sampling (ConsoleView convention)', () => {
  // 5×5 grid over [-100, 100]: a single 30 m cell centred at x=50 (cell covers
  // x ∈ [25, 75) with nearest-grid sampling) sits under the 12 m reference line.
  const heights = Array.from({ length: 5 }, () => Array(5).fill(0))
  heights[3][2] = 30 // x index 3 = 50 m, z index 2 = 0 m
  const r = baseResult({
    start: [0, 0],
    goal: [100, 0],
    timeline: [],
    trees: [],
    buildings: [],
    nfz: [],
    terrain: { size: 5, extent: 100, heights },
    metrics: { path_length: null, flight_time: null, energy: null, battery_pct: null, min_clearance: null, success: false, arrived: false },
    decision: { segments: [[0, 0, 'RETURN', 'no safe plan']] },
    outcome: 'RETURN',
    action: 'RTH',
    failure_code: 'NO_SOLUTION',
    failure_reason: '无路径（3D A*）',
    dynamic: null,
  })
  const m = buildExplain(r)
  const d = m.direct
  assert.equal(d.available, true)
  assert.equal(d.minClearance, null, 'no tree/building obstacles → no obstacle clearance')
  assert.equal(d.obstacle, null)
  assert.equal(d.terrain.available, true)
  assert.equal(d.terrain.crossed, true)
  close(d.terrain.minClearance, -18, 0.01) // y=12 above a 30 m cell
  assert.equal(d.terrain.minAt.u, 0.25, 'first sample on the 30 m cell is x=25')
  close(d.terrain.minAt.x, 25, 0.01)
  close(d.terrainDeficit, 18, 0.01)
  assert.equal(d.blocked, true)
  assert.equal(d.blockedBy, 'TERRAIN')
  assert.equal(d.hit.kind, 'TERRAIN')
  assert.ok(Array.isArray(d.hit))
  assert.equal(d.hit.label, '地形')
  close(d.hit.u, 0.25, 0.01, 'first terrain intrusion at x=25 (nearest cell starts there)')
  close(d.hit.along, 25, 0.5)
  assert.equal(d.causes.length, 1)
  assert.equal(d.causes[0].kind, 'TERRAIN')
  assert.match(d.explanation, /穿越地形/)
  assert.match(d.explanation, /最低离地 -18\.00 m/)
  assert.match(d.explanation, /低于地表 18\.00 m/)
  assert.ok(m.findings.some((f) => f.kind === 'terrain' && f.strength === 'high'))
  // tour route/failure survive a no-timeline result
  const tour = checkTourShape(m, { min: 5, max: 7 })
  assert.ok(tour.some((s) => s.id === 'failure'))
})

test('direct: crossing an NFZ sets blockedBy NFZ, nfz margin/penetration and an NFZ finding', () => {
  const r = fixtureB()
  r.start = [0, 0]
  r.goal = [100, 0]
  r.nfz = [[50, 0, 10]] // direct runs through the zone centre at x=50
  r.trees = [[50, 40, 0, 5, 30]] // far tree: clearance 35 at x=50 (> threshold)
  r.metrics.min_clearance = null
  const m = buildExplain(r)
  const d = m.direct
  close(d.minClearance, 35.0, 0.02, 'tree clearance at x=50')
  assert.equal(d.obstacle.index, 0)
  assert.equal(d.blocked, true)
  assert.equal(d.blockedBy, 'NFZ')
  assert.equal(d.hit.kind, 'NFZ')
  assert.ok(Array.isArray(d.hit))
  assert.equal(d.hit.index, 0)
  assert.equal(d.hit.label, '禁飞区 #1')
  assert.equal(d.nfz.crossed, true)
  assert.equal(d.nfz.zones, 1)
  close(d.nfz.penetration, 10.0, 0.02, 'max penetration at zone centre')
  close(d.nfz.margin, -10.0, 0.02)
  assert.equal(d.nfz.marginAt.index, 0)
  close(d.nfz.marginAt.u, 0.5, 0.01)
  assert.ok(Array.isArray(d.nfz.hit))
  assert.equal(d.nfz.hit.index, 0)
  assert.equal(d.deficit, 0, 'tree clearance is fine; deficit only measures clearance shortfall')
  assert.equal(d.causes.length, 1)
  assert.equal(d.causes[0].kind, 'NFZ')
  assert.match(d.explanation, /穿越禁飞区 #1（最大侵入 10\.00 m）/)
  assert.ok(m.findings.some((f) => f.kind === 'nfz' && f.strength === 'high'))
  assert.ok(m.findings.some((f) => f.kind === 'direct'))
  const tour = checkTourShape(m, { min: 5, max: 7 })
  assert.match(tour.find((s) => s.id === 'direct').text, /穿越禁飞区 #1/)
})

test('direct: no conflict is reported as feasible; multiple causes are ordered by first hit', () => {
  const ok = buildExplain(
    baseResult({
      start: [0, 0],
      goal: [100, 0],
      timeline: [],
      trees: [[50, 30, 0, 5, 30]], // clearance 25 at x=50
      nfz: [[50, 80, 10]], // far away
      metrics: { path_length: null, flight_time: null, energy: null, battery_pct: null, min_clearance: null, success: false, arrived: false },
      decision: { segments: [[0, 0, 'RETURN', 'no safe plan']] },
      outcome: 'RETURN',
      action: 'RTH',
      failure_code: 'NO_SOLUTION',
      failure_reason: '无路径（3D A*）',
      dynamic: null,
    })
  )
  assert.equal(ok.direct.blocked, false)
  assert.equal(ok.direct.blockedBy, null)
  assert.equal(ok.direct.hit, null)
  assert.equal(ok.direct.causes.length, 0)
  close(ok.direct.minClearance, 25, 0.01)
  close(ok.direct.nfz.margin, 70, 0.02) // at x=50: hypot(0, 80) - 10 = 70
  assert.match(ok.direct.explanation, /直飞参考线可行/)

  // tree first (near start), NFZ crossing later → hit = TREE, causes = [TREE, NFZ]
  const multi = fixtureB()
  multi.trees = [[20, 8, 0, 5, 30]] // direct clearance 3 at x=20 → first conflict ≈12.2 m
  multi.nfz = [[50, 0, 10]] // NFZ crossing at x≈40.25
  const mm = buildExplain(multi)
  assert.equal(mm.direct.blocked, true)
  assert.equal(mm.direct.blockedBy, 'TREE')
  assert.deepEqual(mm.direct.causes.map((c) => c.kind), ['TREE', 'NFZ'])
  assert.equal(mm.direct.hit.kind, 'TREE')
  assert.ok(mm.direct.hit.along < mm.direct.causes[1].along)
  assert.match(mm.direct.explanation, /穿越禁飞区 #1/)
  assert.match(mm.direct.explanation, /最小净空 3\.00 m（树 #1/)
  assert.match(mm.direct.explanation, /地形最低离地 12\.00 m/)
})

// ---------------------------------------------------------------------------
// 4. segment "why" rules (fixture F)
// ---------------------------------------------------------------------------

function fixtureF() {
  const timeline = []
  for (let i = 0; i <= 40; i++) {
    const t = i * 0.5
    timeline.push([3 * t, 20, 0, t]) // x 0→60 at y=20
  }
  return baseResult({
    start: [0, 0],
    goal: [60, 0],
    timeline,
    trees: [
      [10, 12, 0, 5, 30], // tree #0: 3-D 7.01 at x=10.5, 2-D 7.01 → warning-level (5.5 < c < 10)
      [25, 4, 0, 5, 10], // tree #1: top 10 → 3-D 10 (flown over), 2-D -1 at x=25 → HOVER recommendation
      [34.5, 9, 0, 5, 30], // tree #2: 3-D 4.0 at x=34.5 (t=11.5) → real clearance shortfall
    ],
    metrics: { path_length: 60, flight_time: 20, energy: 2, battery_pct: 95, min_clearance: 4.0, success: true, arrived: true },
    decision: {
      segments: [
        [0, 5, 'DETOUR', 'warning-level risk'],
        [5, 10, 'HOVER', 'clearance below safety distance'],
        [10, 15, 'DETOUR', 'warning-level risk'],
        [15, 20, 'CRUISE', 'clearance ok'],
      ],
    },
  })
}

test('segments: min clearance per real-time segment matches the timeline (rounded 0.1 s boundaries)', () => {
  const m = buildExplain(fixtureF())
  assert.equal(m.segments.length, 4)
  const [s0, s1, s2, s3] = m.segments

  close(m.clearance.min, 4.0, 0.011)
  assert.equal(m.clearance.minAt.t, 11.5)
  assert.equal(m.clearance.obstacle.index, 2)
  assert.equal(m.clearance.aligned, true)

  // seg0 [0,5): warning-level; 2D min is 7.01 at x=10.5 (t=3.5)
  assert.equal(s0.behavior, 'DETOUR')
  assert.equal(s0.behaviorLabel, '绕行')
  close(s0.minClearance, 7.01, 0.03)
  assert.equal(s0.minAt.t, 3.5)
  assert.equal(s0.obstacle.index, 0)
  close(s0.minClearance2d, 7.01, 0.03)
  assert.equal(s0.trigger.type, 'clearance')
  assert.equal(s0.trigger.triggeredBy, 'decision-warning')
  close(s0.trigger.actual, 7.01, 0.03)
  assert.equal(s0.trigger.threshold, 5.5)
  assert.match(s0.trigger.text, /警告级风险/)
  assert.match(s0.trigger.text, /7\.01 m/)
  assert.match(s0.why.headline, /警告级风险/)
  assert.equal(s0.tone, 'warn')

  // seg1 [5,10): HOVER recommendation from 2-D horizontal clearance (3-D is safe)
  assert.equal(s1.behavior, 'HOVER')
  assert.equal(s1.behaviorLabel, '悬停')
  assert.equal(s1.recommendedOnly, true)
  assert.equal(s1.effectiveBehavior, 'DETOUR')
  assert.equal(s1.badge, '建议悬停')
  close(s1.minClearance, 5.82, 0.03, '3-D min at x=28.5')
  close(s1.minClearance2d, -0.97, 0.03, '2-D horizontal min at x=25.5 (timeline samples every 1.5 m)')
  assert.equal(s1.trigger.type, 'clearance')
  assert.equal(s1.trigger.triggeredBy, '2d-clearance')
  close(s1.trigger.actual, 5.82, 0.03)
  close(s1.trigger.actual2d, -0.97, 0.03)
  assert.match(s1.trigger.text, /2D 水平净空最低 -0\.97 m < 阈值 5\.50 m/)
  assert.match(s1.trigger.text, /3D 最小净空 5\.82 m/)
  assert.match(s1.why.headline, /建议悬停/)
  assert.match(s1.why.note, /2D 水平距离/)
  assert.equal(s1.tone, 'warn')

  // seg2 [10,15): DETOUR with 3-D clearance below threshold → hard clearance trigger
  assert.equal(s2.behavior, 'DETOUR')
  close(s2.minClearance, 4.0, 0.011)
  assert.equal(s2.minAt.t, 11.5)
  assert.equal(s2.obstacle.index, 2)
  assert.equal(s2.trigger.type, 'clearance')
  assert.equal(s2.trigger.triggeredBy, '3d-clearance')
  close(s2.trigger.actual, 4.0, 0.011)
  // 2-D horizontal min is tree #1 (flown over, top=10): hypot(5, 4) - 5 = 1.40 at x=30
  close(s2.trigger.actual2d, 1.4, 0.03)
  assert.match(s2.why.headline, /净空不足/)
  assert.match(s2.trigger.text, /4\.00 m < 阈值 5\.50 m/)
  assert.equal(s2.tone, 'danger')
  assert.ok(s2.relatedObstacles.some((o) => o.index === 2), 'tree #2 listed in relatedObstacles')

  // seg3 [15,20): plain cruise → trigger none
  assert.equal(s3.behavior, 'CRUISE')
  assert.equal(s3.trigger.type, 'none')
  assert.equal(s3.tone, 'ok')
  assert.equal(s3.badge, '巡航')
  assert.match(s3.trigger.text, /无触发约束/)
  close(s3.minClearance, 8.83, 0.03)
  assert.ok(s3.trigger.actual >= 5.5)

  // every segment carries the required why structure and numbers are traceable
  for (const s of m.segments) {
    for (const key of ['index', 't0', 't1', 'behavior', 'behaviorLabel', 'reason', 'reasonLabel', 'minClearance', 'minAt', 'obstacle', 'trigger', 'title', 'badge', 'why', 'relatedObstacles']) {
      assert.ok(key in s, `segment.${key} present`)
    }
    assert.ok(s.why.headline.length > 3)
    assert.ok(Array.isArray(s.why.rows) && s.why.rows.length >= 4)
    assert.equal(typeof s.why.note, 'string')
    for (const row of s.why.rows) {
      assert.equal(typeof row.label, 'string')
      assert.equal(typeof row.value, 'string')
      assert.ok(row.value.length > 0)
    }
    const labels = s.why.rows.map((r) => r.label).join('|')
    assert.match(labels, /触发约束/)
    assert.match(labels, /最近障碍/)
    assert.match(labels, /相对直飞/)
    assert.match(labels, /替代方案|说明/)
    assert.ok(s.trigger.type === 'clearance' || s.trigger.type === 'dynamic' || s.trigger.type === 'nfz' || s.trigger.type === 'terrain' || s.trigger.type === 'none')
  }
  // the relative-to-direct row carries real path / energy / direct-clearance numbers
  const directRow = s2.why.rows.find((r) => /相对直飞/.test(r.label))
  assert.match(directRow.value, /路径 60\.00 m vs 直飞水平 60\.00 m/)
  assert.match(directRow.value, /能耗 2\.00 Wh vs 直飞粗估/)
  assert.match(directRow.value, /直飞最小净空/)
  // per-segment path partitions the timeline polyline
  close(m.segments.reduce((sum, s) => sum + (s.pathLength || 0), 0), 60, 0.05)
  // related obstacles: seg0 includes tree #0; seg2 includes tree #2
  assert.ok(s0.relatedObstacles.some((o) => o.index === 0))
  assert.ok(s2.relatedObstacles.length <= 5)
})

test('CLIMB segments: behavior label, climb episode and climb event', () => {
  const r = fixtureF()
  r.decision = {
    segments: [
      [0, 10, 'CRUISE', 'clearance ok'],
      [10, 20, 'CLIMB', 'climb over canopy'],
    ],
  }
  const m = buildExplain(r)
  const [s0, s1] = m.segments
  assert.equal(s1.behavior, 'CLIMB')
  assert.equal(s1.behaviorLabel, '爬升')
  assert.equal(s1.badge, '爬升')
  assert.equal(s1.title, '爬升越障')
  assert.equal(s1.trigger.type, 'clearance', 'min 4.0 < 5.5 drives the clearance trigger even for a climb segment')
  close(s1.trigger.actual, 4.0, 0.011)
  assert.equal(s0.trigger.type, 'none')
  assert.equal(m.episodes.length, 1)
  assert.equal(m.episodes[0].kind, 'climb')
  assert.equal(m.episodes[0].title, '爬升越障')
  assert.equal(m.episodes[0].t0, 10)
  assert.equal(m.episodes[0].t1, 20)
  const climbEvent = m.events.find((e) => e.kind === 'climb')
  assert.ok(climbEvent, 'climb event exists')
  assert.equal(climbEvent.t, 10)
  assert.equal(climbEvent.tEnd, 20)
  assert.equal(climbEvent.title, '爬升越障')
  assert.match(climbEvent.short, /爬升×1/)
  // tour route step highlights the climb
  const route = checkTourShape(m).find((s) => s.id === 'route')
  assert.ok(route, 'route step present')
  assert.match(route.text, /爬升越障/)
  assert.match(route.text, /爬升用于越过树冠/)
})

// ---------------------------------------------------------------------------
// 5. hover windows: real hold pairing, dynamic trigger, birds, events, tour
// ---------------------------------------------------------------------------

function fixtureE(over = {}) {
  const tl = [
    [0, 0, 0, 0],
    [0, 6, 0, 1],
    [0, 12, 0, 2],
  ]
  for (let t = 2.5; t <= 12.0001; t += 0.5) tl.push([4 * (t - 2), 12, 0, Number(t.toFixed(2))])
  tl.push([40, 12, 0, 18]) // 6 s hold at x=40: 12 → 18
  for (let t = 18.5; t <= 22.0001; t += 0.5) tl.push([40 + 5 * (t - 18), 12, 0, Number(t.toFixed(2))])
  tl.push([60, 8, 0, 23], [60, 4, 0, 24], [60, 0, 0, 25])
  return baseResult({
    start: [0, 0],
    goal: [60, 0],
    timeline: tl,
    trees: [[20, 30, 0, 5, 30]], // 3-D min 25.0 at x=20 (t=7); hold point clearance 31.06
    metrics: { path_length: 84, flight_time: 25, energy: 1.5, battery_pct: 98.5, min_clearance: 25.0, success: true, arrived: true },
    decision: {
      segments: [
        [0, 12, 'CRUISE', 'clearance ok'],
        [12, 18, 'HOVER', 'bird intercept'],
        [18, 25, 'CRUISE', 'clearance ok'],
      ],
    },
    birds: [{ id: 1, spawn_t: 14, x0: 40, y0: 20, z0: 20, vx: 0, vy: 0, vz: -5, radius: 0.5 }],
    dynamic: {
      hover_log: [{ bird_id: 1, t_hover: 12.0, duration: 6.0, reason: 'bird intercept' }],
      birds: [{ bird_id: 1, min_distance: 7.0, t: 18.0 }],
      min_distance: 7.0,
      events: [],
      unresolved: false,
      resolved: true,
    },
    realism: { bird_uncertainty: 0.5 },
    vehicle: { cruise_speed: 8, hover_power_w: 260, speed_power_w: 2.2, climb_power_w: 95, max_climb_rate: 4, max_descent_rate: 5 },
    search: { mode: '3d', order: [[0, 12, 0]], trace: [[0, 12, 0, 0, 12, 0]], expanded: 100, open_peak: 50 },
    plan: { success: true, elapsed_ms: 12.5 },
    ...over,
  })
}

test('hovers: real 6 s plateau is detected and paired with hover_log; wait-why text has real numbers', () => {
  const m = buildExplain(fixtureE())
  assert.equal(m.hovers.length, 1)
  const h = m.hovers[0]
  assert.equal(h.birdId, 1)
  assert.equal(h.t0, 12)
  assert.equal(h.t1, 18)
  assert.equal(h.duration, 6)
  assert.equal(h.tRaw, 12)
  assert.equal(h.delay, 0)
  assert.equal(h.source, 'timeline')
  assert.equal(h.logDuration, 6)
  assert.equal(h.reason, 'bird intercept')
  close(h.passDistance, 7.0, 0.011, 'from dynamic.birds')
  assert.equal(h.passTime, 18)
  assert.equal(h.passSource, 'dynamic.birds')
  assert.equal(h.actualPass, true)
  close(h.passMargin, 1.5, 0.011)
  assert.equal(h.position.x, 40)
  assert.equal(h.position.y, 12)
  assert.equal(h.position.z, 0)
  close(h.hoverClearance, 31.06, 0.02, 'static clearance at hold point')
  assert.equal(h.hoverObstacle.label, '树 #1')
  assert.match(h.title, /飞鸟 #1/)
  assert.match(h.why, /悬停 6\.00 s/)
  assert.match(h.why, /最小间距 7\.00 m（t=18\.00 s）/)
  assert.match(h.why, /高于阈值 5\.50 m（余量 \+1\.50 m）/)
  assert.equal(m.hoverResolution.rawLogCount, 1)
  assert.equal(m.hoverResolution.plateauCount, 1)
})

test('birds: nominal straight-line conflicts match dynamic stats; corridor + pass data exposed', () => {
  const m = buildExplain(fixtureE())
  assert.equal(m.birds.count, 1)
  assert.equal(m.birds.unresolved, false)
  assert.equal(m.birds.minDistance, 7)
  assert.deepEqual(m.birds.stats, [{ bird_id: 1, min_distance: 7, t: 18 }])
  assert.equal(m.birds.conflicts.length, 1)
  const c = m.birds.conflicts[0]
  assert.equal(c.birdId, 1)
  close(c.minDistance, 7.0, 0.011)
  assert.equal(c.t, 18)
  assert.equal(c.conflict, false)
  close(c.speed, 5.0, 1e-9)
  close(c.radius, 0.5, 1e-9)
  close(c.uncertainty, 0.5, 1e-9)
  assert.deepEqual(c.uav, { x: 40, y: 12, z: 0 })
  assert.deepEqual(c.bird, { x: 40, y: 20, z: 0 })
  // corridor runs from spawn (t=14, z=20) to mission end (t=25, z=-35)
  assert.equal(c.corridor.from.t, 14)
  close(c.corridor.from.z, 20, 1e-9)
  assert.equal(c.corridor.to.t, 25)
  close(c.corridor.to.z, 20 - 5 * 11, 1e-9)
  // closest summary prefers dynamic.birds (authoritative)
  assert.equal(m.birds.closest.source, 'dynamic.birds')
  assert.equal(m.birds.closest.birdId, 1)
  close(m.birds.closest.minDistance, 7.0, 0.011)
  assert.equal(m.birds.closest.t, 18)
  assert.equal(m.birds.closest.conflict, false)
})

test('events: take-off, min-clearance, hover window, bird pass, landing — sorted, unique, anchored', () => {
  const m = buildExplain(fixtureE())
  const ev = m.events
  assert.deepEqual(ev.map((e) => e.kind), ['takeoff', 'minclear', 'hover', 'bird', 'landing'])
  assert.deepEqual(ev.map((e) => e.t), [0, 7, 12, 18, 22])
  const ids = ev.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const e of ev) {
    assert.ok(['high', 'mid'].includes(e.importance), `event ${e.id} importance`)
    assert.ok(typeof e.title === 'string' && e.title.length > 0)
    assert.ok(typeof e.short === 'string' && e.short.length > 0)
    for (let i = 1; i < ev.length; i++) assert.ok(ev[i].t >= ev[i - 1].t, 'events sorted by t')
  }
  const takeoff = ev[0]
  assert.equal(takeoff.tEnd, 2)
  assert.match(takeoff.short, /垂直起飞至 12\.00 m/)
  const minclear = ev[1]
  assert.match(minclear.title, /最小净空 25\.00 m/)
  assert.match(minclear.short, /树 #1/)
  assert.deepEqual(minclear.anchor, { x: 20, y: 12, z: 0, t: 7 })
  const hover = ev[2]
  assert.equal(hover.tEnd, 18)
  assert.equal(hover.birdId, 1)
  assert.match(hover.short, /12\.00–18\.00 s 悬停 6\.00 s/)
  assert.match(hover.short, /最小间距 7\.00 m/)
  const bird = ev[3]
  assert.equal(bird.birdId, 1)
  assert.match(bird.title, /飞鸟 #1 最近接近 7\.00 m/)
  assert.deepEqual(bird.anchor, { x: 40, y: 12, z: 0, t: 18 })
  const landing = ev[4]
  assert.equal(landing.tEnd, 25)
  assert.match(landing.short, /下降至终点（0\.00 m）/)
})

test('a CRUISE segment that spans a real hover window gets trigger=dynamic (effective HOVER)', () => {
  const r = fixtureE()
  r.decision = { segments: [[0, 25, 'CRUISE', 'clearance ok']] }
  const m = buildExplain(r)
  assert.equal(m.segments.length, 1)
  const s = m.segments[0]
  assert.equal(s.behavior, 'CRUISE')
  assert.equal(s.trigger.type, 'dynamic')
  assert.equal(s.trigger.triggeredBy, 'hover-window')
  close(s.trigger.actual, 7.0, 0.011)
  assert.equal(s.trigger.hoverIndexes.length, 1)
  assert.equal(s.hoverOverlap.length, 1)
  assert.equal(s.title, '巡航与悬停等待')
  assert.equal(s.effectiveBehavior, 'HOVER')
  assert.equal(s.tone, 'dynamic')
  assert.match(s.why.headline, /动态避让/)
  assert.match(s.why.headline, /7\.00 m/)
  assert.match(s.why.rows[0].value, /真实悬停窗内实际悬停避让/)
  const hoverF = m.findings.filter((f) => f.kind === 'hover')
  assert.ok(hoverF.length >= 1)
  assert.ok(hoverF.some((f) => /悬停等待飞鸟 #1/.test(f.title)))
  assert.ok(m.findings.some((f) => /飞鸟 #1 最近接近/.test(f.title)))
  // dynamic-only segments are covered by hover events, not by a duplicate episode
  assert.equal(m.episodes.length, 0)
})

test('hovers: shifted pairing (raw t_hover < real hold, logs out of order) + log fallback', () => {
  // two real holds: 9–15 s and 21–27 s; raw logs are 8 (bird1) and 15 (bird2)
  const tl = []
  for (let t = 0; t <= 9; t++) tl.push([t, 12, 0, t]) // 1 m/s along x
  tl.push([9, 12, 0, 9]) // keep t=9
  tl.push([9, 12, 0, 15]) // hold 9–15 at x=9
  for (let t = 16; t <= 21; t++) tl.push([9 + (t - 15), 12, 0, t]) // x 10→15
  tl.push([15, 12, 0, 27]) // hold 21–27 at x=15
  tl.push([16, 12, 0, 28], [17, 12, 0, 29], [18, 12, 0, 30])
  const r = fixtureE({
    start: [0, 0],
    goal: [18, 0],
    timeline: tl,
    trees: [[9, 30, 0, 5, 30]],
    metrics: { path_length: 64, flight_time: 30, energy: 1, battery_pct: 99, min_clearance: 25, success: true, arrived: true },
    decision: { segments: [[0, 30, 'CRUISE', 'clearance ok']] },
    birds: [],
    dynamic: {
      hover_log: [
        { bird_id: 2, t_hover: 15.0, duration: 6.0, reason: 'bird intercept' }, // inserted later, raw 15
        { bird_id: 1, t_hover: 8.0, duration: 6.0, reason: 'bird intercept' }, // inserted earlier, raw 8
      ],
      birds: [],
      min_distance: null,
      events: [],
      unresolved: false,
    },
    search: { mode: '3d', order: [], trace: [], expanded: 1, open_peak: 1 },
  })
  const m = buildExplain(r)
  assert.equal(m.hovers.length, 2)
  const [h0, h1] = m.hovers
  assert.equal(h0.birdId, 1)
  assert.equal(h0.t0, 9)
  assert.equal(h0.t1, 15)
  assert.equal(h0.tRaw, 8)
  assert.equal(h0.delay, 1)
  assert.equal(h0.source, 'timeline')
  assert.equal(h0.passDistance, null, 'no dynamic.birds stat → null, not invented')
  assert.equal(h0.actualPass, null)
  assert.match(h0.why, /等待后鸟-机最小间距数据缺失/)
  assert.equal(h1.birdId, 2)
  assert.equal(h1.t0, 21)
  assert.equal(h1.t1, 27)
  assert.equal(h1.tRaw, 15)
  assert.equal(h1.delay, 6)
  assert.equal(h1.source, 'timeline')
  assert.deepEqual(m.events.filter((e) => e.kind === 'hover').map((e) => [e.birdId, e.t, e.tEnd]), [[1, 9, 15], [2, 21, 27]])

  // no hold in the timeline → fall back to raw hover_log windows (source 'log')
  const straight = []
  for (let t = 0; t <= 30; t++) straight.push([t, 12, 0, t])
  r.timeline = straight
  r.trajectory = trajectoryOf(straight)
  r.dynamic.hover_log = [{ bird_id: 3, t_hover: 5.0, duration: 6.0, reason: 'bird intercept' }]
  const fallback = buildExplain(r)
  assert.equal(fallback.hovers.length, 1)
  assert.equal(fallback.hovers[0].birdId, 3)
  assert.equal(fallback.hovers[0].t0, 5)
  assert.equal(fallback.hovers[0].t1, 11)
  assert.equal(fallback.hovers[0].source, 'log')
  assert.equal(fallback.hovers[0].tRaw, 5)
  assert.match(fallback.hovers[0].why, /按 hover_log 插入时刻回退/)
  // a log beyond the timeline end is clamped and dropped if degenerate
  r.dynamic.hover_log = [{ bird_id: 4, t_hover: 28, duration: 6 }]
  const late = buildExplain(r)
  assert.equal(late.hovers[0].t1, 30)
  r.dynamic.hover_log = [{ bird_id: 4, t_hover: 34, duration: 6 }]
  assert.equal(buildExplain(r).hovers.length, 0)
})

test('many real holds: pairing keeps timeline order, events stay capped and preserve all hovers', () => {
  // 14 holds (the backend resolve_birds max_iter) of 6 s at x=8,16,...,112.
  const tl = [
    [0, 0, 0, 0],
    [0, 6, 0, 1],
    [0, 12, 0, 2],
  ]
  let x = 0
  let t = 2
  for (let k = 0; k < 14; k++) {
    for (let j = 1; j <= 8; j++) {
      const tt = t + j * 0.5
      tl.push([x + 2 * (tt - t), 12, 0, Number(tt.toFixed(2))])
    }
    x += 8
    t += 4
    tl.push([x, 12, 0, Number((t + 6).toFixed(2))]) // hold start+6
    t += 6
  }
  tl.push([x, 8, 0, t + 1], [x, 4, 0, t + 2], [x, 0, 0, t + 3]) // landing x=112 at t=142..145
  const rawLogs = []
  const scrambled = [13, 4, 9, 0, 11, 2, 7, 12, 1, 8, 5, 10, 3, 6]
  for (const k of scrambled) {
    const tHold = 6 + 10 * k
    rawLogs.push({ bird_id: 1, t_hover: tHold + 12, duration: 6.0, reason: 'bird intercept' })
  }
  const r = fixtureE({
    start: [0, 0],
    goal: [112, 0],
    timeline: tl,
    trees: [[50, 8, 0, 5, 30]], // timeline clearance 3.0 at x=50 (t=63); direct min 3.0 → blocked
    metrics: { path_length: 136, flight_time: 145, energy: 40, battery_pct: -2.3, min_clearance: 3.0, success: true, arrived: true },
    decision: { segments: [[0, 145, 'DETOUR', 'warning-level risk']] },
    birds: [{ id: 1, spawn_t: 0, x0: 112, y0: 20, z0: 0, vx: 0, vy: 0, vz: 0, radius: 0.5 }],
    dynamic: {
      hover_log: rawLogs,
      birds: [{ bird_id: 1, min_distance: 7.0, t: 136.0 }],
      min_distance: 7.0,
      events: [],
      unresolved: false,
    },
    outcome: 'RETURN',
    action: 'RTH',
    outcome_label: '中止任务并返航',
    action_label: '返航保护',
    failure_code: 'BATTERY',
    failure_reason: '电量不足：到达后预计剩余 -2.3%，低于返航余量；保护动作：中止任务并返航（RTH）',
    outcome_reason: '电量不足：到达后预计剩余 -2.3%，低于返航余量；保护动作：中止任务并返航（RTH）',
    search: { mode: '3d', order: [], trace: [], expanded: 500, open_peak: 120 },
    plan: { success: true, elapsed_ms: 50 },
  })
  const m = buildExplain(r)
  assert.equal(m.hovers.length, 14)
  for (let k = 0; k < 14; k++) {
    assert.equal(m.hovers[k].t0, 6 + 10 * k)
    assert.equal(m.hovers[k].t1, 12 + 10 * k)
    assert.equal(m.hovers[k].tRaw, 18 + 10 * k)
    assert.equal(m.hovers[k].source, 'timeline')
    assert.equal(m.hovers[k].duration, 6)
    assert.equal(m.hovers[k].passDistance, 7)
  }
  close(m.clearance.min, 3.0, 0.011)
  assert.equal(m.clearance.minAt.t, 63)
  assert.equal(m.direct.blocked, true)
  assert.equal(m.direct.blockedBy, 'TREE')

  assert.ok(m.events.length <= 20, `events cap: ${m.events.length}`)
  assert.equal(m.events.length, 20)
  const hoverEvents = m.events.filter((e) => e.kind === 'hover')
  assert.equal(hoverEvents.length, 14, 'every real hover window has an event')
  assert.deepEqual(hoverEvents.map((e) => e.t), m.hovers.map((h) => h.t0))
  assert.ok(m.events.some((e) => e.kind === 'return' && e.t === 145))
  assert.ok(!m.events.some((e) => e.kind === 'landing'), 'failure replaces the landing event')
  assert.equal(new Set(m.events.map((e) => e.id)).size, m.events.length)
  for (let i = 1; i < m.events.length; i++) assert.ok(m.events[i].t >= m.events[i - 1].t)

  // failure finding + 2.5D-style failure tour stay consistent
  assert.equal(m.failure.code, 'BATTERY')
  assert.equal(m.findings[0].kind, 'failure')
  const tour = checkTourShape(m)
  assert.ok(tour.some((s) => s.id === 'hover'))
  const outcomeStep = tour.find((s) => s.id === 'outcome')
  assert.match(outcomeStep.text, /电量不足/)
  assert.match(outcomeStep.text, /RTH/)
  assert.match(outcomeStep.text, /最小净空 3\.00 m/)
  assert.equal((outcomeStep.text.match(/电量不足/g) || []).length, 1, 'failure reason is not duplicated')
})

// ---------------------------------------------------------------------------
// 6. failure / 2.5D / missing-field robustness
// ---------------------------------------------------------------------------

test('no-solution result: clearance null/empty, RETURN segment trigger, failure findings/events, 5-step tour', () => {
  const r = fixtureB() // no timeline, NO_SOLUTION, tree blocks direct
  const m = buildExplain(r)
  assert.equal(m.outcome, 'RETURN')
  assert.equal(m.failure.code, 'NO_SOLUTION')
  assert.equal(m.failure.title, '无可用航路（返航）')
  assert.equal(m.clearance.min, null)
  assert.deepEqual(m.clearance.profile, [])
  assert.equal(m.clearance.minAt, null)
  assert.equal(m.clearance.obstacle, null)
  assert.equal(m.clearance.margin, null)
  assert.equal(m.clearance.metricsMin, null)
  assert.equal(m.clearance.aligned, null)
  assert.equal(m.clearance.computedMin, null)
  assert.equal(m.duration, 0)
  assert.equal(m.hovers.length, 0)
  assert.equal(m.birds.conflicts.length, 0)
  assert.equal(m.birds.stats.length, 0)

  assert.equal(m.segments.length, 1)
  const seg = m.segments[0]
  assert.equal(seg.behavior, 'RETURN')
  assert.equal(seg.behaviorLabel, '返航/中止')
  assert.equal(seg.badge, '返航/中止')
  assert.equal(seg.tone, 'danger')
  assert.equal(seg.minClearance, null)
  assert.equal(seg.minAt, null)
  assert.equal(seg.trigger.type, 'none', 'NO_SOLUTION maps to trigger type none, with failureCode attached')
  assert.equal(seg.trigger.failureCode, 'NO_SOLUTION')
  assert.match(seg.trigger.text, /无路径/)
  assert.match(seg.why.headline, /返航\/中止/)
  assert.ok(seg.why.rows.some((row) => /无路径/.test(row.value)))
  assert.ok(seg.why.rows.some((row) => /RTH|返航保护/.test(row.value)))

  // findings: failure (high) + direct conflict
  assert.equal(m.findings[0].kind, 'failure')
  assert.equal(m.findings[0].strength, 'high')
  assert.match(m.findings[0].title, /中止任务并返航（RTH）/)
  assert.match(m.findings[0].detail, /无路径/)
  assert.ok(m.findings.some((f) => f.kind === 'direct' && f.strength === 'high'))

  // events: direct reference + termination (no take-off / landing without a timeline)
  assert.deepEqual(m.events.map((e) => e.kind), ['direct', 'return'])
  assert.equal(m.events[1].kind, 'return')
  assert.match(m.events[1].title, /中止任务并返航/)
  assert.match(m.events[1].short, /无可行航路/)

  // 5–7 steps / 30 s; no replay data → t = 0
  const tour = checkTourShape(m, { min: 5, max: 7 })
  assert.ok(tour.length === 5)
  assert.deepEqual(tour.map((s) => s.id), ['environment', 'direct', 'search', 'failure', 'outcome'])
  for (const s of tour) assert.equal(s.t, 0)
  assert.match(tour.find((s) => s.id === 'failure').text, /失败原因/)
  assert.match(tour.find((s) => s.id === 'outcome').text, /中止任务并返航/)
  // buildTour is callable standalone and returns the same plan
  assert.deepEqual(buildTour(m, r), m.tour)
})

test('2.5D-like failure: search label, failure block, no landing event, hover text respects failure priority', () => {
  const r = fixtureE({
    outcome: 'RETURN',
    action: 'RTH',
    outcome_label: '中止任务并返航',
    action_label: '返航保护',
    failure_code: 'BATTERY',
    failure_reason: '电量不足：到达后预计剩余 -2.3%，低于返航余量；保护动作：中止任务并返航（RTH）',
    outcome_reason: '电量不足：到达后预计剩余 -2.3%，低于返航余量；保护动作：中止任务并返航（RTH）',
    metrics: { path_length: 84, flight_time: 25, energy: 1.5, battery_pct: -2.3, min_clearance: 25.0, success: true, arrived: true },
    search: { mode: '2.5d', total: 42, stride: 1, order: [[0, 12], [1, 12]], trace: [[0, 12, 0, 0, 6, 0, 0, 8, 0]], expanded: 40, open_peak: 9 },
    plan: { success: true, elapsed_ms: 80 },
  })
  // give the bird a conflict (passing inside the threshold) so unresolved is true
  r.birds = [{ id: 1, spawn_t: 10, x0: 40, y0: 16, z0: 20, vx: 0, vy: 0, vz: -5, radius: 0.5 }]
  r.dynamic = {
    hover_log: [{ bird_id: 1, t_hover: 12.0, duration: 6.0, reason: 'bird intercept' }],
    birds: [{ bird_id: 1, min_distance: 3.0, t: 14.0 }],
    min_distance: 3.0,
    events: [{ bird_id: 1, t: 14.0, distance: 3.0 }],
    unresolved: true,
  }
  const m = buildExplain(r)
  assert.equal(m.planner, '2.5d')
  assert.equal(m.plannerLabel, '2.5D A*+APF')
  assert.match(m.search.summaryText, /2\.5D A\*\+APF/)
  assert.equal(m.search.expanded, 40)
  assert.equal(m.search.searchTotal, 42)
  assert.equal(m.search.orderCount, 2)
  assert.equal(m.search.traceCount, 1)
  assert.equal(m.failure.code, 'BATTERY')
  assert.equal(m.failure.title, '电量不足')
  assert.equal(m.findings[0].kind, 'failure')
  assert.match(m.findings[0].detail, /飞鸟冲突未消解/)
  assert.equal(m.birds.unresolved, true)
  // hover pass distance 3.0 < 5.5 → actualPass false, why reports the shortfall
  assert.equal(m.hovers[0].passDistance, 3)
  assert.equal(m.hovers[0].actualPass, false)
  assert.match(m.hovers[0].why, /仍低于阈值 5\.50 m（差 2\.50 m）/)
  assert.match(m.hovers[0].why, /未消解/)
  // failure replaces landing; last event is return at mission end
  assert.ok(!m.events.some((e) => e.kind === 'landing'))
  const ret = m.events[m.events.length - 1]
  assert.equal(ret.kind, 'return')
  assert.equal(ret.t, 25)
  assert.match(ret.short, /电量不足/)
  // tour: 7 steps, failure is the main cause (not HOLD), no duplicate "电量不足"
  const tour = checkTourShape(m)
  assert.equal(tour.length, 7)
  assert.equal(tour.find((s) => s.id === 'outcome').title, '结论与保护动作')
  const outcomeText = tour.find((s) => s.id === 'outcome').text
  assert.match(outcomeText, /中止任务并返航/)
  assert.match(outcomeText, /RTH/)
  assert.equal((outcomeText.match(/电量不足/g) || []).length, 1)
  const hoverText = tour.find((s) => s.id === 'hover').text
  assert.match(hoverText, /飞鸟冲突未完全消解/)
  assert.match(hoverText, /主因为电量不足/)
  assert.match(hoverText, /保护动作 RTH/)
  assert.ok(!/保护动作为悬停等待/.test(hoverText), 'battery failure outranks DYNAMIC (backend priority)')
  assert.equal(m.anomalies.length, 0, 'fixture timeline reaches its goal')
})

test('trajectory-end anomaly: a timeline that stops far from goal is flagged (2.5D APF case)', () => {
  const r = fixtureE()
  // stop the timeline at the first hold instead of the goal
  r.timeline = r.timeline.filter((p) => p[3] <= 18)
  r.trajectory = trajectoryOf(r.timeline)
  r.metrics = { path_length: 50, flight_time: 18, energy: 1, battery_pct: 90, min_clearance: 25, success: true, arrived: true }
  r.decision = { segments: [[0, 18, 'CRUISE', 'clearance ok']] }
  r.dynamic = { hover_log: [], birds: [], min_distance: null, events: [], unresolved: false }
  r.birds = []
  const m = buildExplain(r)
  assert.equal(m.timeline.reachedGoal, false)
  assert.ok(m.timeline.endDistanceToGoal >= 20, `endDistanceToGoal ${m.timeline.endDistanceToGoal}`)
  assert.equal(m.anomalies.length, 1)
  assert.equal(m.anomalies[0].id, 'trajectory-end')
  assert.match(m.anomalies[0].detail, /距 goal 水平/)
  const outcomeText = m.tour.find((s) => s.id === 'outcome').text
  assert.match(outcomeText, /注意：/)
  assert.match(outcomeText, /轨迹未收敛到终点|轨迹未抵达|距 goal 水平/)
})

test('missing / empty inputs never throw and always yield the documented shapes', () => {
  for (const input of [undefined, null, {}, { timeline: [] }, { metrics: {} }, { decision: {}, timeline: [[0, 0, 0, 0]] }]) {
    const m = buildExplain(input)
    assert.equal(typeof m, 'object')
    assert.equal(m.threshold, 5.5, 'default threshold')
    assert.equal(m.thresholdSource, 'default')
    assert.equal(m.agl, 12)
    assert.equal(m.duration, 0)
    assert.ok(m.obstacles && Array.isArray(m.obstacles.trees) && Array.isArray(m.obstacles.buildings) && Array.isArray(m.obstacles.nfz))
    assert.ok(m.clearance && Array.isArray(m.clearance.profile) && m.clearance.min === null)
    assert.ok(m.direct && m.direct.available === false && m.direct.blocked === false && m.direct.blockedBy === null)
    assert.ok(m.search && typeof m.search.summaryText === 'string')
    assert.ok(Array.isArray(m.segments) && Array.isArray(m.hovers) && Array.isArray(m.events) && Array.isArray(m.findings))
    assert.ok(m.birds && Array.isArray(m.birds.conflicts) && Array.isArray(m.birds.stats))
    assert.equal(m.failure, null)
    const tour = checkTourShape(m)
    assert.ok(tour.length >= 5 && tour.length <= 7)
    for (const s of tour) assert.equal(s.t, 0)
  }
  // standalone buildTour tolerates missing explain/result too
  const t = buildTour(null, null)
  assert.ok(t.length >= 5 && t.length <= 7)
  assert.equal(Number(t.reduce((s, x) => s + x.duration, 0).toFixed(2)), 30)
  for (const s of t) assert.equal(s.t, 0)
})

test('metrics.min_clearance missing: clearance is null/empty (never invented), segments still computed', () => {
  const r = fixtureA()
  r.metrics = { path_length: 100, flight_time: 20, energy: 2, battery_pct: 95, success: true, arrived: true }
  const m = buildExplain(r)
  assert.equal(m.clearance.min, null)
  assert.deepEqual(m.clearance.profile, [])
  assert.equal(m.clearance.minAt, null)
  assert.equal(m.clearance.obstacle, null)
  assert.equal(m.clearance.margin, null)
  assert.equal(m.clearance.aligned, null)
  close(m.clearance.computedMin, 3.0, 0.011, 'computed min is still exposed for traceability')
  // segment statistics are computed from the timeline independently of the metric gate
  close(m.segments[1].minClearance, 3.0, 0.011)
  assert.equal(m.segments[1].trigger.type, 'clearance')
  assert.equal(m.segments[0].trigger.type, 'clearance')
  // search.minClearance stays null rather than inventing a metric
  assert.equal(m.search.minClearance, null)
  assert.ok(!/最小净空/.test(m.search.summaryText))
  // events / findings handle the absent clearance block without crashing
  assert.ok(!m.events.some((e) => e.kind === 'minclear'))
  assert.ok(!m.findings.some((f) => f.kind === 'clearance'))
  const tour = checkTourShape(m)
  assert.ok(!tour.some((s) => s.id === 'clearance'))
})

test('threshold precedence: opts > safety.effective > safety number + 0.5 > default', () => {
  const base = { metrics: { min_clearance: 9.5 }, trees: [], nfz: [], timeline: [] }
  assert.equal(buildExplain({ ...base, safety: { requested: 5, effective: 5.5, vehicle_radius: 0.5 } }).threshold, 5.5)
  const eff = buildExplain({ ...base, safety: { requested: 5, effective: 5.5, vehicle_radius: 0.5 } }, { safetyThreshold: 7.25 })
  assert.equal(eff.threshold, 7.25)
  assert.equal(eff.thresholdSource, 'opts')
  assert.equal(buildExplain({ ...base, safety: { requested: 4 } }).threshold, 4.5)
  assert.equal(buildExplain({ ...base, safety: 5 }).threshold, 5.5)
  assert.equal(buildExplain({ ...base, safety: 5 }).thresholdSource, 'safety')
  assert.equal(buildExplain(base).threshold, 5.5)
  assert.equal(buildExplain(base).thresholdSource, 'default')
  // the resolved threshold drives margin / trigger classification
  const r = fixtureF()
  const strict = buildExplain(r, { safetyThreshold: 6.0 })
  assert.equal(strict.segments[2].trigger.type, 'clearance')
  close(strict.clearance.margin, 4.0 - 6.0, 0.011)
  // human-readable threshold note: composed from result.safety when available,
  // never an internal "safetyThreshold=..." parameter dump
  const natural = buildExplain(fixtureA(), { safetyThreshold: 5.5 })
  assert.equal(natural.thresholdSource, 'opts')
  assert.equal(natural.thresholdNote, '安全距离 5.0 + 机体半径 0.5 = 5.50 m')
  assert.ok(!/调用参数|safetyThreshold=/.test(natural.tour.find((s) => s.id === 'environment').text))
  const bare = buildExplain({ metrics: { min_clearance: 9.5 }, trees: [], nfz: [], timeline: [] }, { safetyThreshold: 7 })
  assert.equal(bare.thresholdNote, '安全判定阈值 7.00 m')
  const loose = buildExplain(r, { safetyThreshold: 2.0 })
  assert.equal(loose.clearance.margin, 2.0)
  // seg0 reason still triggers, seg2 reason still triggers; seg3 remains none
  assert.equal(loose.segments[3].trigger.type, 'none')
})

test('obstacle labels / indices are 0-based array indices traceable to result.trees[i]', () => {
  const r = fixtureA()
  const m = buildExplain(r)
  assert.equal(m.obstacles.trees.length, 2)
  assert.equal(m.obstacles.trees[0].label, '树 #1')
  assert.equal(m.obstacles.trees[1].label, '树 #2')
  assert.equal(m.obstacles.buildings[0].label, '建筑 #1')
  assert.equal(m.obstacles.trees[1].index, 1)
  assert.equal(m.obstacles.trees[1].x, r.trees[1][0])
  assert.equal(m.obstacles.trees[1].z, r.trees[1][1])
  close(m.obstacles.trees[1].top, r.trees[1][2] + r.trees[1][4], 1e-9)
  const nfzM = buildExplain(baseResult({ nfz: [[0, 40, 30], [60, -70, 26]] }))
  assert.equal(nfzM.obstacles.nfz[1].label, '禁飞区 #2')
  assert.equal(nfzM.obstacles.nfz[1].radius, 26)
  assert.equal(nfzM.obstacles.nfz[1].top, 1000)
})

// ---------------------------------------------------------------------------
// 7. integration contract consumed by ConsoleView / XrayPanel / xray.js
// ---------------------------------------------------------------------------

test('integration contract: direct.hit array, hover.position, anchor.t, why.rows and segment indexes', () => {
  const m = buildExplain(fixtureE())
  // ConsoleView.buildDirect indexes ex.hit as [x, y, z] for its marker/label
  const b = buildExplain(fixtureB())
  assert.ok(Array.isArray(b.direct.hit), 'blocked direct.hit is an array')
  assert.equal(b.direct.hit.length, 3)
  assert.equal(b.direct.hit[0], b.direct.hit.x)
  assert.ok(Number.isFinite(b.direct.hit[1]))
  assert.equal(b.direct.hit.kind, 'TREE')

  // xray.js buildPins reads h.position.x/y/z and h.duration / h.birdId
  const h = m.hovers[0]
  assert.deepEqual(h.position, { x: 40, y: 12, z: 0 })
  assert.ok(!Array.isArray(h.position))
  assert.equal(h.duration, 6)
  assert.equal(h.birdId, 1)

  // findings: {id, kind, title, detail, strength, t, anchor{x,y,z,t}}
  const hf = m.findings.find((f) => f.kind === 'hover' && /悬停等待飞鸟/.test(f.title))
  assert.ok(hf, 'hover finding present')
  assert.ok(hf.anchor && Number.isFinite(hf.anchor.t) && Number.isFinite(hf.anchor.x))
  assert.equal(hf.anchor.t, 12)
  const cf = buildExplain(fixtureA()).findings.find((f) => f.kind === 'clearance')
  assert.equal(cf.anchor.t, buildExplain(fixtureA()).clearance.minAt.t)

  // events: anchor {x,y,z,t} lets XrayPanel show "发生在 mm:ss" and seek
  const hev = m.events.find((e) => e.kind === 'hover')
  assert.ok(hev.anchor && hev.anchor.t === hev.t && hev.anchor.x === 40 && hev.anchor.y === 12)
  assert.equal(m.events.find((e) => e.kind === 'minclear').anchor.t, 7)
  assert.ok(m.events.every((e) => !e.anchor || Number.isFinite(e.anchor.t)), 'every spatial event anchor carries t')

  // segments are addressable by `selectedSegment` index & carry XrayPanel's why fields
  const seg = m.segments[1]
  assert.equal(seg.index, 1)
  assert.equal(m.segments[seg.index], seg)
  assert.equal(typeof seg.title, 'string')
  assert.equal(typeof seg.badge, 'string')
  assert.equal(typeof seg.why.headline, 'string')
  assert.equal(typeof seg.why.note, 'string')
  assert.ok(Array.isArray(seg.why.rows))
  for (const row of seg.why.rows) {
    assert.equal(typeof row.label, 'string')
    assert.equal(typeof row.value, 'string')
  }
  const hevSeg = m.events.find((e) => e.kind === 'hover')
  assert.equal(m.segments[hevSeg.segmentIndex].index, hevSeg.segmentIndex)

  // xray.js setSelectedSegment / buildRings read obstacle.{kind,index,x,z,radius,height,ground}
  const s2 = buildExplain(fixtureF()).segments[2]
  assert.equal(s2.obstacle.kind, 'TREE')
  assert.ok(Number.isFinite(s2.obstacle.ground))
  assert.ok(Number.isFinite(s2.obstacle.radius))
  assert.ok(Number.isFinite(s2.obstacle.height))
  assert.ok(s2.relatedObstacles.every((o) => Number.isFinite(o.ground) && Number.isFinite(o.index)))

  // xray.js buildPins reads clearance.minAt / clearance.min / clearance.obstacle
  const c = buildExplain(fixtureA()).clearance
  assert.ok(c.minAt && Number.isFinite(c.minAt.x) && Number.isFinite(c.minAt.y) && Number.isFinite(c.minAt.z))
  assert.ok(c.obstacle && Number.isFinite(c.obstacle.index))
})

test('buildExplain + buildTour are pure/deterministic and do not mutate the input', () => {
  const r = fixtureE()
  const snapshot = JSON.stringify(r)
  const m1 = buildExplain(r)
  const m2 = buildExplain(r)
  assert.equal(JSON.stringify(r), snapshot, 'input result is not mutated')
  assert.deepEqual(m1, m2, 'deterministic')
  assert.deepEqual(buildTour(m1, r), m1.tour)
  // no Vue/Three-style browser globals are required (pure Node import already proves this)
  assert.equal(typeof m1.tour[0].text, 'string')
})