import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPlayback,
  sampleAt,
  sampleFlightAt,
  behaviorAt,
  phaseAt,
  buildCues,
  cueAt,
  birdsAt,
} from './playback.js'

function syntheticResult() {
  return {
    timeline: [
      [0, 0, 0, 0],       // ground
      [0, 10, 0, 2],      // top of vertical take-off
      [10, 10, 0, 6],     // cruise
      [10, 10, 0, 12],    // hover hold
      [20, 10, 0, 18],    // cruise
      [20, 0, 0, 21],     // landing
    ],
    decision: {
      segments: [
        [0, 2, 'CRUISE', 'clearance ok'],
        [2, 6, 'DETOUR', 'warning-level risk'],
        [6, 12, 'HOVER', 'clearance below safety distance'],
        [12, 18, 'CRUISE', 'clearance ok'],
        [18, 21, 'CRUISE', 'clearance ok'],
      ],
    },
    dynamic: { hover_log: [{ bird_id: 1, t_hover: 6, duration: 6 }] },
    birds: [
      { id: 1, spawn_t: 5, x0: 0, y0: 10, z0: 0, vx: 0, vy: 0, vz: 2 },
      { id: 2, spawn_t: 30, x0: 0, y0: 10, z0: 0, vx: 2, vy: 0, vz: 0 },
    ],
  }
}

function longResult(duration = 122, hovers = []) {
  const pts = [0, 1, 5, 12, 40, 60, 80, 100, 112, 120, 121, 122].map((t, i) => [
    i * 10, i === 1 ? 20 : 40, i * 10, t,
  ])
  return {
    timeline: pts.filter((p) => p[3] <= duration),
    decision: { segments: [[0, duration, 'CRUISE', 'clearance ok']] },
    dynamic: { hover_log: hovers },
    birds: [],
  }
}

test('samples position, hover hold and phases', () => {
  const pb = buildPlayback(syntheticResult())
  assert.equal(pb.duration, 21)
  assert.equal(pb.takeoffEnd, 2)
  assert.equal(pb.landingStart, 18)

  const start = sampleAt(pb, 0)
  assert.equal(start.x, 0)
  assert.equal(start.y, 0)
  assert.equal(start.z, 0)
  assert.equal(start.t, 0)
  assert.equal(sampleAt(pb, 1).y, 5)
  assert.equal(sampleAt(pb, 4).x, 5)
  assert.equal(sampleAt(pb, 8).x, 10)
  assert.equal(sampleAt(pb, 8).y, 10)
  assert.equal(sampleAt(pb, 19.5).y, 5)
  assert.ok(sampleAt(pb, 100).t === 21, 't is clamped to duration')

  assert.equal(behaviorAt(pb, 8), 'HOVER')
  assert.equal(behaviorAt(pb, 4), 'DETOUR')
  assert.equal(phaseAt(pb, 1), 'TAKEOFF')
  assert.equal(phaseAt(pb, 10), '')
  assert.equal(phaseAt(pb, 19), 'LANDING')
})

test('heading stays finite and horizontal through hover', () => {
  const pb = buildPlayback(syntheticResult())
  for (const t of [0, 1, 8, 10, 21]) {
    const s = sampleAt(pb, t)
    assert.ok(Number.isFinite(s.heading.x) && Number.isFinite(s.heading.z))
    assert.ok(Math.hypot(s.heading.x, s.heading.z) > 0.9)
  }
  const hover = sampleAt(pb, 8)
  assert.ok(Math.abs(hover.heading.x) > 0.9)
})

test('cue sheet covers full time and avoids hover windows', () => {
  const pb = buildPlayback(longResult(122, [{ bird_id: 1, t_hover: 53, duration: 6 }]))
  const cues = buildCues(pb)
  assert.ok(cues.length >= 2)
  assert.equal(cues[0].t0, 0)
  assert.equal(cues[0].view, 'top')
  assert.equal(cues[cues.length - 1].t1, 122)
  for (let i = 1; i < cues.length; i++) assert.equal(cues[i].t0, cues[i - 1].t1)
  const profile = cues.find((c) => c.view === 'profile')
  assert.ok(profile, 'long mission should have a profile cue')
  const hover = pb.hovers[0]
  assert.ok(profile.t1 <= hover.t_hover - 0.6 || profile.t0 >= hover.t1 + 0.6)
  // bird-avoidance hover is directed to the top view
  assert.equal(cueAt(cues, 55).view, 'top')
  assert.equal(cueAt(cues, 0).view, 'top')
  assert.equal(cueAt(cues, 61).view, 'profile')
  assert.equal(cueAt(cues, 122).view, 'chase')
  for (let i = 1; i < cues.length - 1; i++) {
    assert.ok(cues[i].t1 - cues[i].t0 >= 2, 'middle beats should not be shorter than 2 s')
  }
})

test('hover_log overrides static decision behavior', () => {
  const pb = buildPlayback(longResult(122, [{ bird_id: 1, t_hover: 53, duration: 6 }]))
  assert.equal(behaviorAt(pb, 50), 'CRUISE')
  assert.equal(behaviorAt(pb, 55), 'HOVER')
  assert.equal(behaviorAt(pb, 61), 'CRUISE')
})

test('decision HOVER without a real hold is shown as detour', () => {
  const res = longResult(122, [])
  res.decision.segments = [[0, 122, 'HOVER', 'clearance below safety distance']]
  const pb = buildPlayback(res)
  assert.equal(behaviorAt(pb, 50), 'DETOUR')
})

test('short missions use a single chase cue', () => {
  const pb = buildPlayback({ timeline: [[0, 0, 0, 0], [10, 0, 0, 3]], decision: { segments: [] } })
  assert.deepEqual(buildCues(pb), [{ t0: 0, t1: 3, view: 'chase' }])
})

test('birds respect spawn time', () => {
  const res = syntheticResult()
  assert.equal(birdsAt(res, 4).length, 0)
  const at6 = birdsAt(res, 6)
  assert.equal(at6.length, 1)
  assert.equal(at6[0].z, 2)
  assert.equal(birdsAt(res, 31).length, 2)
})

test('sampleFlightAt passes through waypoints and keeps hover holds still', () => {
  const res = syntheticResult()
  const pb = buildPlayback(res)
  for (const [x, y, z, t] of res.timeline) {
    const s = sampleFlightAt(pb, t)
    assert.ok(Math.abs(s.x - x) < 1e-6, `x at ${t}`)
    assert.ok(Math.abs(s.y - y) < 1e-6, `y at ${t}`)
    assert.ok(Math.abs(s.z - z) < 1e-6, `z at ${t}`)
  }
  for (let t = 6.05; t <= 11.95; t += 0.25) {
    const s = sampleFlightAt(pb, t)
    assert.ok(Math.abs(s.x - 10) < 1e-6)
    assert.ok(Math.abs(s.y - 10) < 1e-6)
    assert.ok(Math.abs(s.z) < 1e-6)
    assert.ok(Math.abs(s.speed) < 1e-6)
  }
  // Vertical take-off / landing: monotone, no PCHIP overshoot.
  let prevY = -1
  for (let t = 0; t <= 2; t += 0.05) {
    const s = sampleFlightAt(pb, t)
    assert.ok(s.y >= prevY - 1e-9)
    assert.ok(s.y <= 10 + 1e-6)
    prevY = s.y
  }
  prevY = 11
  for (let t = 18; t <= 21; t += 0.05) {
    const s = sampleFlightAt(pb, t)
    assert.ok(s.y <= prevY + 1e-9)
    assert.ok(s.y >= -1e-6)
    prevY = s.y
  }
})

test('sampleFlightAt gives smooth velocity, heading and yaw rate', () => {
  const res = longResult(122, [])
  const pb = buildPlayback(res)
  let prev = sampleFlightAt(pb, 0)
  for (let t = 0.1; t <= 122; t += 0.1) {
    const s = sampleFlightAt(pb, t)
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ax', 'ay', 'az', 'yaw', 'yawRate', 'speed']) {
      assert.ok(Number.isFinite(s[k]), `${k} finite at ${t}`)
    }
    // No frame-to-frame teleport in the smooth flight sample.
    assert.ok(Math.hypot(s.x - prev.x, s.y - prev.y, s.z - prev.z) < 3.5, `jump at ${t}`)
    assert.ok(Math.abs(s.yawRate) < 1.2, `yawRate bounded at ${t}`)
    assert.ok(Math.hypot(s.heading.x, s.heading.z) > 0.99)
    prev = s
  }
})

test('hover windows follow shifted final timeline (log times are insertion-time)', () => {
  const res = {
    timeline: [
      [0, 0, 0, 0],
      [0, 10, 0, 2],
      [10, 10, 0, 10],
      [10, 10, 0, 16],
      [20, 10, 0, 24],
      [20, 10, 0, 30],
      [20, 0, 0, 34],
    ],
    decision: { segments: [[0, 34, 'CRUISE', 'clearance ok']] },
    // second hover was logged at its insertion time (18) before the first
    // hover at 10 shifted it by 6 s in the final timeline.
    dynamic: { hover_log: [{ bird_id: 1, t_hover: 10, duration: 6 }, { bird_id: 2, t_hover: 18, duration: 6 }] },
  }
  const pb = buildPlayback(res)
  assert.equal(pb.hovers.length, 2)
  assert.equal(pb.hovers[0].bird_id, 1)
  assert.ok(Math.abs(pb.hovers[0].t_hover - 10) < 1e-6)
  assert.equal(pb.hovers[1].bird_id, 2)
  assert.ok(Math.abs(pb.hovers[1].t_hover - 24) < 1e-6)
  assert.ok(Math.abs(pb.hovers[1].t1 - 30) < 1e-6)
  assert.equal(behaviorAt(pb, 13), 'HOVER')
  assert.equal(behaviorAt(pb, 27), 'HOVER')
  assert.equal(behaviorAt(pb, 20), 'CRUISE')
  assert.equal(cueAt(buildCues(pb), 27).view, 'top')
})

test('sampleFlightAt keeps take-off horizontal position fixed', () => {
  const res = syntheticResult()
  const pb = buildPlayback(res)
  for (let t = 0.05; t <= 2; t += 0.1) {
    const s = sampleFlightAt(pb, t)
    assert.ok(Math.abs(s.x) < 1e-6)
    assert.ok(Math.abs(s.z) < 1e-6)
    assert.ok(s.vy > 0, `climbing during take-off at ${t}`)
  }
})