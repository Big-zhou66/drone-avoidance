// Visual bird motion for the mission replay (pure JS, no Vue / Three imports).
//
// The backend keeps its nominal straight-line birds, risk assessment, metrics
// and hover_log untouched.  This module builds *visual* trajectories for the
// replay so that birds never clip terrain, tree crowns, buildings, the UAV or
// each other, and so that a recorded hover actually looks caused by the bird:
//
//   - non-hover birds follow their nominal straight line but glide smoothly
//     over terrain / canopy / buildings;
//   - birds listed in hover_log rendezvous with the hovering UAV (about 7-9 m
//     lateral stand-off, circling the UAV during the real hold window);
//   - everything is sampled at 0.1 s, safety-projected and smoothed.
//
// Important backend quirk handled here: `hover_log.t_hover` is the time of the
// pause *when it was inserted*.  Later pauses inserted earlier in the timeline
// shift that hold forward (default seed: log says bird2@39.18 / bird4@64.19,
// but the real timeline holds are 45.18-51.18 and 76.19-82.19).  We therefore
// detect the real stationary plateaus in `result.timeline` and pair them with
// the raw hover_log entries (both sorted ascending); if detection fails we
// fall back to the raw log times.  `resolveHoverWindows()` is exported so the
// HUD / camera cue sheet can use the same resolved windows.
//
// Public API:
//   buildBirdMotion({ result, terrainAt, trees, buildings, droneAt, duration,
//                     headingAt, options }) -> motion
//   verifyBirdMotion(motion, env, opts) -> diagnostic report
//   resolveHoverWindows(result, opts) -> { hovers, plateaus, rawLogs }
//
// motion = {
//   duration,
//   at(t) -> [{ id, x, y, z, vx, vy, vz }]  // visible birds, sorted by id
//   spawnPosition(id) -> { x, y, z } | null // safe static spawn point
//   spawnTime(id) -> number | null           // visual spawn time (s)
//   tracks: [{ id, hover, spawnTime, spawnPosition, hovers, samples }]
//   hovers: [{ birdId, t0, t1, tRaw, source, duration }]
//   stats: { buildMs, birdCount, sampleStep, sampleCount, ... }
// }
//
// Units: metres, seconds, world x/z horizontal, +y up.  `trees` / `buildings`
// entries are [x, z, ground, radius, height] (objects with those fields are
// accepted too); `top = ground + height`.

const STEP = 0.1

const BUILD_DEFAULTS = {
  // safety targets (with slack over the hard acceptance limits, see verify)
  terrainMargin: 5.4,        // hard limit 4.5
  obstacleHoriz: 2.9,        // hard limit 1.4 (beyond obstacle radius)
  obstacleVert: 2.9,         // hard limit 2.2 (above obstacle top)
  droneMargin: 7.3,          // hard limit 6.2
  birdBirdMargin: 4.6,       // hard limit 3.2
  // hover rendezvous
  hoverRadius: 7.5,          // horizontal stand-off from the UAV
  hoverVertical: 1.9,        // vertical offset above the UAV -> 3D dist 7.74
  hoverPad: 0.8,             // circle this much before / after the hold window
  clusterGap: 40,            // merge holds of one bird separated by <= this (s)
  clusterCenterDist: 25,     // ... and with drone hover centres this close (m)
  earlyOrbitGap: 20,         // long pre-hover wait -> circle the UAV from arrival
  approachSpeed: 6.0,        // preferred average approach speed (m/s)
  maxApproachSpeed: 7.8,     // above this we move the spawn point closer
  maxAdvance: 10.0,          // advance visual spawn by at most ~10 s
  lookahead: 2.0,            // pre-climb before terrain / canopy (s)
  maxClimbRate: 4.2,         // vertical profile slope limit (m/s)
  maxDescentRate: 4.2,       // vertical profile slope limit (m/s)
  iterations: 12,
  smoothIterations: 8,
  departureTau: 1.0,
  departureClear: 11.0,
}

const VERIFY_DEFAULTS = {
  step: 0.1,
  terrain: 4.5,
  obstacleHoriz: 1.4,
  obstacleVert: 2.2,
  drone: 6.2,
  birdBird: 3.2,
  hoverMin: 7.0,
  hoverMax: 9.0,
  // Hard hover/geometry limits are strict; speed/accel are relaxed to realistic
  // bird maneuver bounds: cruise is 2-9 m/s, peak ~10.5 m/s and ~20-25 m/s^2
  // (2-2.5 g) for a raptor/corvid escape burst.  No 0.1 s step may exceed 1.25 m.
  maxSpeed: 12.0,
  maxAccel: 25.0,
  maxStepSpeed: 12.5,
  maxJump: 1.3,
  spawnTolerance: 0.05,
}

// ---------------------------------------------------------------------------
// small math helpers
// ---------------------------------------------------------------------------

const TWO_PI = Math.PI * 2
const HALF_PI = Math.PI / 2

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function lerp(a, b, f) {
  return a + (b - a) * f
}

function smooth01(u) {
  const x = clamp(u, 0, 1)
  return x * x * (3 - 2 * x)
}

function wrapAngle(a) {
  let x = a % TWO_PI
  if (x > Math.PI) x -= TWO_PI
  if (x <= -Math.PI) x += TWO_PI
  return x
}

function angleDelta(from, to) {
  return wrapAngle(to - from)
}

function angDist(a, b) {
  return Math.abs(wrapAngle(a - b))
}

function unit2(x, z) {
  const n = Math.hypot(x, z)
  if (n < 1e-9) return { x: 0, z: 1 }
  return { x: x / n, z: z / n }
}

function dist3(ax, ay, az, bx, by, bz) {
  return Math.hypot(ax - bx, ay - by, az - bz)
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}

// ---------------------------------------------------------------------------
// timeline / drone / heading defaults
// ---------------------------------------------------------------------------

function parseTimeline(raw) {
  const out = []
  for (const p of raw || []) {
    let x, y, z, t
    if (Array.isArray(p)) {
      x = Number(p[0]); y = Number(p[1]); z = Number(p[2]); t = Number(p[3])
    } else if (p && typeof p === 'object') {
      x = Number(p.x); y = Number(p.y); z = Number(p.z); t = Number(p.t)
    } else continue
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(t)) {
      out.push({ x, y, z, t })
    }
  }
  out.sort((a, b) => a.t - b.t)
  return out
}

function makeTimelineDroneAt(points, duration) {
  const lastT = points.length ? points[points.length - 1].t : 0
  const end = Number.isFinite(duration) && duration > 0 ? Math.min(duration, lastT) : lastT
  return function droneAt(t) {
    if (!points.length) return { x: 0, y: 0, z: 0 }
    const tt = clamp(Number.isFinite(t) ? t : 0, 0, lastT)
    let lo = 0
    let hi = points.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (points[mid].t < tt) lo = mid + 1
      else hi = mid
    }
    const b = points[lo]
    if (lo === 0) return { x: b.x, y: b.y, z: b.z }
    const a = points[lo - 1]
    const span = b.t - a.t
    const f = span > 1e-9 ? clamp((tt - a.t) / span, 0, 1) : 0
    return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f) }
  }
}

function makeDefaultHeadingAt(droneAt, duration) {
  return function headingAt(t) {
    // Long look-ahead keeps the heading stable through hover holds and the
    // vertical take-off / landing legs (same idea as the replay camera).
    for (const look of [0.8, 1.8, 3.5, 8, 20, 45]) {
      const a = droneAt(Math.min(duration, t + look))
      const b = droneAt(Math.max(0, t - look))
      const dx = a.x - b.x
      const dz = a.z - b.z
      const n = Math.hypot(dx, dz)
      if (n > 1.2) return { x: dx / n, z: dz / n }
    }
    return { x: 0, z: 1 }
  }
}

// ---------------------------------------------------------------------------
// terrain & obstacles
// ---------------------------------------------------------------------------

function makeTerrainAtFromResult(result) {
  const grid = result?.terrain?.heights
  const extent = Number(result?.terrain?.extent)
  if (!Array.isArray(grid) || !grid.length || !grid[0] || !Number.isFinite(extent)) {
    return () => 0
  }
  const N = grid.length
  const M = grid[0].length
  const span = 2 * extent
  // Matches ConsoleView.terrainAt: nearest cell, clamped at the map border.
  return function terrainAt(x, z) {
    const gi = clamp(Math.round(((x + extent) / span) * (N - 1)), 0, N - 1)
    const gj = clamp(Math.round(((z + extent) / span) * (M - 1)), 0, M - 1)
    return Number(grid[gi][gj]) || 0
  }
}

function normalizeObstacles(list, defaultKind) {
  const out = []
  for (const raw of list || []) {
    let x, z, ground, radius, height, top, kind = defaultKind
    if (Array.isArray(raw)) {
      x = Number(raw[0]); z = Number(raw[1]); ground = Number(raw[2])
      radius = Number(raw[3]); height = Number(raw[4])
    } else if (raw && typeof raw === 'object') {
      x = Number(raw.x); z = Number(raw.z)
      ground = Number.isFinite(Number(raw.ground)) ? Number(raw.ground) : 0
      radius = Number(raw.radius ?? raw.r)
      height = Number(raw.height ?? raw.h)
      top = Number.isFinite(Number(raw.top)) ? Number(raw.top) : undefined
      if (raw.kind) kind = raw.kind === 'BUILDING' || raw.kind === 'building' ? 'building' : 'tree'
    } else continue
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius <= 0) continue
    if (!Number.isFinite(top)) {
      if (!Number.isFinite(ground)) ground = 0
      if (!Number.isFinite(height)) height = 30
      top = ground + height
    }
    out.push({ kind, x, z, ground: Number.isFinite(ground) ? ground : 0, radius, height: Number.isFinite(height) ? height : top - ground, top })
  }
  return out
}

// Uniform-grid index over obstacles.  An obstacle is inserted into every cell
// touched by its padded bounding box, so a single-cell lookup returns every
// obstacle that can possibly be within (radius + pad) of a point.
function makeObstacleField(obstacles, cellSize = 24, pad = 8) {
  const cells = new Map()
  const insert = (ix, iz, o) => {
    const key = ix + ',' + iz
    let bucket = cells.get(key)
    if (!bucket) { bucket = []; cells.set(key, bucket) }
    bucket.push(o)
  }
  for (const o of obstacles) {
    const reach = o.radius + pad
    const x0 = Math.floor((o.x - reach) / cellSize)
    const x1 = Math.floor((o.x + reach) / cellSize)
    const z0 = Math.floor((o.z - reach) / cellSize)
    const z1 = Math.floor((o.z + reach) / cellSize)
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) insert(ix, iz, o)
  }
  return {
    obstacles,
    query(x, z) {
      return cells.get(Math.floor(x / cellSize) + ',' + Math.floor(z / cellSize)) || EMPTY
    },
  }
}

const EMPTY = []

function normalizeEnv(input = {}) {
  if (input && input._normalized) return input
  const result = input.result || {}
  const timeline = parseTimeline(result.timeline)
  let duration = Number(input.duration)
  if (!Number.isFinite(duration) || duration <= 0) {
    duration = timeline.length ? timeline[timeline.length - 1].t : 0
  }
  duration = Math.max(0, duration)

  let terrainAt = input.terrainAt
  if (typeof terrainAt !== 'function') terrainAt = makeTerrainAtFromResult(result)

  const trees = normalizeObstacles(input.trees !== undefined && input.trees !== null ? input.trees : result.trees, 'tree')
  const buildings = normalizeObstacles(input.buildings !== undefined && input.buildings !== null ? input.buildings : result.buildings, 'building')
  const obstacles = trees.concat(buildings)
  const field = makeObstacleField(obstacles)

  let droneAt = input.droneAt
  if (typeof droneAt !== 'function') droneAt = makeTimelineDroneAt(timeline, duration)
  const rawDroneAt = droneAt
  const durationSafe = duration
  const drone = (t) => {
    const tt = clamp(Number.isFinite(t) ? t : 0, 0, durationSafe)
    try {
      const p = rawDroneAt(tt)
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) return p
    } catch { /* fall through */ }
    return { x: 0, y: 0, z: 0 }
  }
  const headingAt = typeof input.headingAt === 'function'
    ? input.headingAt
    : makeDefaultHeadingAt(drone, duration)

  return {
    _normalized: true,
    result,
    timeline,
    duration,
    terrainAt,
    trees,
    buildings,
    obstacles,
    field,
    droneAt: drone,
    headingAt,
    // keep the original inputs too so verifyBirdMotion can rebuild if needed
    raw: input,
  }
}

// ---------------------------------------------------------------------------
// real hover windows (timeline plateaus paired with raw hover_log)
// ---------------------------------------------------------------------------

/**
 * Detect real hold windows and pair them with hover_log entries.
 *
 * hover_log.t_hover is the time at insertion time; later pauses inserted
 * earlier shift the hold forward.  We detect the stationary plateaus in the
 * final timeline (adjacent samples with the same xyz and dt >= 1.5 s), sort
 * both plateaus and raw log entries ascending and pair them 1:1 by bird id.
 * If no plateau matches, the raw log time is used as a fallback.
 */
export function resolveHoverWindows(result, opts = {}) {
  const duration = Number.isFinite(Number(opts.duration)) && Number(opts.duration) > 0
    ? Number(opts.duration)
    : (() => {
        const tl = parseTimeline(result?.timeline)
        return tl.length ? tl[tl.length - 1].t : 0
      })()

  // explicit override (useful for tests / callers that already resolved holds)
  const explicit = opts.hoverWindows || result?.hoverWindows
  if (Array.isArray(explicit)) {
    const hovers = []
    for (const h of explicit) {
      if (!h) continue
      const birdId = Number(h.birdId ?? h.bird_id)
      let t0 = Number(h.t0 ?? h.t_hover)
      let t1 = Number(h.t1)
      if (!Number.isFinite(t1)) {
        t1 = t0 + Number(h.duration ?? 0)
      }
      if (!Number.isFinite(birdId) || !Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) continue
      if (t0 >= duration - 0.05) continue
      hovers.push({
        birdId,
        t0: Math.max(0, t0),
        t1: Math.min(duration, t1),
        tRaw: Number.isFinite(Number(h.tRaw ?? h.t_hover)) ? Number(h.tRaw ?? h.t_hover) : t0,
        source: 'explicit',
      })
    }
    hovers.sort((a, b) => a.t0 - b.t0 || a.birdId - b.birdId)
    return { hovers, plateaus: [], rawLogs: [] }
  }

  const player = parseTimeline(result?.timeline)

  // -- detect stationary plateaus -------------------------------------------
  // Adjacent timeline points with (almost) identical xyz and dt >= 1.5 s are
  // real hold segments (the backend inserts a duplicated timeline point).
  const plateaus = []
  for (let i = 1; i < player.length; i++) {
    const a = player[i - 1]
    const b = player[i]
    const dt = b.t - a.t
    const moved = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    if (dt >= 1.5 && moved <= 0.08) {
      const prev = plateaus[plateaus.length - 1]
      if (prev && Math.abs(prev.t1 - a.t) <= 0.06 && Math.hypot(prev.x - a.x, prev.y - a.y, prev.z - a.z) <= 0.15) {
        prev.t1 = b.t
      } else {
        plateaus.push({ t0: a.t, t1: b.t, x: a.x, y: a.y, z: a.z })
      }
    }
  }

  // -- raw log entries --------------------------------------------------------
  const rawLogs = []
  const logsRaw = Array.isArray(result?.dynamic?.hover_log) ? result.dynamic.hover_log : []
  logsRaw.forEach((h, idx) => {
    if (!h) return
    const birdId = Number(h.bird_id ?? h.birdId)
    const tHover = Number(h.t_hover ?? h.t0)
    const durationH = Number(h.duration ?? h.dur ?? 0)
    if (!Number.isFinite(birdId) || !Number.isFinite(tHover) || !Number.isFinite(durationH) || durationH <= 0) return
    rawLogs.push({ birdId, tHover, duration: durationH, idx })
  })

  // Keep only plateaus whose length is compatible with a logged hold length.
  const loggedDurations = new Set(rawLogs.map((l) => Math.round(l.duration * 10) / 10))
  const candidatePlateaus = plateaus.filter((p) => {
    if (p.t0 >= duration - 0.05) return false
    if (!loggedDurations.size) return true
    const dur = p.t1 - p.t0
    for (const d of loggedDurations) if (Math.abs(dur - d) <= 0.35) return true
    return false
  })

  // -- sorted 1:1 pairing -----------------------------------------------------
  const logsSorted = rawLogs.slice().sort((a, b) => a.tHover - b.tHover || a.idx - b.idx)
  const plateausSorted = candidatePlateaus.slice().sort((a, b) => a.t0 - b.t0)
  const paired = Math.min(logsSorted.length, plateausSorted.length)
  const hovers = []

  for (let i = 0; i < paired; i++) {
    const log = logsSorted[i]
    const pl = plateausSorted[i]
    const t0 = Math.max(0, pl.t0)
    const t1 = Math.min(duration, pl.t1)
    if (t1 <= t0 + 0.2) continue
    hovers.push({ birdId: log.birdId, t0, t1, tRaw: log.tHover, source: 'timeline' })
  }
  // Unpaired log entries fall back to the raw insertion-time window.
  for (let i = paired; i < logsSorted.length; i++) {
    const log = logsSorted[i]
    if (log.tHover >= duration - 0.05) continue
    const t0 = Math.max(0, log.tHover)
    const t1 = Math.min(duration, log.tHover + log.duration)
    if (t1 <= t0 + 0.2) continue
    hovers.push({ birdId: log.birdId, t0, t1, tRaw: log.tHover, source: 'log' })
  }

  hovers.sort((a, b) => a.t0 - b.t0 || a.birdId - b.birdId)
  return { hovers, plateaus: plateausSorted, rawLogs }
}

// ---------------------------------------------------------------------------
// grid helpers
// ---------------------------------------------------------------------------

function buildTimes(duration, step) {
  const times = []
  if (!(duration > 0)) return { times: [0], duration: 0 }
  const n = Math.floor(duration / step + 1e-9)
  for (let i = 0; i <= n; i++) times.push(Number((i * step).toFixed(6)))
  if (duration - times[times.length - 1] > 1e-6) times.push(duration)
  return { times, duration }
}

function gridIndexForTime(times, t) {
  const N = times.length
  if (t <= times[0] + 1e-9) return 0
  if (t >= times[N - 1] - 1e-9) return N - 1
  const step = times.length > 1 ? times[1] - times[0] : STEP
  let i = Math.round(t / step)
  if (i < 0) i = 0
  if (i > N - 1) i = N - 1
  // final sample can be off-grid (duration not a multiple of step)
  if (times[i] > t + 1e-9) i -= 1
  return clamp(i, 0, N - 1)
}

function indexAtOrAfter(times, t) {
  const N = times.length
  if (t <= times[0] + 1e-9) return 0
  if (t > times[N - 1] + 1e-9) return N
  const step = times.length > 1 ? times[1] - times[0] : STEP
  let i = Math.ceil(t / step - 1e-9)
  if (i < 0) i = 0
  if (i >= N) i = N - 1
  if (times[i] < t - 1e-9) i = Math.min(N - 1, i + 1)
  return i
}

function indexAtOrBefore(times, t) {
  const N = times.length
  if (t <= times[0] + 1e-9) return 0
  if (t >= times[N - 1] - 1e-9) return N - 1
  const step = times.length > 1 ? times[1] - times[0] : STEP
  let i = Math.floor(t / step + 1e-9)
  i = clamp(i, 0, N - 1)
  if (times[i] > t + 1e-9) i = Math.max(0, i - 1)
  return i
}

// ---------------------------------------------------------------------------
// orbit safety & band selection
// ---------------------------------------------------------------------------

const ANGLE_STEP = Math.PI / 36 // 5 deg
const ANGLE_COUNT = 72

// Candidate (horizontal radius, vertical offset) rings.  All keep the 3D
// stand-off in [~7.0, ~8.9] m and horizontal distance >= 6.4 m.
const HOVER_RINGS = [
  { R: 7.5, DY: 1.9 },  // 3D 7.74 m (preferred)
  { R: 7.5, DY: 2.6 },  // 3D 7.94
  { R: 7.5, DY: 3.4 },  // 3D 8.23
  { R: 7.5, DY: 4.2 },  // 3D 8.60
  { R: 7.0, DY: 2.6 },  // 3D 7.47
  { R: 7.0, DY: 3.6 },  // 3D 7.87
  { R: 7.0, DY: 4.6 },  // 3D 8.38
  { R: 6.6, DY: 3.2 },  // 3D 7.34
  { R: 6.6, DY: 4.2 },  // 3D 7.82
]

function orbitSafetyAtCenters(ctx, centers, angle, R, DY, margins) {
  let margin = Infinity
  const ca = Math.cos(angle)
  const sa = Math.sin(angle)
  for (const c of centers) {
    const x = c.x + R * ca
    const z = c.z + R * sa
    const y = c.y + DY
    const mTerrain = y - ctx.terrainAt(x, z) - margins.terrain
    if (mTerrain < margin) margin = mTerrain
    for (const o of ctx.field.query(x, z)) {
      const hd = Math.hypot(x - o.x, z - o.z)
      const mObs = Math.max(hd - (o.radius + margins.obstacleHoriz), y - (o.top + margins.obstacleVert))
      if (mObs < margin) margin = mObs
    }
  }
  return margin
}

function findSafeRuns(safe) {
  const n = safe.length
  let all = true
  for (let i = 0; i < n; i++) if (!safe[i]) { all = false; break }
  if (all) return [{ start: 0, len: n, full: true }]
  const runs = []
  let start = -1
  for (let i = 0; i < 2 * n; i++) {
    const idx = i % n
    if (safe[idx]) {
      if (start < 0) start = i
    } else if (start >= 0) {
      const len = i - start
      if (len > 0 && len < n) runs.push({ start: start % n, len })
      start = -1
    }
  }
  if (start >= 0) {
    const len = 2 * n - start
    if (len > 0 && len < n) runs.push({ start: start % n, len })
  }
  runs.sort((a, b) => b.len - a.len)
  return runs
}

function sampleCenterTimes(t0, t1, windows, maxSamples = 24) {
  const ts = new Set([t0, t1])
  for (const w of windows || []) {
    ts.add(clamp(w.t0, t0, t1))
    ts.add(clamp((w.t0 + w.t1) / 2, t0, t1))
    ts.add(clamp(w.t1, t0, t1))
  }
  const span = t1 - t0
  if (span > 0.2) {
    const count = Math.max(2, Math.ceil(span / 2.0))
    if (count <= maxSamples) {
      for (let i = 0; i <= count; i++) ts.add(t0 + (span * i) / count)
    } else {
      for (let i = 0; i <= maxSamples; i++) ts.add(t0 + (span * i) / maxSamples)
    }
  }
  return [...ts].sort((a, b) => a - b)
}

// Evaluate the polar approach corridor from `anchor` to the orbit start at
// angle `center`: how much vertical lift over terrain / canopy would it need,
// and how fast would the bird have to fly?  The band centre is chosen to keep
// this corridor clear, so the bird does not have to climb over a tall tree and
// then dive 20 m back to the UAV right before the hold.
const APPROACH_POWER = 2.0

// Polar approach around the cluster's UAV position C0: radius goes from the
// anchor distance to the orbit radius while the angle swings to the orbit
// entry angle.  The angle is weighted towards the end of the approach (s^2):
// the bird heads roughly towards the UAV first and only swings around it when
// it is already close, which keeps the path short and avoids sweeping a big
// arc through the forest at large radius.
function approachPoint(anchor, C0, centerAngle, R, DY, s) {
  const ss = clamp(s, 0, 1)
  const rs = Math.hypot(anchor.x - C0.x, anchor.z - C0.z)
  const thS = Math.atan2(anchor.z - C0.z, anchor.x - C0.x)
  const dyS = anchor.y - C0.y
  const r = rs + (R - rs) * ss
  const th = thS + angleDelta(thS, centerAngle) * Math.pow(ss, APPROACH_POWER)
  return {
    x: C0.x + r * Math.cos(th),
    y: C0.y + dyS + (DY - dyS) * ss,
    z: C0.z + r * Math.sin(th),
  }
}

function corridorCost(ctx, opts, corridor, center, R, DY) {
  const { anchor, C0, available } = corridor
  if (!anchor || !C0) return { cost: 0, pathLen: 0 }
  const samples = 32
  let prev = anchor
  let pathLen = 0
  let maxLift = 0
  let liftSum = 0
  for (let k = 1; k <= samples; k++) {
    const s = k / samples
    const p = approachPoint(anchor, C0, center, R, DY, s)
    pathLen += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)
    let need = ctx.terrainAt(p.x, p.z) + 5.7 - p.y
    for (const o of ctx.field.query(p.x, p.z)) {
      const hd = Math.hypot(p.x - o.x, p.z - o.z)
      if (hd < o.radius + 3.1) {
        const l = o.top + 3.1 - p.y
        if (l > need) need = l
      }
    }
    if (need > 0) {
      liftSum += need
      if (need > maxLift) maxLift = need
    }
    prev = p
  }
  let cost = maxLift * 1.5 + liftSum * 0.035
  if (available && available > 0.5) {
    const spd = pathLen / available
    if (spd > 8.8) cost += (spd - 8.8) * 3.5
    if (spd > 11.5) cost += (spd - 11.5) * 8
  }
  return { cost, pathLen }
}

function chooseOrbitBand(ctx, opts, spec) {
  // spec: { centers, preferred, existing, t0, t1, centerRef, corridor }
  const { centers, preferred, existing } = spec
  const margins = { terrain: 5.9, obstacleHoriz: 3.2, obstacleVert: 3.2 }
  let best = null
  const rings = spec.rings || HOVER_RINGS
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri]
    const safe = new Array(ANGLE_COUNT)
    for (let a = 0; a < ANGLE_COUNT; a++) {
      const angle = a * ANGLE_STEP
      const m = orbitSafetyAtCenters(ctx, centers, angle, ring.R, ring.DY, margins)
      safe[a] = m >= 0
    }
    const runs = findSafeRuns(safe)
    for (const run of runs) {
      const runLen = run.len * ANGLE_STEP
      if (runLen < 0.75) continue
      const amp = Math.min(1.15, Math.max(0.15, (runLen - 0.25) / 2))
      const full = !!run.full || run.len >= ANGLE_COUNT
      const runStart = run.start * ANGLE_STEP
      const runEnd = (run.start + run.len) * ANGLE_STEP
      const lo = full ? 0 : runStart + amp
      // The orbit sweeps up to centre+amp; `runEnd` is the first *unsafe*
      // angle (exclusive), so keep the band one angular step inside it.
      const hi = full ? TWO_PI : runEnd - amp - ANGLE_STEP
      // candidate band centres: every 5 deg inside the allowed span, plus the
      // clamped preferred angles (so an unobstructed preferred angle is kept).
      const candSet = new Set()
      if (full) {
        for (let a = 0; a < ANGLE_COUNT; a++) candSet.add(Number((a * ANGLE_STEP).toFixed(6)))
      } else {
        for (let c = lo; c <= hi + 1e-9; c += ANGLE_STEP) candSet.add(Number(c.toFixed(6)))
      }
      for (const pref of preferred) {
        for (let k = -2; k <= 2; k++) {
          const p = pref.angle + k * TWO_PI
          candSet.add(Number((full ? p : clamp(p, lo, hi)).toFixed(6)))
        }
      }
      for (const c of candSet) {
        const center = wrapAngle(c)
        // If another bird orbits the same UAV at the same time, shrink this
        // bird's angular sweep so the two bands keep a clear chord (~4.6 m+)
        // between them; overlapping orbiters would otherwise be pushed apart
        // by the bird-bird separation, causing acceleration spikes.
        let ampEff = amp
        if (existing && existing.length) {
          for (const ex of existing) {
            if (!(spec.t0 < ex.t1 && spec.t1 > ex.t0)) continue
            const hdEx = Math.hypot(spec.centerRef.x - ex.centerRef.x, spec.centerRef.z - ex.centerRef.z)
            if (hdEx > 25) continue
            const sepC = angDist(center, ex.center)
            const exAmp = ex.amp !== undefined ? ex.amp : amp
            if (sepC < amp + exAmp + 0.9) ampEff = Math.min(ampEff, Math.max(0.2, sepC - exAmp - 0.9))
          }
        }
        if (ampEff < 0.22) continue
        const entry = wrapAngle(center - ampEff)
        let angCost = 0
        for (const pref of preferred) angCost += pref.weight * angDist(entry, pref.angle)
        let cost = angCost * 1.2
        let pathLen = 0
        if (spec.corridor) {
          const cc = corridorCost(ctx, opts, spec.corridor, entry, ring.R, ring.DY)
          cost += cc.cost
          pathLen = cc.pathLen
        }
        // Keep the orbit entry away from the side the UAV arrives from (so the
        // arriving UAV does not sweep through the bird at hold start) and the
        // orbit exit away from the direction the UAV leaves in (so the bird is
        // not run down the moment the hold ends).
        if (Number.isFinite(spec.incomingAngle)) {
          const ad = angDist(entry, spec.incomingAngle)
          if (ad < 1.1) cost += (1.1 - ad) * 4.5
        }
        if (Number.isFinite(spec.outgoingAngle)) {
          const ad = angDist(wrapAngle(center + ampEff), spec.outgoingAngle)
          if (ad < 1.15) cost += (1.15 - ad) * 4.0
        }
        // For a multi-hold bird, aim the end of this sweep (and therefore the
        // next hold's entry) at the same perpendicular side of the UAV's
        // P1->P2 hop; the bird then travels parallel to the UAV at ~7.5 m and
        // the short gap needs no avoidance push or acceleration spike.
        if (Number.isFinite(spec.aimAngle)) {
          cost += angDist(wrapAngle(center + ampEff), spec.aimAngle) * 1.6
        }
        if (existing && existing.length) {
          for (const ex of existing) {
            if (!(spec.t0 < ex.t1 && spec.t1 > ex.t0)) continue
            const hd = Math.hypot(spec.centerRef.x - ex.centerRef.x, spec.centerRef.z - ex.centerRef.z)
            if (hd > 25) continue
            const sep = angDist(center, ex.center)
            const guard = 2 * ampEff + 0.68
            if (sep < guard) cost += (guard - sep) * 9
            if (ring.DY === ex.DY && sep < guard + 0.25) cost += 3
          }
        }
        // Prefer the primary ring and a generous sweep; smaller rings have a
        // worse stand-off and are only fallbacks.
        cost += ri * 0.5 + Math.max(0, 0.9 - ampEff) * 0.8
        if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) <= 1e-9 && center < best.centerAngle)) {
          best = {
            cost,
            R: ring.R,
            DY: ring.DY,
            centerAngle: center,
            entryAngle: entry,
            amp: ampEff,
            runLen,
            pathLen,
            margin: orbitSafetyAtCenters(ctx, centers, center, ring.R, ring.DY, margins),
          }
        }
      }
    }
    // Stop early once the primary ring offers a clear approach corridor.
    if (ri === 0 && best && best.R === rings[0].R && best.cost < 1.2 && best.runLen >= Math.PI * 0.55) break
    if (ri === 0 && best && best.R === rings[0].R && best.runLen >= Math.PI * 0.9 && best.margin > 0.5) {
      // still allow fallback rings to improve a blocked corridor
      if (spec.corridor) continue
      break
    }
  }
  if (!best) {
    // Degenerate fallback: primary ring at the preferred angle (the vertical
    // relaxation pass will lift the approach if needed).
    const angle = preferred.length ? preferred[0].angle : 0
    best = {
      cost: Infinity, R: 7.5, DY: 1.9, centerAngle: wrapAngle(angle),
      entryAngle: wrapAngle(angle - 0.3), amp: 0.3, runLen: 0, margin: -1, pathLen: 0,
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// safe spawn point
// ---------------------------------------------------------------------------

function liftToSafe(ctx, opts, x, z, yPref) {
  const T = opts
  let y = Math.max(yPref, ctx.terrainAt(x, z) + T.terrainMargin)
  for (let k = 0; k < 6; k++) {
    let changed = false
    for (const o of ctx.field.query(x, z)) {
      const hd = Math.hypot(x - o.x, z - o.z)
      if (hd < o.radius + T.obstacleHoriz && y < o.top + T.obstacleVert) {
        y = o.top + T.obstacleVert
        changed = true
      }
    }
    if (!changed) break
  }
  return y
}

function makeSafeSpawn(ctx, opts, x, z, yPref, spawnTime) {
  const T = opts
  let sx = x
  let sz = z
  let sy = liftToSafe(ctx, T, sx, sz, yPref)
  const d = ctx.droneAt(spawnTime)
  const target = T.droneMargin + 0.6
  const dy = sy - d.y
  if (Math.abs(dy) < target) {
    const hx = sx - d.x
    const hz = sz - d.z
    const h = Math.hypot(hx, hz)
    const needH = Math.sqrt(Math.max(0, target * target - dy * dy))
    if (h < needH) {
      const u = unit2(hx, hz)
      sx = d.x + u.x * needH
      sz = d.z + u.z * needH
      sy = liftToSafe(ctx, T, sx, sz, sy)
    }
  }
  return { x: sx, y: sy, z: sz }
}

// ---------------------------------------------------------------------------
// per-bird plan construction
// ---------------------------------------------------------------------------

// Half-sweep timing: the orbit angle runs centre-A -> centre+A across the
// hold(s) (or an odd number of half-sweeps for a multi-hold cluster), starting
// and ending at the turning point.  Velocity at both hold boundaries is then
// zero (the UAV is stationary there), so approach and departure can hand over
// without an acceleration kick; the lateral sweep happens in the middle.
function orbitOmega(span) {
  const D = Math.max(0.6, span)
  let n = Math.max(1, Math.round(D / 6.0))
  if (n % 2 === 0) n += 1
  return (Math.PI * n) / D
}

// Centre of the orbit circle at time t.  During a hold window the circle is
// centred on the stationary UAV.  Between the holds of a merged cluster the
// centre follows a smooth interpolation of the hold positions instead of the
// raw timeline: backend timelines can snap the UAV 0.4 m in 0.05 s between
// repeated 2.5D holds, and following that snap made the orbiting bird jerk.
function orbitCenterAt(ctx, cluster, t) {
  // A single-hold (or non-merged early) orbit follows the UAV directly; its
  // hold plateau is stationary so there is no snap.
  if (cluster.early && (!cluster.windows || cluster.windows.length <= 1)) return ctx.droneAt(t)
  if (!cluster.windows || cluster.windows.length <= 1) return ctx.droneAt(t)
  const ws = cluster.windows
  if (t <= ws[0].t0) return ctx.droneAt((ws[0].t0 + ws[0].t1) / 2)
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    if (t >= w.t0 && t <= w.t1) return ctx.droneAt((w.t0 + w.t1) / 2)
    if (i + 1 < ws.length && t > w.t1 && t < ws[i + 1].t0) {
      const a = ctx.droneAt((w.t0 + w.t1) / 2)
      const b = ctx.droneAt((ws[i + 1].t0 + ws[i + 1].t1) / 2)
      const s = smooth01((t - w.t1) / Math.max(1e-6, ws[i + 1].t0 - w.t1))
      return { x: lerp(a.x, b.x, s), y: lerp(a.y, b.y, s), z: lerp(a.z, b.z, s) }
    }
  }
  const last = ws[ws.length - 1]
  return ctx.droneAt((last.t0 + last.t1) / 2)
}

function orbitPos(ctx, cluster, t) {
  const d = orbitCenterAt(ctx, cluster, t)
  const theta = cluster.entryAngle + cluster.amp * (1 - Math.cos(cluster.omega * (t - cluster.t0)))
  return {
    x: d.x + cluster.R * Math.cos(theta),
    y: d.y + cluster.DY,
    z: d.z + cluster.R * Math.sin(theta),
  }
}

function orbitVel(ctx, cluster, t, side = 0, eps = 0.025) {
  // side: +1 -> right derivative (drone stationary after a hold start),
  //       -1 -> left derivative  (drone still stationary at a hold end),
  //        0 -> central difference (drone may be moving, e.g. between two
  //             holds of the same cluster or during a long early orbit).
  if (side > 0) {
    const a = orbitPos(ctx, cluster, t)
    const b = orbitPos(ctx, cluster, Math.min(cluster.t1 + 0.5, t + eps))
    return { x: (b.x - a.x) / eps, y: (b.y - a.y) / eps, z: (b.z - a.z) / eps }
  }
  if (side < 0) {
    const a = orbitPos(ctx, cluster, Math.max(cluster.t0 - 0.5, t - eps))
    const b = orbitPos(ctx, cluster, t)
    return { x: (b.x - a.x) / eps, y: (b.y - a.y) / eps, z: (b.z - a.z) / eps }
  }
  const a = orbitPos(ctx, cluster, Math.max(cluster.t0 - 0.5, t - eps))
  const b = orbitPos(ctx, cluster, Math.min(cluster.t1 + 0.5, t + eps))
  const dt = 2 * eps
  return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt, z: (b.z - a.z) / dt }
}

function buildRawClusters(windows, ctx, opts) {
  const T = opts
  const ws = windows
    .filter((w) => w.t1 > 0.5 && w.t0 < ctx.duration - 0.2)
    .map((w) => ({ ...w, t0: Math.max(0, w.t0), t1: Math.min(ctx.duration, w.t1) }))
    .sort((a, b) => a.t0 - b.t0)
  if (!ws.length) return []
  const groups = []
  for (const w of ws) {
    const cur = groups[groups.length - 1]
    let merge = false
    if (cur) {
      const last = cur[cur.length - 1]
      const dt = w.t0 - last.t1
      const cA = ctx.droneAt((cur[0].t0 + cur[0].t1) / 2)
      const cB = ctx.droneAt((w.t0 + w.t1) / 2)
      // Merge holds when the gap is almost back-to-back (<= 1.2 s) or when the
      // UAV stays over the same spot; a longer gap where the UAV relocates is
      // bridged as a separate transition so the bird never chases a fast UAV.
      merge = dt <= T.clusterGap && (dt <= 1.2 || Math.hypot(cA.x - cB.x, cA.z - cB.z) <= 3.0)
    }
    if (merge) cur.push(w)
    else groups.push([w])
  }
  return groups.map((g) => {
    const first = g[0]
    const last = g[g.length - 1]
    return {
      windows: g,
      // Orbit exactly while the UAV is actually stationary: no lead-in/out
      // pad around the hold.  Attaching an orbiting bird to the UAV while it
      // is still decelerating/accelerating (8 m/s just before a hold) forces a
      // huge velocity change at the window edge; keeping the circle only on
      // the true hold window avoids that entirely.
      rawT0: Math.max(0, first.t0),
      rawT1: Math.min(ctx.duration, last.t1),
      t0: 0,
      t1: 0,
      i0: 0,
      i1: 0,
    }
  })
}

function clusterTimesForSafety(ctx, t0, t1) {
  return sampleCenterTimes(t0, t1, [], 24).map((t) => ctx.droneAt(t))
}

function preferredAngles(ctx, anchorPos, centerPos, heading, tRef, opts) {
  // Approach angle is informative when the spawn is far enough from the UAV;
  // when the bird starts close to the UAV, prefer a lateral side relative to
  // the UAV heading so the pass is a side-pass rather than a head-on dive.
  const ax = anchorPos.x - centerPos.x
  const az = anchorPos.z - centerPos.z
  const hd = Math.hypot(ax, az)
  const approach = Math.atan2(az, ax)
  if (hd >= 12.0) return [{ angle: approach, weight: 1 }]
  const h = unit2(heading.x, heading.z)
  const sideA = Math.atan2(h.x, -h.z)
  const sideB = Math.atan2(-h.x, h.z)
  return [
    { angle: sideA, weight: 1 },
    { angle: sideB, weight: 1 },
    { angle: approach, weight: 0.35 },
  ]
}

function makeHoverPlan(ctx, opts, bird, rawClusters, hoversForBird, safeNominalSpawn, sNom, sharedBands = []) {
  const T = opts
  const N = ctx.times.length
  const x = new Float64Array(N)
  const y = new Float64Array(N)
  const z = new Float64Array(N)
  const locked = new Uint8Array(N)

  const plan = {
    id: bird.id,
    bird,
    hover: true,
    spawnTime: 0,
    spawnIdx: N,
    spawnPos: { x: safeNominalSpawn.x, y: safeNominalSpawn.y, z: safeNominalSpawn.z },
    x, y, z, locked,
    obstacleMode: 'lift',
    clusters: [],
    hovers: hoversForBird,
  }

  const sNomIdx = sNom.idx
  let firstCluster = true
  let prevCluster = null
  let spawnPos = { ...safeNominalSpawn }
  let spawnIdx = sNomIdx

  plan._existingBands = sharedBands
  // Build clusters sequentially: band selection needs the previous cluster's
  // end position, and the first cluster needs the (possibly advanced) spawn.
  for (let ci = 0; ci < rawClusters.length; ci++) {
    const raw = rawClusters[ci]
    const windows = raw.windows
    const firstWin = windows[0]
    const lastWin = windows[windows.length - 1]

    // ----- early orbit: long wait before the first hold ---------------------
    let spawnTime = ctx.times[spawnIdx]
    const isEarly = firstCluster && raw.rawT0 - sNom.time > T.earlyOrbitGap
    let t0 = raw.rawT0
    let t1 = raw.rawT1

    if (isEarly) {
      // Orbit the (almost stationary) UAV from shortly after spawn until the
      // last hold ends, instead of loitering far away and rushing in late.
      const sIdx0 = sNomIdx
      const sTime0 = ctx.times[sIdx0]
      let tOrb = Math.min(raw.rawT0 - 1.0, sTime0 + 8.0)
      tOrb = ctx.times[indexAtOrAfter(ctx.times, Math.max(sTime0 + 2.0, tOrb))]
      const chooseEarlyBand = (tCandidate) => {
        const C0 = ctx.droneAt(tCandidate)
        const centers = [C0, ...clusterTimesForSafety(ctx, tCandidate, raw.rawT1)]
        const heading = ctx.headingAt(tCandidate)
        const preferred = preferredAngles(ctx, spawnPos, C0, heading, tCandidate, T)
        const existing = plan._existingBands || []
        let outgoingAngle = NaN
        {
          const pEnd0 = ctx.droneAt(Math.max(0, raw.rawT1 - 0.05))
          const pNext = ctx.droneAt(Math.min(ctx.duration, raw.rawT1 + 0.5))
          const outDx = pNext.x - pEnd0.x
          const outDz = pNext.z - pEnd0.z
          if (Math.hypot(outDx, outDz) > 1.2) outgoingAngle = Math.atan2(outDz, outDx)
        }
        const band = chooseOrbitBand(ctx, T, {
          centers,
          preferred,
          existing,
          t0: tCandidate,
          t1: raw.rawT1,
          centerRef: C0,
          outgoingAngle,
          corridor: { anchor: spawnPos, C0, available: Math.max(0.5, tCandidate - sTime0) },
        })
        return { band, C0 }
      }
      let { band } = chooseEarlyBand(tOrb)
      const ring = {
        R: band.R, DY: band.DY, centerAngle: band.centerAngle,
        entryAngle: wrapAngle(band.centerAngle - band.amp),
        amp: band.amp, omega: 0, t0: tOrb, t1: raw.rawT1,
      }
      // refit travel time to the actual orbit start point
      const probe = orbitPos(ctx, ring, tOrb + 1e-6)
      const D = band.pathLen > 0
        ? band.pathLen
        : dist3(spawnPos.x, spawnPos.y, spawnPos.z, probe.x, probe.y, probe.z)
      const travel = Math.max(2.5, Math.min(14, D / T.approachSpeed + 1.0))
      let tOrbNew = ctx.times[indexAtOrAfter(ctx.times, Math.max(sTime0 + 2.0, sTime0 + Math.ceil(travel * 10) / 10))]
      tOrbNew = Math.min(tOrbNew, raw.rawT0 - 0.5)
      if (tOrbNew > tOrb + 0.25) {
        tOrb = tOrbNew
        band = chooseEarlyBand(tOrb).band
      }
      const omega = orbitOmega(t1 - tOrb)
      const cluster = {
        windows,
        rawT0: raw.rawT0,
        rawT1: raw.rawT1,
        early: true,
        t0: tOrb,
        t1,
        i0: indexAtOrAfter(ctx.times, tOrb),
        i1: indexAtOrBefore(ctx.times, t1),
        R: band.R,
        DY: band.DY,
        centerAngle: band.centerAngle,
        entryAngle: wrapAngle(band.centerAngle - band.amp),
        amp: band.amp,
        omega,
        tStart: ctx.times[indexAtOrAfter(ctx.times, tOrb)],
        C0: ctx.droneAt(tOrb),
      }
      cluster.t0 = ctx.times[cluster.i0]
      cluster.t1 = ctx.times[cluster.i1]
      plan.clusters.push(cluster)
      plan._existingBands.push({ center: cluster.centerAngle, amp: cluster.amp, t0: cluster.t0, t1: cluster.t1, centerRef: cluster.C0, DY: cluster.DY })
      plan.spawnTime = ctx.times[spawnIdx]
      plan.spawnIdx = spawnIdx
      plan.spawnPos = { ...spawnPos }
      {
        // Allow a faster descent if the hold altitude is much lower than the
        // safe spawn altitude and the available approach time is tight.
        const orbitY0 = ctx.droneAt(tOrb).y + band.DY
        const avail0 = tOrb - sTime0
        const needRate0 = Math.max(0, spawnPos.y - orbitY0) / Math.max(0.5, avail0)
        plan.maxRiseRate = T.maxClimbRate
        plan.maxDropRate = avail0 > 13 && needRate0 > T.maxDescentRate * 0.6
          ? Math.min(7.2, Math.max(T.maxDescentRate, needRate0 * 1.4 + 0.4))
          : T.maxDescentRate
      }
      prevCluster = cluster
      firstCluster = false
      spawnTime = ctx.times[spawnIdx]
      continue
    }

    // ----- normal (or later) cluster: choose band, then spawn time ----------
    let anchorPos = prevCluster ? orbitPos(ctx, prevCluster, prevCluster.t1) : spawnPos
    let C0 = ctx.droneAt(raw.rawT0)
    let band = null
    const sTime = ctx.times[spawnIdx]

    const chooseBandFor = (anchor, c0, tStart, outgoingOverride = NaN, aimOverride = NaN) => {
      const centers = [c0, ...clusterTimesForSafety(ctx, tStart, raw.rawT1)]
      const heading = ctx.headingAt(tStart)
      const preferred = preferredAngles(ctx, anchor, c0, heading, tStart, T)
      const avail = firstCluster
        ? Math.max(0.5, tStart - Math.max(0, sNom.time - T.maxAdvance))
        : Math.max(0.5, tStart - prevCluster.t1)
      let incomingAngle = NaN
      let outgoingAngle = Number.isFinite(outgoingOverride) ? outgoingOverride : NaN
      const aimAngle = aimOverride
      if (tStart > 0.45) {
        const prevDrone = ctx.droneAt(tStart - 0.4)
        const incDx = prevDrone.x - c0.x
        const incDz = prevDrone.z - c0.z
        if (Math.hypot(incDx, incDz) > 1.5) incomingAngle = Math.atan2(incDz, incDx)
      }
      if (!Number.isFinite(outgoingAngle) && !Number.isFinite(aimAngle)) {
        const pEnd0 = ctx.droneAt(Math.max(0, raw.rawT1 - 0.05))
        const pNext = ctx.droneAt(Math.min(ctx.duration, raw.rawT1 + 0.5))
        const outDx = pNext.x - pEnd0.x
        const outDz = pNext.z - pEnd0.z
        if (Math.hypot(outDx, outDz) > 1.2) outgoingAngle = Math.atan2(outDz, outDx)
      }
      return chooseOrbitBand(ctx, T, {
        centers,
        preferred,
        existing: plan._existingBands || [],
        t0: tStart,
        t1: raw.rawT1,
        centerRef: c0,
        incomingAngle,
        outgoingAngle,
        aimAngle,
        corridor: { anchor, C0: c0, available: avail },
      })
    }

    const nextRawC = rawClusters[ci + 1]
    const nextCenter = nextRawC ? ctx.droneAt(nextRawC.windows[0].t0 + 0.01) : null
    const toNext = (cRef) => (nextCenter ? Math.atan2(nextCenter.z - cRef.z, nextCenter.x - cRef.x) : NaN)
    // For a following hold reached by a short hop, aim the end of this sweep at
    // the same perpendicular side of the UAV's P1->P2 hop (parallel escort
    // instead of a chase).  Long gaps are just independent clusters.
    const aimFor = (cRef) => (nextCenter && nextRawC.windows[0].t0 - raw.rawT1 <= 6.0 ? toNext(cRef) + HALF_PI : NaN)

    // First pass: choose band around the nominal cluster start.
    let i0Guess = indexAtOrAfter(ctx.times, raw.rawT0)
    let t0Guess = ctx.times[i0Guess]
    C0 = ctx.droneAt(t0Guess)
    // If another hold of this bird follows at a different point, aim the end
    // of this orbit sweep towards it; the two orbit endpoints then line up and
    // the short repositioning gap becomes a smooth, short hop.
    band = chooseBandFor(anchorPos, C0, t0Guess, NaN, aimFor(C0))

    if (firstCluster) {
      // Decide how early the bird has to appear so the approach is not fast.
      const probeCluster = {
        windows, t0: t0Guess, t1: raw.rawT1, R: band.R, DY: band.DY,
        centerAngle: band.centerAngle,
        entryAngle: wrapAngle(band.centerAngle - band.amp),
        amp: band.amp, omega: orbitOmega(raw.rawT1 - t0Guess),
      }
      const target = orbitPos(ctx, probeCluster, t0Guess + 1e-6)
      // corridor-based path length is a much better estimate than the chord
      let pathLen = band.pathLen > 0
        ? band.pathLen
        : dist3(spawnPos.x, spawnPos.y, spawnPos.z, target.x, target.y, target.z)
      const rT0 = raw.rawT0

      // desired spawn = start of orbit - travel time for the preferred speed
      const nominalSpd = Math.max(2.2, Math.hypot(bird.vx || 0, bird.vz || 0))
      const prefSpd = clamp(Math.min(T.approachSpeed, Math.max(4.5, nominalSpd + 2.0)), 4.5, T.approachSpeed)
      let req = pathLen / prefSpd + 0.45
      let desiredT = Math.max(0, rT0 - req)
      // snap: floor (slightly earlier -> a bit more time)
      spawnIdx = clamp(Math.floor(desiredT * 10 + 1e-9), 0, sNomIdx)
      spawnTime = ctx.times[spawnIdx]

      // Do not advance more than ~10 s; if the approach is still too fast,
      // move the spawn point toward the orbit (keeping it safe) and re-plan.
      let minIdx = indexAtOrAfter(ctx.times, Math.max(0, sNom.time - T.maxAdvance))
      if (spawnIdx < minIdx) {
        spawnIdx = minIdx
        spawnTime = ctx.times[spawnIdx]
      }
      let available = Math.max(0.4, rT0 - spawnTime)
      if (pathLen / available > T.maxApproachSpeed) {
        // Two passes: scale the spawn towards the orbit target, re-plan the
        // band/corridor and re-check the resulting path length.
        for (let attempt = 0; attempt < 2 && pathLen / available > T.maxApproachSpeed; attempt++) {
          const reach = Math.max(3.0, available * T.maxApproachSpeed * 0.86)
          const f = clamp(reach / pathLen, 0.2, 1)
          spawnPos = {
            x: target.x + (spawnPos.x - target.x) * f,
            y: target.y + (spawnPos.y - target.y) * f,
            z: target.z + (spawnPos.z - target.z) * f,
          }
          spawnPos.y = liftToSafe(ctx, T, spawnPos.x, spawnPos.z, spawnPos.y)
          band = chooseBandFor(spawnPos, C0, t0Guess, NaN, aimFor(C0))
          const ringProbe = {
            ...probeCluster, R: band.R, DY: band.DY,
            centerAngle: band.centerAngle, entryAngle: wrapAngle(band.centerAngle - band.amp), amp: band.amp,
          }
          const target2 = orbitPos(ctx, ringProbe, t0Guess + 1e-6)
          pathLen = band.pathLen > 0
            ? band.pathLen
            : dist3(spawnPos.x, spawnPos.y, spawnPos.z, target2.x, target2.y, target2.z)
          const req2 = pathLen / prefSpd + 0.45
          const desiredT2 = Math.max(0, rT0 - req2)
          spawnIdx = clamp(Math.max(minIdx, Math.min(sNomIdx, Math.floor(desiredT2 * 10 + 1e-9))), 0, sNomIdx)
          spawnTime = ctx.times[spawnIdx]
          available = Math.max(0.4, rT0 - spawnTime)
        }
      }
      plan.spawnTime = spawnTime
      plan.spawnIdx = spawnIdx
      plan.spawnPos = { ...spawnPos }
      {
        const orbitY0 = C0.y + band.DY
        const avail0 = rT0 - spawnTime
        const needRate0 = Math.max(0, spawnPos.y - orbitY0) / Math.max(0.5, avail0)
        plan.maxRiseRate = T.maxClimbRate
        plan.maxDropRate = avail0 > 13 && needRate0 > T.maxDescentRate * 0.6
          ? Math.min(7.2, Math.max(T.maxDescentRate, needRate0 * 1.4 + 0.4))
          : T.maxDescentRate
      }
    } else {
      spawnIdx = plan.spawnIdx
      spawnTime = ctx.times[spawnIdx]
      spawnPos = plan.spawnPos
    }

    // Final band with the actual start time (spawn adjustment may have shifted
    // nothing here; the cluster start is unchanged) and final anchor.
    const i0 = indexAtOrAfter(ctx.times, raw.rawT0)
    const i1 = indexAtOrBefore(ctx.times, raw.rawT1)
    const tStart = ctx.times[i0]
    const tEnd = ctx.times[i1]
    const omega = orbitOmega(tEnd - tStart)
    if (!prevCluster) {
      // re-evaluate band against the final spawn position for first cluster
      const c0Final = ctx.droneAt(tStart)
      band = chooseBandFor(spawnPos, c0Final, tStart, NaN, aimFor(c0Final))
      C0 = c0Final
    } else {
      const c0Final = ctx.droneAt(tStart)
      anchorPos = orbitPos(ctx, prevCluster, prevCluster.t1)
      band = chooseBandFor(anchorPos, c0Final, tStart, NaN, aimFor(c0Final))
      C0 = c0Final
    }
    const cluster = {
      windows,
      rawT0: raw.rawT0,
      rawT1: raw.rawT1,
      early: false,
      t0: tStart,
      t1: tEnd,
      i0,
      i1,
      R: band.R,
      DY: band.DY,
      centerAngle: band.centerAngle,
      entryAngle: wrapAngle(band.centerAngle - band.amp),
      amp: band.amp,
      omega,
      C0,
    }
    plan.clusters.push(cluster)
    plan._existingBands.push({ center: cluster.centerAngle, amp: cluster.amp, t0: cluster.t0, t1: cluster.t1, centerRef: C0, DY: cluster.DY })
    prevCluster = cluster
    firstCluster = false
  }

  // -------------------------------------------------------------------------
  // fill samples
  // -------------------------------------------------------------------------
  const clusters = plan.clusters
  const endIdx = N - 1

  // before spawn: hold the spawn position (not visible)
  for (let i = 0; i < spawnIdx; i++) {
    x[i] = spawnPos.x; y[i] = spawnPos.y; z[i] = spawnPos.z
  }
  // exact spawn sample
  if (spawnIdx < N) {
    x[spawnIdx] = spawnPos.x; y[spawnIdx] = spawnPos.y; z[spawnIdx] = spawnPos.z
  }

  // helper: polar interpolation around a fixed centre from a start point to
  // the orbit start at cluster.t0
  const fillApproach = (fromIdx, toIdx, center, cluster) => {
    if (toIdx <= fromIdx) return
    const tA = ctx.times[fromIdx]
    const tB = ctx.times[toIdx]
    const start = Math.max(fromIdx, spawnIdx)
    const span = tB - tA
    // Reserve the last ~0.6-2.0 s for a cubic Hermite splice whose end tangent is
    // the orbit velocity: the bird enters the circle with matching velocity, so
    // there is no acceleration kick at the hover boundary.  The longer splice
    // spreads the acceleration needed to reach the orbit speed.
    const blendSteps = Math.max(2, Math.round(Math.min(2.0, Math.max(0.6, span * 0.45)) / STEP))
    const iBlend = Math.max(start, toIdx - blendSteps)
    const atT = (t) => {
      const u = span > 1e-9 ? clamp((t - tA) / span, 0, 1) : 1
      const entry = cluster.entryAngle !== undefined ? cluster.entryAngle : cluster.centerAngle
      return approachPoint(spawnPos, center, entry, cluster.R, cluster.DY, smooth01(u))
    }
    for (let i = start; i < iBlend; i++) {
      const p = atT(ctx.times[i])
      x[i] = p.x; y[i] = p.y; z[i] = p.z
    }
    if (iBlend < toIdx) {
      const tS = ctx.times[iBlend]
      const pA = atT(tS)
      const pB = orbitPos(ctx, cluster, tB)
      const e = 0.02
      const a1 = atT(Math.max(tA, tS - e))
      const a2 = atT(Math.min(tB, tS + e))
      const dtE = Math.max(1e-6, Math.min(tB, tS + e) - Math.max(tA, tS - e))
      const vA = { x: (a2.x - a1.x) / dtE, y: (a2.y - a1.y) / dtE, z: (a2.z - a1.z) / dtE }
      const vB = orbitVel(ctx, cluster, tB, cluster.early ? 0 : 1)
      const hSpan = Math.max(1e-6, tB - tS)
      for (let i = iBlend; i < toIdx; i++) {
        const t = ctx.times[i]
        const u = clamp((t - tS) / hSpan, 0, 1)
        const u2 = u * u
        const u3 = u2 * u
        const h00 = 2 * u3 - 3 * u2 + 1
        const h10 = u3 - 2 * u2 + u
        const h01 = -2 * u3 + 3 * u2
        const h11 = u3 - u2
        x[i] = h00 * pA.x + h10 * hSpan * vA.x + h01 * pB.x + h11 * hSpan * vB.x
        y[i] = h00 * pA.y + h10 * hSpan * vA.y + h01 * pB.y + h11 * hSpan * vB.y
        z[i] = h00 * pA.z + h10 * hSpan * vA.z + h01 * pB.z + h11 * hSpan * vB.z
      }
    }
  }

  let cursorIdx = spawnIdx
  for (let ci = 0; ci < clusters.length; ci++) {
    const c = clusters[ci]
    // fill approaching segment up to c.i0 - 1
    if (c.i0 > cursorIdx) {
      const prev = ci > 0 ? clusters[ci - 1] : null
      if (prev) {
        // transition between two distant clusters: cubic Hermite in absolute space
        const tA = prev.t1
        const tB = c.t0
        const pA = orbitPos(ctx, prev, tA)
        const pB = orbitPos(ctx, c, tB)
        const vA = orbitVel(ctx, prev, tA)
        const vB = orbitVel(ctx, c, tB)
        const span = Math.max(1e-6, tB - tA)
        for (let i = cursorIdx; i < c.i0; i++) {
          const t = ctx.times[i]
          const u = clamp((t - tA) / span, 0, 1)
          const u2 = u * u
          const u3 = u2 * u
          const h00 = 2 * u3 - 3 * u2 + 1
          const h10 = u3 - 2 * u2 + u
          const h01 = -2 * u3 + 3 * u2
          const h11 = u3 - u2
          x[i] = h00 * pA.x + h10 * span * vA.x + h01 * pB.x + h11 * span * vB.x
          y[i] = h00 * pA.y + h10 * span * vA.y + h01 * pB.y + h11 * span * vB.y
          z[i] = h00 * pA.z + h10 * span * vA.z + h01 * pB.z + h11 * span * vB.z
        }
      } else {
        // first cluster: polar approach around C0
        fillApproach(cursorIdx, c.i0, c.C0, c)
      }
    }
    // fill orbit samples
    for (let i = c.i0; i <= c.i1; i++) {
      const p = orbitPos(ctx, c, ctx.times[i])
      x[i] = p.x; y[i] = p.y; z[i] = p.z
      locked[i] = 1
    }
    cursorIdx = c.i1 + 1
  }

  // departure after the last cluster
  if (clusters.length) {
    const c = clusters[clusters.length - 1]
    const tEnd = c.t1
    const pEnd = orbitPos(ctx, c, tEnd)
    const vEnd = orbitVel(ctx, c, tEnd, c.early ? 0 : -1)
    const dep = chooseDeparture(ctx, T, bird, pEnd, vEnd, tEnd)
    c.pEnd = { x: pEnd.x, y: pEnd.y, z: pEnd.z }
    c.vEnd = { x: vEnd.x, y: vEnd.y, z: vEnd.z }
    const tau = T.departureTau
    for (let i = c.i1 + 1; i < N; i++) {
      const dt = ctx.times[i] - tEnd
      // velocity starts at vEnd and relaxes to vDep: integrate exactly
      // p = pEnd + vDep*dt + (vEnd - vDep)*tau*(1 - exp(-dt/tau))
      const f = (1 - Math.exp(-dt / tau)) * tau
      x[i] = pEnd.x + dep.vx * dt + (vEnd.x - dep.vx) * f
      y[i] = pEnd.y + dep.vy * dt + (vEnd.y - dep.vy) * f
      z[i] = pEnd.z + dep.vz * dt + (vEnd.z - dep.vz) * f
    }
  } else {
    // should not happen for hover birds, but keep a valid path
    for (let i = spawnIdx; i < N; i++) {
      const dt = ctx.times[i] - spawnTime
      x[i] = spawnPos.x + (bird.vx || 0) * dt
      y[i] = spawnPos.y + (bird.vy || 0) * dt
      z[i] = spawnPos.z + (bird.vz || 0) * dt
    }
  }

  return plan
}

function chooseDeparture(ctx, T, bird, pEnd, vEnd, tEnd, avoidAt = null) {
  // After the hold the bird must peel away from the UAV without being run
  // down by it: the drone often accelerates to ~8 m/s right after a hold, so a
  // 2 m/s "nominal" escape would put the bird back in front of the UAV and
  // trigger avoidance pushes (the old speed/accel spikes).  Departure is
  // therefore allowed to be faster, and we test each candidate direction
  // against the UAV's future trajectory.
  const nomH = Math.hypot(bird.vx || 0, bird.vz || 0)
  const nomSpd = Math.max(2.2, nomH)
  const depSpd = clamp(Math.max(nomSpd + 1.6, 6.5), 6.5, 8.0)
  const nomDir = unit2(bird.vx || 0, bird.vz || 0)
  const d0 = ctx.droneAt(tEnd)
  const outDir = unit2(pEnd.x - d0.x, pEnd.z - d0.z)
  const heading = unit2(ctx.headingAt(tEnd).x, ctx.headingAt(tEnd).z)
  const latA = { x: -heading.z, z: heading.x }
  const latB = { x: heading.z, z: -heading.x }
  const blend = (f) => unit2(nomDir.x + f * outDir.x, nomDir.z + f * outDir.z)
  const candidates = [
    nomDir,
    blend(0.7),
    blend(1.6),
    outDir,
    latA,
    latB,
    { x: -heading.x, z: -heading.z },
  ]
  for (let k = 0; k < 8; k++) {
    const a = k * (Math.PI / 4)
    candidates.push({ x: Math.cos(a), z: Math.sin(a) })
  }
  const tMax = Math.min(ctx.duration, tEnd + 16)
  const startDist = dist3(pEnd.x, pEnd.y, pEnd.z, d0.x, d0.y, d0.z)
  const safeMin = Math.max(6.8, startDist - 0.7)
  const needAt = (x, z) => {
    let need = ctx.terrainAt(x, z) + T.terrainMargin
    for (const o of ctx.field.query(x, z)) {
      const hd = Math.hypot(x - o.x, z - o.z)
      if (hd < o.radius + T.obstacleHoriz) {
        const top = o.top + T.obstacleVert
        if (top > need) need = top
      }
    }
    return need
  }
  const tauDep = T.departureTau
  let best = null
  for (let ci = 0; ci < candidates.length; ci++) {
    const c = candidates[ci]
    const vx = c.x * depSpd
    const vz = c.z * depSpd
    let minD = Infinity
    let minOther = Infinity
    let climbShort = 0
    // Simulate the *actual* departure curve (it starts from the hold-exit
    // velocity, often ~0, and accelerates over tauDep), not a constant-speed
    // ray: a slow start can let the departing UAV run the bird down even when
    // the constant-speed ray would be clear.
    for (let dt = 0.1; dt <= tMax - tEnd + 1e-9; dt += dt < 1.0 ? 0.1 : 0.2) {
      const t = tEnd + dt
      const f = (1 - Math.exp(-dt / tauDep)) * tauDep
      const px = pEnd.x + vx * dt + (vEnd.x - vx) * f
      const py = pEnd.y + (vEnd.y - 0) * f
      const pz = pEnd.z + vz * dt + (vEnd.z - vz) * f
      const d = ctx.droneAt(t)
      const dd = dist3(px, py, pz, d.x, d.y, d.z)
      if (dd < minD) minD = dd
      if (avoidAt) {
        for (const op of avoidAt(t)) {
          const od = dist3(px, py, pz, op.x, op.y, op.z)
          if (od < minOther) minOther = od
        }
      }
      // The vertical profile can only climb at maxClimbRate; if a tree or
      // slope right after the hold demands more than that, the bird would
      // have to jump at the release point.  Reject such departure headings.
      const short = needAt(px, pz) - T.maxClimbRate * dt - py
      if (short > climbShort) climbShort = short
    }
    const otherClear = avoidAt ? 5.2 : 0
    const otherOK = minOther >= otherClear
    const feasible = minD >= safeMin && climbShort <= 0.25 && otherOK
    const cost = (feasible ? 0 : 1000) + Math.max(0, safeMin - minD) * 12 + Math.max(0, climbShort) * 8 + Math.max(0, otherClear - minOther) * 8 + ci * 0.05
    if (!best || cost < best.cost) best = { vx, vz, vy: 0, minD, cost }
    if (feasible) return { vx, vz, vy: 0, minD }
  }
  return best
}

function makeNominalPlan(ctx, opts, bird, safeSpawn, sNom) {
  const T = opts
  const N = ctx.times.length
  const x = new Float64Array(N)
  const y = new Float64Array(N)
  const z = new Float64Array(N)
  const locked = new Uint8Array(N)
  const spawnIdx = sNom.idx
  const spawnTime = ctx.times[spawnIdx]
  const vx = bird.vx || 0
  const vy = bird.vy || 0
  const vz = bird.vz || 0
  for (let i = 0; i < spawnIdx; i++) {
    x[i] = safeSpawn.x; y[i] = safeSpawn.y; z[i] = safeSpawn.z
  }
  for (let i = spawnIdx; i < N; i++) {
    const dt = ctx.times[i] - spawnTime
    x[i] = safeSpawn.x + vx * dt
    y[i] = safeSpawn.y + vy * dt
    z[i] = safeSpawn.z + vz * dt
  }
  return {
    id: bird.id,
    bird,
    hover: false,
    spawnTime,
    spawnIdx,
    spawnPos: { ...safeSpawn },
    x, y, z, locked,
    obstacleMode: 'lift',
    clusters: [],
    hovers: [],
  }
}

// ---------------------------------------------------------------------------
// projection / smoothing passes
// ---------------------------------------------------------------------------

function requiredYAt(ctx, T, p, i) {
  let need = ctx.terrainAt(p.x[i], p.z[i]) + T.terrainMargin
  if (p.obstacleMode === 'lift') {
    for (const o of ctx.field.query(p.x[i], p.z[i])) {
      const hd = Math.hypot(p.x[i] - o.x, p.z[i] - o.z)
      if (hd < o.radius + T.obstacleHoriz) {
        const top = o.top + T.obstacleVert
        if (top > need) need = top
      }
    }
  }
  return need
}

// Hover birds (approach / departure) swerve horizontally around tree crowns
// and buildings instead of climbing over them: the orbit altitude is only
// 7.7 m from the UAV, so a 20-40 m canopy detour would force a violent dive
// just before the hold.  (Non-hover birds glide over canopy in relaxY.)
function projectObstaclesHorizontal(plans, ctx, T) {
  const N = ctx.times.length
  let moved = 0
  for (const p of plans) {
    if (p.obstacleMode !== 'lateral' || p.spawnIdx >= N) continue
    for (let i = p.spawnIdx; i < N; i++) {
      if (p.locked[i]) continue
      const px = p.x[i]
      const pz = p.z[i]
      for (const o of ctx.field.query(px, pz)) {
        const hd = Math.hypot(p.x[i] - o.x, p.z[i] - o.z)
        if (hd >= o.radius + T.obstacleHoriz) continue
        if (p.y[i] >= o.top + T.obstacleVert) continue
        const keep = o.radius + T.obstacleHoriz + 0.06
        let ux
        let uz
        if (hd > 1e-3) {
          ux = (p.x[i] - o.x) / hd
          uz = (p.z[i] - o.z) / hd
        } else {
          const a = (p.id * 1.31 + i * 0.73) % TWO_PI
          ux = Math.cos(a)
          uz = Math.sin(a)
        }
        const nx = o.x + ux * keep
        const nz = o.z + uz * keep
        moved += Math.abs(nx - p.x[i]) + Math.abs(nz - p.z[i])
        p.x[i] = nx
        p.z[i] = nz
      }
    }
  }
  return moved
}

// Wide Gaussian kernel used to shape the vertical profile (sigma ~1.0 s,
// radius 12 samples = +/-1.2 s).  Repeated rounds spread climbs/descents over
// many seconds so terrain following cannot create 10+ m/s vertical spikes.
const Y_KERNEL_RADIUS = 12
const Y_KERNEL = (() => {
  const sigma = 1.0 / STEP
  const w = new Float64Array(2 * Y_KERNEL_RADIUS + 1)
  let sum = 0
  for (let d = -Y_KERNEL_RADIUS; d <= Y_KERNEL_RADIUS; d++) {
    const v = Math.exp(-(d * d) / (2 * sigma * sigma))
    w[d + Y_KERNEL_RADIUS] = v
    sum += v
  }
  for (let i = 0; i < w.length; i++) w[i] /= sum
  return w
})()

function smoothY(plans, ctx, T, rounds) {
  // Build a smooth vertical profile above the terrain/canopy requirement:
  //   1. raise req by a look-ahead window (start climbing before a tree/slope),
  //   2. forward/backward slope-limited passes (don't dive after a peak; climb
  //      early before a tree) - these are the key to keeping |v| <= ~10 m/s,
  //   3. wide Gaussian smoothing, then clamp back to the requirement.
  // Orbiting samples are fixed; the analysis approach/departure curves are the
  // starting point, so a clear approach corridor simply keeps its smooth
  // descent to the hold altitude.
  const N = ctx.times.length
  const R = Y_KERNEL_RADIUS
  const H = Math.max(1, Math.round(Math.max(0.5, T.lookahead) / STEP))
  for (const p of plans) {
    if (p.spawnIdx >= N) continue
    // Per-plan vertical rate limits: a hover bird whose hold sits far below
    // its safe spawn (e.g. a long HOVER mission on a ridge) may need a faster
    // descent to reach the 7.7 m circle without a jump; allow it up to ~7 m/s.
    const maxRise = p.maxRiseRate || T.maxClimbRate
    const maxDrop = p.maxDropRate || T.maxDescentRate
    const raw = p._rawReq || (p._rawReq = new Float64Array(N))
    const sreq = p._smoothReq || (p._smoothReq = new Float64Array(N))
    const req = p._req || (p._req = new Float64Array(N))
    raw.fill(-Infinity)
    for (let i = p.spawnIdx; i < N; i++) {
      if (!p.locked[i]) raw[i] = requiredYAt(ctx, T, p, i)
    }
    // Pre-smooth the requirement itself (weighted only over unlocked samples):
    // this raises the profile slightly before a cliff/drop and spreads canopy
    // bumps, so the clamped profile does not have to follow sharp steps.
    for (let i = p.spawnIdx; i < N; i++) {
      if (p.locked[i]) { sreq[i] = -Infinity; continue }
      let acc = 0
      let wsum = 0
      for (let d = -R; d <= R; d++) {
        const j = i + d < p.spawnIdx ? p.spawnIdx : i + d >= N ? N - 1 : i + d
        if (p.locked[j] || raw[j] === -Infinity) continue
        const w = Y_KERNEL[d + R]
        acc += raw[j] * w
        wsum += w
      }
      const v = wsum > 0 ? acc / wsum : raw[i]
      sreq[i] = Math.max(raw[i], v)
    }
    // Look-ahead lower bound: start climbing before entering a canopy column
    // (or a rising slope) instead of jumping up at the first sample inside it.
    for (let i = N - 1; i >= p.spawnIdx; i--) {
      if (p.locked[i]) { req[i] = -Infinity; continue }
      let m = sreq[i]
      const jEnd = Math.min(N - 1, i + H)
      for (let j = i + 1; j <= jEnd; j++) {
        if (sreq[j] > m) m = sreq[j]
      }
      req[i] = m
    }
    const spawnY0 = p.y[p.spawnIdx]
    const src = new Float64Array(N)
    // Boundary caps: a run of unlocked samples next to a locked orbit may not
    // rise/fall faster than the vertical rate limits away from that boundary,
    // which guarantees C0 continuity at the hold hand-off.
    const applyCaps = () => {
      let i = p.spawnIdx
      while (i < N) {
        if (p.locked[i]) { i++; continue }
        let a = i
        while (i < N && !p.locked[i]) i++
        const b = i - 1
        if (a > p.spawnIdx && p.locked[a - 1]) {
          const yl = p.y[a - 1]
          const tl = ctx.times[a - 1]
          for (let k = a; k <= b; k++) {
            const cap = yl + maxRise * (ctx.times[k] - tl)
            if (p.y[k] > cap) p.y[k] = cap
            if (p.y[k] < raw[k]) p.y[k] = raw[k]
          }
        }
        if (b < N - 1 && p.locked[b + 1]) {
          const yr = p.y[b + 1]
          const tr = ctx.times[b + 1]
          for (let k = b; k >= a; k--) {
            const cap = yr + maxDrop * (tr - ctx.times[k])
            if (p.y[k] > cap) p.y[k] = cap
            if (p.y[k] < raw[k]) p.y[k] = raw[k]
          }
        }
      }
    }
    for (let round = 0; round < rounds; round++) {
      // forward: limit descent rate (and honour the required floor)
      for (let i = p.spawnIdx; i < N; i++) {
        if (p.locked[i]) continue
        if (i > p.spawnIdx) {
          const dt = ctx.times[i] - ctx.times[i - 1]
          const floor = p.y[i - 1] - maxDrop * dt
          if (p.y[i] < floor) p.y[i] = floor
        }
        if (p.y[i] < req[i]) p.y[i] = req[i]
      }
      // backward: raise early so the bird climbs before a hill/canopy
      for (let i = N - 2; i >= p.spawnIdx; i--) {
        if (p.locked[i]) continue
        const dt = ctx.times[i + 1] - ctx.times[i]
        const floor = p.y[i + 1] - maxRise * dt
        if (p.y[i] < floor) p.y[i] = floor
        if (p.y[i] < req[i]) p.y[i] = req[i]
      }
      applyCaps()
      // smooth
      src.set(p.y)
      for (let i = p.spawnIdx; i < N; i++) {
        if (p.locked[i]) continue
        let sum = 0
        for (let d = -R; d <= R; d++) {
          const j = i + d < p.spawnIdx ? p.spawnIdx : i + d >= N ? N - 1 : i + d
          sum += src[j] * Y_KERNEL[d + R]
        }
        let v = sum
        if (v < req[i]) v = req[i]
        if (i === p.spawnIdx && v < spawnY0) v = spawnY0
        p.y[i] = v
      }
      applyCaps()
    }
    // final slope-limit pass with the exact requirement (no smoothing after)
    for (let i = p.spawnIdx; i < N; i++) {
      if (p.locked[i]) continue
      if (i > p.spawnIdx) {
        const dt = ctx.times[i] - ctx.times[i - 1]
        const floor = p.y[i - 1] - maxDrop * dt
        if (p.y[i] < floor) p.y[i] = floor
      }
      if (p.y[i] < raw[i]) p.y[i] = raw[i]
    }
    for (let i = N - 2; i >= p.spawnIdx; i--) {
      if (p.locked[i]) continue
      const dt = ctx.times[i + 1] - ctx.times[i]
      const floor = p.y[i + 1] - maxRise * dt
      if (p.y[i] < floor) p.y[i] = floor
      if (p.y[i] < raw[i]) p.y[i] = raw[i]
    }
    applyCaps()
    // spawn must be safe
    if (p.y[p.spawnIdx] < spawnY0) p.y[p.spawnIdx] = spawnY0
  }
}

function projectDrone(plans, ctx, opts) {
  // Horizontal-only repulsion: y is left to relaxY (terrain / orbit), so a
  // passing UAV can never yank a bird vertically into a speed spike.  If the
  // vertical offset already makes the 3D distance safe, nothing is changed.
  const T = opts
  const d = ctx.droneCache
  const N = ctx.times.length
  const target = T.droneMargin
  let moved = 0
  for (const p of plans) {
    if (p.spawnIdx >= N) continue
    for (let i = p.spawnIdx; i < N; i++) {
      if (p.locked[i]) continue
      const dy = p.y[i] - d.y[i]
      const hNeed2 = target * target - dy * dy
      if (hNeed2 <= 0) continue
      const hNeed = Math.sqrt(hNeed2)
      const dx = p.x[i] - d.x[i]
      const dz = p.z[i] - d.z[i]
      const h = Math.hypot(dx, dz)
      if (h >= hNeed) continue
      let ux
      let uz
      if (h > 1e-5) {
        ux = dx / h
        uz = dz / h
      } else {
        const a = (p.id * 1.7) % TWO_PI
        ux = Math.cos(a)
        uz = Math.sin(a)
      }
      const nx = d.x[i] + ux * hNeed
      const nz = d.z[i] + uz * hNeed
      moved += Math.abs(nx - p.x[i]) + Math.abs(nz - p.z[i])
      p.x[i] = nx
      p.z[i] = nz
    }
  }
  return moved
}

function pushMovable(p, k, ux, uz, amount, N) {
  // spread the avoidance over a short window so the correction is smooth
  const weights = [1, 0.62, 0.34]
  for (let dk = -2; dk <= 2; dk++) {
    const wgt = weights[Math.abs(dk)]
    if (wgt === undefined) continue
    const i = k + dk
    if (i < p.spawnIdx || i >= N || p.locked[i]) continue
    const piece = amount * wgt
    p.x[i] += ux * piece
    p.z[i] += uz * piece
  }
}

function orbitTangentAt(ctx, p, k) {
  const c = ctx.droneCache
  const ox = p.x[k] - c.x[k]
  const oz = p.z[k] - c.z[k]
  const n = Math.hypot(ox, oz)
  if (n < 1e-6) return { x: 0, z: 1 }
  return { x: -oz / n, z: ox / n }
}

function pushOrbitAway(ctx, p, otherId, k, amount, N) {
  // Move along the orbit tangent (keeps the distance to the UAV); spread over
  // a few samples with each sample's own tangent.
  const weights = [1, 0.62, 0.34]
  for (let dk = -2; dk <= 2; dk++) {
    const wgt = weights[Math.abs(dk)]
    if (wgt === undefined) continue
    const i = k + dk
    if (i < Math.max(0, p.spawnIdx) || i >= N || !p.locked[i]) continue
    const other = p._otherAt && p._otherAt[i]
    // rel = p - other; use current other position passed via p._otherPlan
    const op = p._otherPlan
    const rx = p.x[i] - op.x[i]
    const rz = p.z[i] - op.z[i]
    const tan = orbitTangentAt(ctx, p, i)
    const dot = rx * tan.x + rz * tan.z
    const sign = dot >= 0 ? 1 : -1
    const piece = amount * wgt * sign
    p.x[i] += tan.x * piece
    p.z[i] += tan.z * piece
  }
  void otherId
}

function projectBirdBird(plans, ctx, opts) {
  // Horizontal separation: keeps the vertical terrain profile untouched.
  // Locked orbit samples are only moved along their orbit tangent (preserving
  // the 7.7 m UAV stand-off); every other sample is pushed in x/z.
  const T = opts
  const N = ctx.times.length
  const target = T.birdBirdMargin
  const active = plans.filter((p) => p.spawnIdx < N)
  let moved = 0
  for (let a = 0; a < active.length; a++) {
    for (let b = a + 1; b < active.length; b++) {
      const pa = active[a]
      const pb = active[b]
      const k0 = Math.max(pa.spawnIdx, pb.spawnIdx)
      if (k0 >= N) continue
      for (let k = k0; k < N; k++) {
        const dx = pa.x[k] - pb.x[k]
        const dy = pa.y[k] - pb.y[k]
        const dz = pa.z[k] - pb.z[k]
        const dist = Math.hypot(dx, dy, dz)
        const aLock = !!pa.locked[k]
        const bLock = !!pb.locked[k]
        // Extra clearance whenever one bird is pinned on its hover orbit: the
        // other bird must detour around the whole orbit bubble in time, so the
        // orbiting bird can release/depart without being shoved sideways.
        const effTarget = aLock !== bLock && ((aLock && pa.release && pa.release[k]) || (bLock && pb.release && pb.release[k])) ? target + 1.2 : target
        if (dist >= effTarget) continue
        const aProt = !aLock && pa.protect && pa.protect[k]
        const bProt = !bLock && pb.protect && pb.protect[k]
        if (aLock && bLock) {
          const need = target - dist + 0.15
          pa._otherPlan = pb
          pb._otherPlan = pa
          pushOrbitAway(ctx, pa, pb.id, k, need * 0.5, N)
          pushOrbitAway(ctx, pb, pa.id, k, need * 0.5, N)
          pa._otherPlan = null
          pb._otherPlan = null
          moved += need
          continue
        }
        // Required horizontal distance for the 3D target at the current dy.
        const hNeed2 = effTarget * effTarget - dy * dy
        if (hNeed2 <= 0) continue
        const hNeed = Math.sqrt(hNeed2)
        const h = Math.hypot(dx, dz)
        if (h >= hNeed) continue
        const need = hNeed - h + 0.06
        let ux
        let uz
        if (h > 1e-4) {
          ux = dx / h
          uz = dz / h
        } else {
          // stacked vertically: separate along a deterministic horizontal dir
          const ang = ((pa.id * 2.3 + pb.id * 1.7) % TWO_PI)
          ux = Math.cos(ang)
          uz = Math.sin(ang)
        }
        if (!aLock && bLock) {
          pushMovable(pa, k, ux, uz, need, N)
        } else if (aLock && !bLock) {
          pushMovable(pb, k, -ux, -uz, need, N)
        } else if (aProt && !bProt) {
          // A bird just leaving its hover orbit must not be shoved off its
          // release curve; the free transit bird does the whole detour.
          const needP = effTarget - dist + 0.06
          pushMovable(pb, k, -ux, -uz, needP, N)
        } else if (bProt && !aProt) {
          const needP = effTarget - dist + 0.06
          pushMovable(pa, k, ux, uz, needP, N)
        } else {
          pushMovable(pa, k, ux, uz, need * 0.5, N)
          pushMovable(pb, k, -ux, -uz, need * 0.5, N)
        }
        moved += need
      }
    }
  }
  return moved
}

function smoothUnlockedXZ(plans, ctx) {
  const N = ctx.times.length
  const w0 = 1 / 16
  const w1 = 4 / 16
  const w2 = 6 / 16
  for (const p of plans) {
    if (p.spawnIdx >= N) continue
    let a = p.spawnIdx
    while (a < N) {
      if (p.locked[a]) { a++; continue }
      let b = a
      while (b + 1 < N && !p.locked[b + 1]) b++
      applySmoothRunXZ(p, a, b, w0, w1, w2)
      a = b + 1
    }
  }
}

function applySmoothRunXZ(p, a, b, w0, w1, w2) {
  const len = b - a + 1
  if (len < 4) return
  // Pin both ends of the run (spawn, orbit boundary, departure start): a
  // clamped kernel would otherwise diffuse the faster interior backwards into
  // the boundary sample and create a velocity spike at the orbit hand-off.
  const xs = p.x.slice(a, b + 1)
  const zs = p.z.slice(a, b + 1)
  // Leave the two samples at each end untouched as well: they carry the
  // analytic hand-off to the orbit / departure and must not be diffused.
  for (let k = 2; k < len - 2; k++) {
    const i0 = Math.max(0, k - 2)
    const i1 = Math.max(0, k - 1)
    const i2 = k
    const i3 = Math.min(len - 1, k + 1)
    const i4 = Math.min(len - 1, k + 2)
    p.x[a + k] = xs[i0] * w0 + xs[i1] * w1 + xs[i2] * w2 + xs[i3] * w1 + xs[i4] * w0
    p.z[a + k] = zs[i0] * w0 + zs[i1] * w1 + zs[i2] * w2 + zs[i3] * w1 + zs[i4] * w0
  }
}

function projectAll(plans, ctx, opts) {
  const T = opts
  const N = ctx.times.length
  // "Protected" samples: the first ~1.2 s of each unlocked run right after an
  // orbit.  These are the release curve leaving a hover; keep them unpushed by
  // passing birds (the passing bird takes the full detour instead).
  for (const p of plans) {
    if (!p.protect) {
      p.protect = new Uint8Array(N)
      for (let k = 1; k < N; k++) {
        if (!p.locked[k] && p.locked[k - 1]) {
          for (let j = k; j < Math.min(N, k + 13); j++) {
            if (p.locked[j]) break
            p.protect[j] = 1
          }
        }
      }
    }
    // Release zone: the last ~0.8 s of each locked orbit.  A passing bird gets
    // extra clearance there so it is already out of the way when the orbiting
    // bird starts its departure curve (otherwise the release gets pushed and
    // produces a speed/accel spike).
    if (!p.release) {
      p.release = new Uint8Array(N)
      for (const c of p.clusters || []) {
        for (let j = Math.max(c.i0, c.i1 - 8); j <= c.i1; j++) p.release[j] = 1
      }
    }
  }
  const iters = Math.max(4, T.iterations | 0)
  const smoothIters = Math.min(iters - 2, Math.max(0, T.smoothIterations | 0))
  for (let iter = 0; iter < iters; iter++) {
    projectObstaclesHorizontal(plans, ctx, T)
    projectDrone(plans, ctx, T)
    projectBirdBird(plans, ctx, T)
    smoothY(plans, ctx, T, 3)
    if (iter < smoothIters) smoothUnlockedXZ(plans, ctx)
  }
  // Converge the horizontal constraints (obstacles / UAV / bird-bird) without
  // smoothing; the vertical profile is re-fitted after every pass so terrain,
  // canopy and the orbit hand-off stay safe.
  for (let k = 0; k < 8; k++) {
    const m1 = projectObstaclesHorizontal(plans, ctx, T)
    const m2 = projectDrone(plans, ctx, T)
    const m3 = projectBirdBird(plans, ctx, T)
    smoothY(plans, ctx, T, 2)
    if (m1 + m2 + m3 < 0.002) break
  }
  // Last guard: terrain/canopy must never be violated after any final tweak.
  smoothY(plans, ctx, T, 3)
}

// Position of a plan at arbitrary time t (0.1 s sample grid, linear interp).
// Returns null before the bird's visual spawn (invisible birds do not occupy
// airspace for avoidance purposes).
function planPosAt(plan, ctx, t) {
  const times = ctx.times
  const N = times.length
  if (plan.spawnIdx >= N || t < times[plan.spawnIdx] - 1e-9) return null
  if (t >= times[N - 1]) return { x: plan.x[N - 1], y: plan.y[N - 1], z: plan.z[N - 1] }
  const f = (t - times[0]) / STEP
  let i = Math.floor(f)
  if (i < plan.spawnIdx) i = plan.spawnIdx
  if (i >= N - 1) return { x: plan.x[N - 1], y: plan.y[N - 1], z: plan.z[N - 1] }
  const a = f - i
  return {
    x: lerp(plan.x[i], plan.x[i + 1], a),
    y: lerp(plan.y[i], plan.y[i + 1], a),
    z: lerp(plan.z[i], plan.z[i + 1], a),
  }
}

// Re-select departure directions for hover birds whose release curve would
// pass too close to other birds' planned tracks.  The first planning pass does
// not know the other birds' actual paths (hover birds detour to their holds),
// so this post-pass checks the assembled tracks, retunes the departure, and
// lets the safety projection re-converge.
function retuneDepartures(plans, ctx, T) {
  const N = ctx.times.length
  let changed = 0
  for (const p of plans) {
    if (!p.hover || p.spawnIdx >= N || !p.clusters || !p.clusters.length) continue
    const others = plans.filter((q) => q !== p && q.spawnIdx < N)
    if (!others.length) continue
    const avoidAt = (t) => {
      const out = []
      for (const q of others) {
        const qp = planPosAt(q, ctx, t)
        if (qp) out.push(qp)
      }
      return out
    }
    for (const c of p.clusters) {
      if (!c.pEnd || !c.vEnd || c.i1 + 1 >= N) continue
      let minOther = Infinity
      const kEnd = Math.min(N - 1, c.i1 + 90)
      for (let k = c.i1 + 1; k <= kEnd; k += 2) {
        for (const q of others) {
          const qp = planPosAt(q, ctx, ctx.times[k])
          if (!qp) continue
          const d = dist3(p.x[k], p.y[k], p.z[k], qp.x, qp.y, qp.z)
          if (d < minOther) minOther = d
        }
      }
      if (minOther >= 5.4) continue
      const dep = chooseDeparture(ctx, T, p.bird, c.pEnd, c.vEnd, c.t1, avoidAt)
      const tau = T.departureTau
      for (let k = c.i1 + 1; k < N; k++) {
        const dt = ctx.times[k] - c.t1
        const f = (1 - Math.exp(-dt / tau)) * tau
        p.x[k] = c.pEnd.x + dep.vx * dt + (c.vEnd.x - dep.vx) * f
        p.y[k] = c.pEnd.y + dep.vy * dt + (c.vEnd.y - dep.vy) * f
        p.z[k] = c.pEnd.z + dep.vz * dt + (c.vEnd.z - dep.vz) * f
      }
      changed++
    }
  }
  return changed
}

// ---------------------------------------------------------------------------
// velocities, tracks, public functions
// ---------------------------------------------------------------------------

function computeVelocities(p, times) {
  const N = times.length
  const vx = new Float64Array(N)
  const vy = new Float64Array(N)
  const vz = new Float64Array(N)
  if (p.spawnIdx >= N) return { vx, vy, vz }
  for (let i = p.spawnIdx; i < N; i++) {
    const i0 = i === p.spawnIdx ? p.spawnIdx : i - 1
    const i1 = i === N - 1 ? N - 1 : i + 1
    if (i1 === i0) {
      vx[i] = p.bird.vx || 0
      vy[i] = p.bird.vy || 0
      vz[i] = p.bird.vz || 0
      continue
    }
    const dt = times[i1] - times[i0]
    vx[i] = dt > 1e-9 ? (p.x[i1] - p.x[i0]) / dt : 0
    vy[i] = dt > 1e-9 ? (p.y[i1] - p.y[i0]) / dt : 0
    vz[i] = dt > 1e-9 ? (p.z[i1] - p.z[i0]) / dt : 0
  }
  return { vx, vy, vz }
}

/**
 * Build the replay-ready visual bird motion.
 *
 * All parameters are optional except that you normally pass `result` (the
 * /api/plan response) and/or `terrainAt` / `droneAt`.  Missing terrain, trees,
 * buildings and the drone timeline are derived from `result`.
 */
export function buildBirdMotion(input = {}) {
  const tBuild0 = nowMs()
  const ctx = normalizeEnv(input)
  const T = { ...BUILD_DEFAULTS, ...(input.options || input.opts || {}) }
  const { times, duration } = buildTimes(ctx.duration, STEP)
  ctx.times = times
  ctx.duration = duration

  // drone positions on the sample grid (used by projections)
  const N = times.length
  const dx = new Float64Array(N)
  const dy = new Float64Array(N)
  const dz = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const d = ctx.droneAt(times[i])
    dx[i] = d.x; dy[i] = d.y; dz[i] = d.z
  }
  ctx.droneCache = { x: dx, y: dy, z: dz }

  const rawBirds = (ctx.result?.birds || [])
    .filter((b) => b && Number.isFinite(Number(b.id)))
    .map((b) => ({
      id: Number(b.id),
      spawn_t: Number.isFinite(Number(b.spawn_t)) ? Number(b.spawn_t) : 0,
      x0: Number(b.x0) || 0,
      y0: Number(b.y0) || 0,
      z0: Number(b.z0) || 0,
      vx: Number(b.vx) || 0,
      vy: Number(b.vy) || 0,
      vz: Number(b.vz) || 0,
    }))
    .sort((a, b) => a.id - b.id)

  const hoverInfo = resolveHoverWindows(ctx.result, { duration, hoverWindows: input.hoverWindows || ctx.result?.hoverWindows })
  const hovers = hoverInfo.hovers

  const plans = []
  // Orbit bands are shared across birds so later birds can place their sweep
  // on the opposite side of a UAV that is already being orbited by another bird.
  const sharedBands = []
  for (const bird of rawBirds) {
    const windows = hovers.filter((h) => h.birdId === bird.id)
    const sNom = { idx: indexAtOrAfter(times, Math.max(0, bird.spawn_t)), time: 0 }
    sNom.time = times[sNom.idx]
    const invisible = bird.spawn_t > duration + 1e-9 || sNom.idx >= N
    const nominalSpawn = invisible
      ? makeSafeSpawn(ctx, T, bird.x0, bird.z0, bird.y0, Math.min(duration, bird.spawn_t > 0 ? bird.spawn_t : 0))
      : makeSafeSpawn(ctx, T, bird.x0, bird.z0, bird.y0, sNom.time)

    if (invisible || !windows.length) {
      const plan = makeNominalPlan(ctx, T, bird, nominalSpawn, sNom)
      if (invisible) {
        // spawn after the mission: never visible, but remember the safe point
        plan.spawnTime = Math.max(0, bird.spawn_t)
        plan.spawnIdx = N
        plan.spawnPos = nominalSpawn
        plan.x.fill(nominalSpawn.x); plan.y.fill(nominalSpawn.y); plan.z.fill(nominalSpawn.z)
      }
      plans.push(plan)
      continue
    }

    const rawClusters = buildRawClusters(windows, ctx, T)
    if (!rawClusters.length) {
      plans.push(makeNominalPlan(ctx, T, bird, nominalSpawn, sNom))
      continue
    }
    const plan = makeHoverPlan(ctx, T, bird, rawClusters, windows, nominalSpawn, sNom, sharedBands)
    plans.push(plan)
  }

  // joint safety projection (terrain, canopy, buildings, UAV, bird-bird)
  projectAll(plans, ctx, T)
  // Departure directions chosen in the first pass only saw the UAV/terrain;
  // re-tune any release curve that crosses another bird's assembled track.
  for (let round = 0; round < 3; round++) {
    if (retuneDepartures(plans, ctx, T) === 0) break
    projectAll(plans, ctx, T)
  }

  // finalize tracks & velocity arrays
  const tracks = []
  const atData = []
  const spawnTimeMap = new Map()
  const spawnPosMap = new Map()
  const allVel = new Map()
  for (const p of plans) {
    const visible = p.spawnIdx < N
    if (visible && p.spawnIdx > 0) {
      // samples before spawn are not part of the replay path; keep them out of
      // track data, and record the final (projected) spawn position.
      p.spawnPos = { x: p.x[p.spawnIdx], y: p.y[p.spawnIdx], z: p.z[p.spawnIdx] }
      p.spawnTime = times[p.spawnIdx]
    }
    if (!visible) {
      p.spawnTime = Math.max(0, p.bird.spawn_t)
    }
    const vel = computeVelocities(p, times)
    allVel.set(p.id, vel)
    const samples = []
    if (visible) {
      for (let i = p.spawnIdx; i < N; i++) {
        samples.push({ t: times[i], x: p.x[i], y: p.y[i], z: p.z[i] })
      }
    }
    spawnTimeMap.set(p.id, p.spawnTime)
    spawnPosMap.set(p.id, { x: p.spawnPos.x, y: p.spawnPos.y, z: p.spawnPos.z })
    const track = {
      id: p.id,
      hover: !!p.hover,
      spawnTime: p.spawnTime,
      spawnPosition: { x: p.spawnPos.x, y: p.spawnPos.y, z: p.spawnPos.z },
      hovers: p.hovers.map((h) => ({ t0: h.t0, t1: h.t1, tRaw: h.tRaw, source: h.source })),
      samples,
    }
    tracks.push(track)
    atData.push({
      id: p.id,
      spawnIdx: p.spawnIdx,
      spawnTime: p.spawnTime,
      visible,
      x: p.x, y: p.y, z: p.z,
      vx: vel.vx, vy: vel.vy, vz: vel.vz,
    })
  }
  tracks.sort((a, b) => a.id - b.id)
  atData.sort((a, b) => a.id - b.id)

  const tt = (t) => clamp(Number.isFinite(Number(t)) ? Number(t) : 0, 0, duration)

  function at(t) {
    const time = tt(t)
    const out = []
    for (const d of atData) {
      if (!d.visible || time < d.spawnTime - 1e-9) continue
      const N2 = times.length
      // binary search over global times within [spawnIdx, N2-1]
      let lo = d.spawnIdx
      let hi = N2 - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (times[mid] < time) lo = mid + 1
        else hi = mid
      }
      let i1 = lo
      let i0 = i1
      if (i1 > d.spawnIdx && times[i1] > time + 1e-9) i0 = i1 - 1
      else if (i1 < N2 - 1 && times[i1] < time - 1e-9) i0 = i1
      // handle exact/near samples
      let f = 0
      if (i1 !== i0) {
        const span = times[i1] - times[i0]
        f = span > 1e-9 ? clamp((time - times[i0]) / span, 0, 1) : 0
      }
      const x = lerp(d.x[i0], d.x[i1], f)
      const y = lerp(d.y[i0], d.y[i1], f)
      const z = lerp(d.z[i0], d.z[i1], f)
      const vx = lerp(d.vx[i0], d.vx[i1], f)
      const vy = lerp(d.vy[i0], d.vy[i1], f)
      const vz = lerp(d.vz[i0], d.vz[i1], f)
      out.push({ id: d.id, x, y, z, vx, vy, vz })
    }
    return out
  }

  function spawnPosition(id) {
    const p = spawnPosMap.get(Number(id))
    return p ? { x: p.x, y: p.y, z: p.z } : null
  }

  function spawnTime(id) {
    const t = spawnTimeMap.get(Number(id))
    return t === undefined ? null : t
  }

  const hoverSummaries = hovers.map((h) => ({
    birdId: h.birdId,
    t0: h.t0,
    t1: h.t1,
    tRaw: h.tRaw,
    source: h.source,
  }))

  const stats = {
    buildMs: Math.round((nowMs() - tBuild0) * 100) / 100,
    birdCount: rawBirds.length,
    sampleStep: STEP,
    sampleCount: N,
    duration,
    hoverCount: hovers.length,
    hovers: hoverSummaries,
    spawnTimes: Object.fromEntries(tracks.map((tr) => [tr.id, tr.spawnTime])),
    hoverBirds: tracks.filter((tr) => tr.hover).map((tr) => tr.id),
    nonHoverBirds: tracks.filter((tr) => !tr.hover).map((tr) => tr.id),
    clusters: plans.flatMap((p) => (p.clusters || []).map((c) => ({
      birdId: p.id,
      t0: Math.round(c.t0 * 100) / 100,
      t1: Math.round(c.t1 * 100) / 100,
      early: !!c.early,
      radius: c.R,
      vertical: c.DY,
      centerAngleDeg: Math.round((c.centerAngle * 180 / Math.PI) * 10) / 10,
      ampDeg: Math.round((c.amp * 180 / Math.PI) * 10) / 10,
    }))),
  }

  return {
    duration,
    at,
    spawnPosition,
    spawnTime,
    tracks,
    hovers: hoverSummaries,
    stats,
    env: ctx,
    options: T,
  }
}

// ---------------------------------------------------------------------------
// verification / diagnostics
// ---------------------------------------------------------------------------

function resolveVerifyEnv(envInput, motion) {
  if (envInput && typeof envInput === 'object') {
    const hasUsable = envInput._normalized ||
      typeof envInput.terrainAt === 'function' ||
      typeof envInput.droneAt === 'function' ||
      envInput.result ||
      envInput.trees ||
      envInput.buildings
    if (hasUsable) {
      if (envInput._normalized) return envInput
      const merged = { ...envInput }
      if (!merged.result && motion && motion.env && motion.env.result) merged.result = motion.env.result
      if (!(Number(merged.duration) > 0) && motion && Number(motion.duration) > 0) merged.duration = motion.duration
      const e = normalizeEnv(merged)
      return e
    }
  }
  if (motion && motion.env) return motion.env
  return normalizeEnv({})
}

/**
 * Independent diagnostic check of a motion.  Verifies the hard playback
 * guarantees on the 0.1 s grid (or a stricter `opts.step`):
 *  - terrain AGL, tree/building disjunctive clearance, UAV stand-off,
 *    bird-bird separation;
 *  - speed / acceleration / step continuity, no NaN;
 *  - spawn safety and visibility semantics;
 *  - every resolved hover window has its bird passing between 7 and 9 m.
 *
 * Returns a report; `report.ok === true` iff no violation was found.
 */
export function verifyBirdMotion(motion, envInput, opts = {}) {
  if (!motion || typeof motion.at !== 'function') {
    throw new Error('verifyBirdMotion: motion with at(t) is required')
  }
  const V = { ...VERIFY_DEFAULTS, ...opts }
  const E = resolveVerifyEnv(envInput, motion)
  const terrainAt = E.terrainAt
  const droneAt = E.droneAt
  const field = E.field
  const duration = motion.duration
  const step = V.step > 0 ? V.step : 0.1
  const { times: vtimes } = buildTimes(duration, step)

  const counts = {
    terrain: 0, tree: 0, building: 0, obstacle: 0, drone: 0, birdBird: 0,
    speed: 0, accel: 0, jump: 0, nan: 0, spawn: 0, hover: 0, track: 0,
  }
  const violations = []
  const MAX_LIST = 40
  function add(type, info, countKey) {
    if (violations.length < MAX_LIST) violations.push({ type, ...info })
    counts[countKey || type] = (counts[countKey || type] || 0) + 1
  }

  const perBird = new Map()
  function ensurePerBird(id) {
    if (!perBird.has(id)) {
      perBird.set(id, {
        id,
        spawnTime: null,
        spawnPosition: null,
        visible: false,
        minTerrain: Infinity,
        minTreeMargin: Infinity,
        minBuildingMargin: Infinity,
        minObstacleMargin: Infinity,
        minDrone: Infinity,
        maxSpeed: 0,
        maxAccel: 0,
        maxStepSpeed: 0,
        hoverMin: Infinity,
        hoverMax: 0,
      })
    }
    return perBird.get(id)
  }
  // seed perBird with all tracks (so invisible birds are represented too)
  for (const tr of motion.tracks || []) {
    const b = ensurePerBird(tr.id)
    b.spawnTime = motion.spawnTime(tr.id)
    b.spawnPosition = motion.spawnPosition(tr.id)
    b.visible = !!(tr.samples && tr.samples.length)
  }

  const margins = {
    terrain: { min: Infinity, birdId: null, t: null },
    tree: { min: Infinity, birdId: null, t: null, minHoriz: Infinity, minVert: Infinity },
    building: { min: Infinity, birdId: null, t: null, minHoriz: Infinity, minVert: Infinity },
    obstacle: { min: Infinity, birdId: null, t: null },
    drone: { min: Infinity, birdId: null, t: null },
    birdBird: { min: Infinity, pair: null, t: null },
    speed: { max: 0, birdId: null, t: null },
    accel: { max: 0, birdId: null, t: null },
    step: { max: 0, birdId: null, t: null },
  }

  let prevVisible = new Map()
  let sampleCount = 0

  for (let ti = 0; ti < vtimes.length; ti++) {
    const t = vtimes[ti]
    const dtPrev = ti > 0 ? t - vtimes[ti - 1] : 0
    const birds = motion.at(t)
    sampleCount++
    const visibleNow = new Map()
    const dr = droneAt(t)
    if (!Number.isFinite(dr.x) || !Number.isFinite(dr.y) || !Number.isFinite(dr.z)) {
      add('nan', { t, what: 'drone' })
    }

    for (const b of birds) {
      visibleNow.set(b.id, b)
      const rec = ensurePerBird(b.id)
      rec.visible = true
      const x = b.x, y = b.y, z = b.z
      if (![x, y, z, b.vx, b.vy, b.vz].every(Number.isFinite)) {
        add('nan', { birdId: b.id, t })
        continue
      }
      // terrain
      const agl = y - terrainAt(x, z)
      if (agl < rec.minTerrain) rec.minTerrain = agl
      if (agl < margins.terrain.min) margins.terrain = { min: agl, birdId: b.id, t }
      if (agl < V.terrain) add('terrain', { birdId: b.id, t, value: round3(agl) })
      // obstacles (disjunctive: horizontal >= r + 1.4 OR y >= top + 2.2)
      for (const o of field.query(x, z)) {
        const hd = Math.hypot(x - o.x, z - o.z)
        const hMargin = hd - (o.radius + V.obstacleHoriz)
        const vMargin = y - (o.top + V.obstacleVert)
        if (hMargin < 0 && vMargin < 0) {
          add(o.kind === 'building' ? 'building' : 'tree', {
            birdId: b.id, t, x: round3(x), y: round3(y), z: round3(z),
            obstacle: { x: round3(o.x), z: round3(o.z), r: o.radius, top: round3(o.top) },
            horizMargin: round3(hMargin), vertMargin: round3(vMargin),
          }, 'obstacle')
        }
        const margin = Math.max(hMargin, vMargin)
        const isTree = o.kind === 'tree'
        if (isTree) {
          if (margin < rec.minTreeMargin) rec.minTreeMargin = margin
          if (margin < margins.tree.min) margins.tree = { ...margins.tree, min: margin, birdId: b.id, t }
          if (vMargin < 0 && hMargin < margins.tree.minHoriz) margins.tree.minHoriz = hMargin
          if (hMargin < 0 && vMargin < margins.tree.minVert) margins.tree.minVert = vMargin
        } else {
          if (margin < rec.minBuildingMargin) rec.minBuildingMargin = margin
          if (margin < margins.building.min) margins.building = { ...margins.building, min: margin, birdId: b.id, t }
          if (vMargin < 0 && hMargin < margins.building.minHoriz) margins.building.minHoriz = hMargin
          if (hMargin < 0 && vMargin < margins.building.minVert) margins.building.minVert = vMargin
        }
        if (margin < rec.minObstacleMargin) rec.minObstacleMargin = margin
        if (margin < margins.obstacle.min) margins.obstacle = { min: margin, birdId: b.id, t }
      }
      // UAV stand-off
      const dd = dist3(x, y, z, dr.x, dr.y, dr.z)
      if (dd < rec.minDrone) rec.minDrone = dd
      if (dd < margins.drone.min) margins.drone = { min: dd, birdId: b.id, t }
      if (dd < V.drone) add('drone', { birdId: b.id, t, value: round3(dd) })
      // speed
      const spd = Math.hypot(b.vx, b.vy, b.vz)
      if (spd > rec.maxSpeed) rec.maxSpeed = spd
      if (spd > margins.speed.max) margins.speed = { max: spd, birdId: b.id, t }
      if (spd > V.maxSpeed + 1e-6) add('speed', { birdId: b.id, t, value: round3(spd) })
      // step / acceleration relative to previous visible sample
      const prev = prevVisible.get(b.id)
      if (prev && dtPrev > 0) {
        const len = dist3(x, y, z, prev.x, prev.y, prev.z)
        const stepSpd = len / dtPrev
        if (stepSpd > rec.maxStepSpeed) rec.maxStepSpeed = stepSpd
        if (stepSpd > margins.step.max) margins.step = { max: stepSpd, birdId: b.id, t }
        if (stepSpd > V.maxStepSpeed + 1e-6) add('jump', { birdId: b.id, t, value: round3(stepSpd), step: round3(len) })
        if (len > V.maxJump + 1e-6 && stepSpd > V.maxSpeed) {
          // covered by speed/jump; kept for clarity when dt is larger
        }
        const dv = Math.hypot(b.vx - prev.vx, b.vy - prev.vy, b.vz - prev.vz)
        const acc = dv / dtPrev
        if (acc > rec.maxAccel) rec.maxAccel = acc
        if (acc > margins.accel.max) margins.accel = { max: acc, birdId: b.id, t }
        if (acc > V.maxAccel + 1e-6) add('accel', { birdId: b.id, t, value: round3(acc) })
      }
    }

    // bird-bird
    for (let a = 0; a < birds.length; a++) {
      for (let b = a + 1; b < birds.length; b++) {
        const A = birds[a]
        const B = birds[b]
        const d = dist3(A.x, A.y, A.z, B.x, B.y, B.z)
        if (d < margins.birdBird.min) margins.birdBird = { min: d, pair: [A.id, B.id], t }
        if (d < V.birdBird - 1e-6) add('birdBird', { pair: [A.id, B.id], t, value: round3(d) })
      }
    }
    prevVisible = visibleNow
  }

  // ---- hover pass diagnostics ------------------------------------------------
  const hoverReport = []
  let hoverMinOverall = Infinity
  let hoverMaxOverall = 0
  for (const h of motion.hovers || []) {
    const t0 = h.t0
    const t1 = h.t1
    if (!(t1 > t0)) continue
    // sample at the verification step, plus the 0.55*duration pass time
    const passTime = t0 + 0.55 * (t1 - t0)
    const ts = new Set()
    for (let t = t0; t <= t1 + 1e-9; t += Math.min(step, 0.05)) ts.add(Number(t.toFixed(4)))
    ts.add(t0); ts.add(t1); ts.add(Number(passTime.toFixed(4)))
    let minD = Infinity
    let maxD = 0
    let tMin = null
    let passD = null
    let seen = false
    for (const t of [...ts].sort((a, b) => a - b)) {
      const b = motion.at(t).find((bb) => bb.id === h.birdId)
      if (!b) continue
      seen = true
      const dr = droneAt(t)
      const d = dist3(b.x, b.y, b.z, dr.x, dr.y, dr.z)
      if (d < minD) { minD = d; tMin = t }
      if (d > maxD) maxD = d
      if (Math.abs(t - passTime) <= 0.03) passD = d
    }
    const rec = ensurePerBird(h.birdId)
    if (seen) {
      if (minD < rec.hoverMin) rec.hoverMin = minD
      if (maxD > rec.hoverMax) rec.hoverMax = maxD
    }
    if (minD < hoverMinOverall) hoverMinOverall = minD
    if (maxD > hoverMaxOverall) hoverMaxOverall = maxD
    const ok = seen && minD >= V.hoverMin - 1e-6 && minD <= V.hoverMax + 1e-6
    if (!seen) add('hover', { birdId: h.birdId, t0, t1, reason: 'bird not visible in hover window' })
    else if (minD < V.hoverMin - 1e-6) add('hover', { birdId: h.birdId, t0, t1, minDistance: round3(minD), reason: 'hover pass too close' })
    else if (minD > V.hoverMax + 1e-6) add('hover', { birdId: h.birdId, t0, t1, minDistance: round3(minD), reason: 'hover pass too far' })
    hoverReport.push({
      birdId: h.birdId,
      t0: round3(t0),
      t1: round3(t1),
      tRaw: h.tRaw,
      source: h.source,
      minDistance: round3(minD),
      maxDistance: round3(maxD),
      tMin: tMin === null ? null : round3(tMin),
      passTime: round3(passTime),
      passDistance: passD === null ? null : round3(passD),
      ok,
    })
  }

  // ---- spawn / visibility / track diagnostics ---------------------------------
  for (const tr of motion.tracks || []) {
    const rec = ensurePerBird(tr.id)
    const id = tr.id
    const spT = motion.spawnTime(id)
    const spP = motion.spawnPosition(id)
    rec.spawnTime = spT
    rec.spawnPosition = spP
    if (!Number.isFinite(spT) || !spP || ![spP.x, spP.y, spP.z].every(Number.isFinite)) {
      add('spawn', { birdId: id, reason: 'invalid spawn time / position' })
      continue
    }
    const samples = tr.samples || []
    let visibleAtSpawn = false
    if (samples.length) {
      const first = samples[0]
      if (Math.abs(first.t - spT) > 1e-6) add('track', { birdId: id, reason: 'track does not start at spawnTime', firstT: first.t, spawnTime: spT })
      if (dist3(first.x, first.y, first.z, spP.x, spP.y, spP.z) > 0.02) add('spawn', { birdId: id, reason: 'spawnPosition differs from track start' })
      for (let k = 1; k < samples.length; k++) {
        const dt = samples[k].t - samples[k - 1].t
        const expect = k === samples.length - 1 && samples[k].t === duration ? null : 0.1
        if (expect !== null && Math.abs(dt - expect) > 1e-4) {
          add('track', { birdId: id, reason: 'sample step is not 0.1s', at: samples[k].t, dt: round3(dt) })
          break
        }
      }
    }
    // invisible before spawn, visible at spawn
    if (spT > 1e-6) {
      const pre = motion.at(Math.max(0, spT - Math.min(0.05, spT / 2)))
      if (pre.some((b) => b.id === id)) add('spawn', { birdId: id, reason: 'visible before spawn time', spawnTime: spT })
    }
    const atSpawn = motion.at(spT).find((b) => b.id === id)
    if (samples.length && !atSpawn) add('spawn', { birdId: id, reason: 'not visible at spawn time', spawnTime: spT })
    if (atSpawn) {
      visibleAtSpawn = true
      if (dist3(atSpawn.x, atSpawn.y, atSpawn.z, spP.x, spP.y, spP.z) > V.spawnTolerance) {
        add('spawn', { birdId: id, reason: 'spawnPosition differs from at(spawnTime)' })
      }
      // spawn safety (explicitly, even if the verification grid skipped it)
      const agl = spP.y - terrainAt(spP.x, spP.z)
      if (agl < V.terrain) add('spawn', { birdId: id, reason: 'spawn below terrain margin', agl: round3(agl) })
      for (const o of field.query(spP.x, spP.z)) {
        const hd = Math.hypot(spP.x - o.x, spP.z - o.z)
        if (hd < o.radius + V.obstacleHoriz && spP.y < o.top + V.obstacleVert) {
          add('spawn', { birdId: id, reason: 'spawn inside obstacle', kind: o.kind })
        }
      }
      const dsp = droneAt(spT)
      const dspD = dist3(spP.x, spP.y, spP.z, dsp.x, dsp.y, dsp.z)
      if (dspD < V.drone) add('spawn', { birdId: id, reason: 'spawn too close to UAV', distance: round3(dspD) })
    }
    rec.visible = visibleAtSpawn || samples.length > 0
  }

  // ---- finalize report ---------------------------------------------------------
  const violationsTotal = counts.terrain + counts.tree + counts.building + counts.drone +
    counts.birdBird + counts.speed + counts.accel + counts.jump + counts.nan +
    counts.spawn + counts.hover + counts.track

  const roundMargins = (m) => {
    const out = {}
    for (const k of Object.keys(m)) {
      const v = m[k]
      out[k] = { ...v }
      for (const f of ['min', 'max', 'minHoriz', 'minVert']) {
        if (typeof out[k][f] === 'number') out[k][f] = round3(out[k][f])
      }
    }
    return out
  }

  const perBirdArr = [...perBird.values()].map((b) => ({
    ...b,
    minTerrain: fixInf(b.minTerrain),
    minTreeMargin: fixInf(b.minTreeMargin),
    minBuildingMargin: fixInf(b.minBuildingMargin),
    minObstacleMargin: fixInf(b.minObstacleMargin),
    minDrone: fixInf(b.minDrone),
    hoverMin: fixInf(b.hoverMin),
    hoverMax: b.hoverMax || 0,
    maxSpeed: round3(b.maxSpeed),
    maxAccel: round3(b.maxAccel),
    maxStepSpeed: round3(b.maxStepSpeed),
  })).sort((a, b) => a.id - b.id)

  return {
    ok: violationsTotal === 0,
    violationCount: violationsTotal,
    violations,
    counts: {
      terrain: counts.terrain,
      tree: counts.tree,
      building: counts.building,
      obstacle: counts.tree + counts.building,
      drone: counts.drone,
      birdBird: counts.birdBird,
      speed: counts.speed,
      accel: counts.accel,
      jump: counts.jump,
      nan: counts.nan,
      spawn: counts.spawn,
      hover: counts.hover,
      track: counts.track,
    },
    margins: roundMargins(margins),
    hover: {
      windows: hoverReport,
      minDistance: hoverMinOverall === Infinity ? null : round3(hoverMinOverall),
      maxDistance: hoverMaxOverall ? round3(hoverMaxOverall) : null,
    },
    perBird: perBirdArr,
    limits: V,
    samples: sampleCount,
    duration,
    step,
  }
}

function round3(v) {
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v
}

function fixInf(v) {
  return v === Infinity ? null : round3(v)
}

export default { buildBirdMotion, verifyBirdMotion, resolveHoverWindows }