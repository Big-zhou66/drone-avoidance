// Pure analysis model for the mission replay "X-ray" / "why" cards / event
// timeline / 30 s defence tour.
//
// Input: the `/api/plan` result. Output: a plain-JSON model that explains
// *why* the planned trajectory looks the way it does.  No Vue / Three imports;
// safe to import from Node (`node --test src/replay/explain.test.js`).
//
// Metric conventions (kept in sync with the backend engine):
//  * 3-D clearance: horizontal distance d to the obstacle axis, surface gap
//    `max(0, d - radius)`; vertical gap `dy` to [ground, ground + height].
//    `clearance = hypot(surface_gap, dy)` — identical to
//    `backend/app/engine/metrics.py::compute_metrics` (which also includes NFZ
//    cylinders, so clearance here includes them too; `kind` may be 'NFZ').
//  * Safety threshold: `opts.safetyThreshold` > `result.safety.effective` >
//    `result.safety + 0.5` > 5.5 m.  The API does not round-trip `flight_agl`,
//    so direct-flight AGL defaults to `opts.agl` / `result.agl` / 12 m.
//  * Terrain height sampling: **nearest grid node**, exactly like
//    `ConsoleView.vue::terrainAt` (`round((x+extent)/(2*extent)*(N-1))`).
//    This is the same rule the backend uses to place tree/building `ground`,
//    and it keeps the direct-flight reference (`terrain + agl`) identical to
//    the existing frontend `buildDirect`.  It is *not* the backend's bilinear
//    `Terrain.height_at`; on the 2 m grid the difference is small (the default
//    seed's direct reference start is 159.2 m here vs. 159.15 m bilinear).
//  * Hover windows: stationary plateaus in the final `timeline` (adjacent
//    samples with the same xyz and dt >= 1.2 s), paired in ascending
//    `hover_log.t_hover` order — the same convention as `playback.js` and
//    `birdMotion.js::resolveHoverWindows`.  Raw `t_hover` is the insertion
//    time, which shifts the real hold when earlier holds were inserted.
//  * Direct-flight energy estimate: uses the backend power model constants
//    from `result.vehicle` (hover + speed·v² + climb·vz) along the reference
//    line (cruise 8 m/s, no wind, no acceleration/turns).  It is labelled as
//    an estimate everywhere; it is not a backend-simulated mission.
//  * 2-D vs 3-D: the decision layer (`assess_path`) computes *horizontal*
//    clearance (ignoring height), which is why a segment can be a low-clearance
//    HOVER recommendation while the 3-D clearance is comfortably above the
//    threshold (the drone flies over the crown).  Every segment carries both
//    `minClearance` (3-D) and `minClearance2d` (decision-layer horizontal);
//    the replay treats such HOVER segments as DETOUR (no real hold).
//
// Extra fields may be added beyond the required API, but the meanings of the
// required fields never change.

export const EXPLAIN_VERSION = '1.0.0'

const DEFAULT_THRESHOLD = 5.5
const DEFAULT_AGL = 12
const DEFAULT_UNCERTAINTY = 0.5
const DIRECT_SAMPLES = 400 // 401 samples along the straight reference line (>= 200 required)
const MAX_EVENTS = 20 // "~18" cap; 2.5D scenarios with 14 real holds use all 20
const MAX_FINDINGS = 8
const MAX_PROFILE_POINTS = 300
const PROFILE_STEP_MIN = 0.48
const RELATED_EXTRA = 6.5 // obstacles within threshold + 6.5 m are "related"
const HOVER_EDGE_MARGIN = 0.25
const CLIMB_RATE_TOL = 0.35

const BEHAVIOR_LABEL = {
  CRUISE: '巡航',
  DETOUR: '绕行',
  CLIMB: '爬升',
  HOVER: '悬停',
  RETURN: '返航/中止',
}

const REASON_LABEL = {
  'clearance below safety distance': '净空低于安全距离',
  'danger-level risk': '危险级风险（TTC 或净空超限）',
  'warning-level risk': '警告级风险（接近安全阈值）',
  'clearance ok': '净空充足',
  'no safe plan': '无可行航路',
  'bird intercept': '飞鸟航路交汇',
}

const OUTCOME_LABEL = {
  COMPLETE: '任务成功',
  RETURN: '中止任务并返航',
  HOVER: '悬停等待',
  ABORT: '任务失败',
}

const ACTION_LABEL = {
  GO: '继续执行',
  RTH: '返航保护',
  HOLD: '悬停等待',
  ABORT: '中止任务',
}

const FAILURE_TITLE = {
  BATTERY: '电量不足',
  WIND: '风场超出机体能力',
  DYNAMIC: '飞鸟冲突未消解（悬停等待）',
  CLEARANCE: '安全净空不足',
  DYNAMICS: '动力学超限',
  NO_SOLUTION: '无可用航路（返航）',
  PERCEPTION: '感知受限规划失败（返航）',
}

const EVENT_RANK = {
  takeoff: 0,
  direct: 1,
  episode: 2,
  minclear: 3,
  cruise: 4,
  hover: 5,
  bird: 6,
  landing: 7,
  return: 8,
  nfz: 9,
}

// ---------------------------------------------------------------------------
// small numeric / string helpers
// ---------------------------------------------------------------------------

function num(v) {
  if (v === null || v === undefined || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

function round(v, digits = 2) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return null
  const p = 10 ** digits
  const r = Math.round((Number(v) + Number.EPSILON) * p) / p
  return Object.is(r, -0) ? 0 : r
}

function r2(v) {
  return round(v, 2)
}

function clamp(v, a, b) {
  return Math.min(Math.max(v, a), b)
}

function fmt(v, digits = 2) {
  const x = num(v)
  if (x === null) return '—'
  return round(x, digits).toFixed(digits)
}

function fmtInt(v) {
  const x = num(v)
  if (x === null) return '—'
  const s = String(Math.round(x))
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function fmtSigned(v, digits = 2) {
  const x = num(v)
  if (x === null) return '—'
  const s = fmt(x, digits)
  return x > 0 ? `+${s}` : s
}

function truncate(text, max = 64) {
  const s = String(text ?? '')
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

// Elapsed time: sub-100 ms results read better in ms (e.g. a 3 ms unreachable
// search should not claim "0.00 s"); everything else in seconds.
function fmtElapsed(ms) {
  const x = num(ms)
  if (x === null) return '—'
  if (x < 100) return `${fmt(x, 1)} ms`
  return `${fmt(x / 1000)} s`
}

function kindLabel(kind) {
  if (kind === 'TREE') return '树'
  if (kind === 'BUILDING') return '建筑'
  if (kind === 'NFZ') return '禁飞区'
  return '障碍'
}

function radiusWord(kind) {
  return kind === 'TREE' ? '冠幅' : '半径'
}

function obstacleSummary(o, clearance) {
  if (!o) return null
  return {
    kind: o.kind,
    index: o.index,
    x: r2(o.x),
    z: r2(o.z),
    ground: r2(o.ground),
    radius: r2(o.radius),
    height: r2(o.height),
    top: r2(o.top),
    label: o.label,
    clearance: r2(clearance),
  }
}

// First-conflict point: exposed as an ARRAY `[x, y, z]` (ConsoleView's
// `buildDirect` positions the collision marker with `hit[0..2]`) while also
// carrying named properties (`x/y/z/u/along/kind/index/label/clearance...`) so
// Node tests and the explain code can read it like an object.
function hitPoint(base) {
  if (!base) return null
  const arr = [r2(base.x), r2(base.y), r2(base.z)]
  arr.x = arr[0]
  arr.y = arr[1]
  arr.z = arr[2]
  for (const k of ['u', 'along', 'kind', 'index', 'label', 'clearance', 'margin', 'terrain']) {
    if (base[k] !== undefined) arr[k] = base[k]
  }
  return arr
}

// Spatial anchor for findings / events; `t` lets the UI show "发生在 mm:ss"
// and lets `selectFinding` seek the replay directly from the anchor.
function anchorPoint(x, y, z, t) {
  return {
    x: r2(x),
    y: r2(y),
    z: r2(z),
    t: t === null || t === undefined || !Number.isFinite(Number(t)) ? null : r2(Number(t)),
  }
}

function behaviorLabel(behavior) {
  return BEHAVIOR_LABEL[behavior] || behavior || '未知'
}

function reasonLabel(reason) {
  const raw = String(reason || '').trim()
  if (!raw) return '未注明'
  if (REASON_LABEL[raw]) return REASON_LABEL[raw]
  const low = raw.toLowerCase()
  if (low.includes('clearance') && low.includes('below')) return REASON_LABEL['clearance below safety distance']
  if (low.includes('danger')) return REASON_LABEL['danger-level risk']
  if (low.includes('warning')) return REASON_LABEL['warning-level risk']
  if (low.includes('clearance ok')) return REASON_LABEL['clearance ok']
  if (low.includes('no safe plan')) return REASON_LABEL['no safe plan']
  if (low.includes('clearance')) return '净空相关触发'
  if (low.includes('risk')) return '风险触发'
  if (low.includes('bird')) return REASON_LABEL['bird intercept']
  return raw
}

// Short category name for decision reasons, used inside longer sentences to
// avoid nested parentheses like "警告级风险（接近安全阈值）（净空/TTC 判据）".
function riskKindLabel(reason) {
  const low = String(reason || '').toLowerCase()
  if (low.includes('warning')) return '警告级风险'
  if (low.includes('danger')) return '危险级风险'
  if (low.includes('clearance') && low.includes('below')) return '低净空'
  return reasonLabel(reason)
}

// ---------------------------------------------------------------------------
// 3-D clearance to a cylinder (tree crown / building body / NFZ column)
// ---------------------------------------------------------------------------

function obstacleParts(obstacle) {
  if (!obstacle) return null
  if (Array.isArray(obstacle)) {
    // [x, z, ground, radius, height] (API row format)
    const x = num(obstacle[0])
    const z = num(obstacle[1])
    const ground = num(obstacle[2] ?? 0)
    const radius = num(obstacle[3] ?? 0)
    const height = num(obstacle[4] ?? 0)
    if (x === null || z === null || ground === null || radius === null || height === null) return null
    return { x, z, ground, radius, height, top: ground + height }
  }
  if (typeof obstacle !== 'object') return null
  const x = num(obstacle.x)
  const z = num(obstacle.z)
  const ground = num(obstacle.ground ?? 0)
  const radius = num(obstacle.radius ?? 0)
  const height = num(obstacle.height ?? 0)
  if (x === null || z === null || ground === null || radius === null || height === null) return null
  const top = num(obstacle.top)
  return { x, z, ground, radius, height, top: top === null ? ground + height : top }
}

/**
 * 3-D clearance from a point to the surface of an obstacle cylinder.
 *
 * Matches `compute_metrics`: horizontal distance `d` to the axis, surface gap
 * `max(0, d - radius)`, vertical gap `dy` to `[ground, ground + height]`;
 * returns `hypot(surface_gap, dy)` (0 inside the cylinder footprint inside the
 * height band).  `point` may be `{x,y,z}` or `[x,y,z]`; `obstacle` may be
 * `{x,z,ground,radius,height}` (with optional `top`) or the API row
 * `[x,z,ground,radius,height]`.  Returns `Infinity` for invalid inputs (so an
 * absent obstacle never looks like a collision).
 */
export function clearanceToObstacle(point, obstacle) {
  if (!point || !obstacle) return Infinity
  const px = Array.isArray(point) ? num(point[0]) : num(point.x)
  const py = Array.isArray(point) ? num(point[1]) : num(point.y)
  const pz = Array.isArray(point) ? num(point[2]) : num(point.z)
  const o = obstacleParts(obstacle)
  if (px === null || py === null || pz === null || !o) return Infinity
  return clearanceRaw(px, py, pz, o)
}

function clearanceRaw(px, py, pz, o) {
  const dx = px - o.x
  const dz = pz - o.z
  const d = Math.sqrt(dx * dx + dz * dz)
  const surf = d > o.radius ? d - o.radius : 0
  let dy = 0
  if (py > o.top) dy = py - o.top
  else if (py < o.ground) dy = o.ground - py
  if (dy === 0) return surf
  return Math.sqrt(surf * surf + dy * dy)
}

// ---------------------------------------------------------------------------
// terrain / obstacle parsing
// ---------------------------------------------------------------------------

// Nearest-grid-node terrain sampler, identical to ConsoleView.vue::terrainAt.
function makeTerrain(result) {
  const grid = result?.terrain?.heights
  const extent = num(result?.terrain?.extent)
  const usable =
    Array.isArray(grid) && grid.length > 0 && extent !== null && extent > 0 && Array.isArray(grid[0])
  if (!usable) {
    return { available: false, size: 0, extent: 0, at: () => 0 }
  }
  const N = grid.length
  return {
    available: true,
    size: N,
    extent,
    at(x, z) {
      const xx = num(x)
      const zz = num(z)
      if (xx === null || zz === null) return 0
      const gi = Math.min(N - 1, Math.max(0, Math.round(((xx + extent) / (2 * extent)) * (N - 1))))
      const gj = Math.min(N - 1, Math.max(0, Math.round(((zz + extent) / (2 * extent)) * (N - 1))))
      const row = grid[gi]
      const h = Array.isArray(row) ? num(row[gj]) : null
      return h === null ? 0 : h
    },
  }
}

function parseObstacles(list, kind) {
  const out = []
  const labelPrefix = kind === 'TREE' ? '树' : kind === 'BUILDING' ? '建筑' : '禁飞区'
  if (!Array.isArray(list)) return out
  list.forEach((raw, index) => {
    let x
    let z
    let ground
    let radius
    let height
    if (Array.isArray(raw)) {
      x = num(raw[0])
      z = num(raw[1])
      if (kind === 'NFZ') {
        ground = 0
        radius = num(raw[2])
        height = 1000
      } else {
        ground = num(raw[2] ?? 0)
        radius = num(raw[3] ?? 0)
        height = num(raw[4] ?? 0)
      }
    } else if (raw && typeof raw === 'object') {
      x = num(raw.x)
      z = num(raw.z)
      if (kind === 'NFZ') {
        ground = 0
        radius = num(raw.radius ?? raw.r ?? raw[2])
        height = 1000
      } else {
        ground = num(raw.ground ?? 0)
        radius = num(raw.radius ?? 0)
        height = num(raw.height ?? 0)
      }
    }
    if (x === null || z === null || ground === null || radius === null || height === null) return
    out.push({
      kind,
      index, // original array index (0-based) — stable, traceable back to result.trees[i]
      x,
      z,
      ground,
      radius,
      height,
      top: ground + height,
      // Display label is 1-based ("树 #162" = result.trees[161]) so it matches
      // bird ids (#1..#4) and xray.js's pin label (`index + 1`).  `index` above
      // stays 0-based for lookups into result.trees / result.buildings / nfz.
      label: `${labelPrefix} #${index + 1}`,
    })
  })
  return out
}

// ---------------------------------------------------------------------------
// timeline / segments / birds parsing
// ---------------------------------------------------------------------------

function parseTimeline(result) {
  const raw = Array.isArray(result?.timeline) ? result.timeline : []
  const points = []
  for (const p of raw) {
    let x
    let y
    let z
    let t
    if (Array.isArray(p)) {
      x = num(p[0])
      y = num(p[1])
      z = num(p[2])
      t = num(p[3])
    } else if (p && typeof p === 'object') {
      x = num(p.x)
      y = num(p.y)
      z = num(p.z)
      t = num(p.t)
    }
    if (x === null || y === null || z === null || t === null) continue
    points.push({ x, y, z, t })
  }
  points.sort((a, b) => a.t - b.t)
  return points
}

function parseSegments(result) {
  const raw = Array.isArray(result?.decision?.segments) ? result.decision.segments : []
  const out = []
  for (const s of raw) {
    let t0
    let t1
    let behavior
    let reason
    if (Array.isArray(s)) {
      t0 = num(s[0])
      t1 = num(s[1])
      behavior = s[2]
      reason = s[3]
    } else if (s && typeof s === 'object') {
      t0 = num(s.t0 ?? s.start_t)
      t1 = num(s.t1 ?? s.end_t)
      behavior = s.behavior ?? s.action
      reason = s.reason
    }
    if (t0 === null || t1 === null || !behavior) continue
    out.push({
      t0,
      t1: t1 < t0 ? t0 : t1,
      behavior: String(behavior).trim().toUpperCase(),
      reason: reason == null ? '' : String(reason),
    })
  }
  out.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1)
  return out
}

function parseBirds(result) {
  const raw = Array.isArray(result?.birds) ? result.birds : []
  const out = []
  raw.forEach((b, i) => {
    if (!b || typeof b !== 'object') return
    const id = num(b.id ?? b.bird_id ?? i + 1)
    const spawnT = num(b.spawn_t ?? 0)
    const x0 = num(b.x0 ?? 0)
    const y0 = num(b.y0 ?? 0)
    const z0 = num(b.z0 ?? 0)
    const vx = num(b.vx ?? 0)
    const vy = num(b.vy ?? 0)
    const vz = num(b.vz ?? 0)
    const radius = num(b.radius ?? 0.5)
    if (id === null || spawnT === null || x0 === null || y0 === null || z0 === null || radius === null) return
    if (vx === null || vy === null || vz === null) return
    out.push({ id, spawnT, x0, y0, z0, vx, vy, vz, radius })
  })
  return out
}

function birdPositionAt(bird, t) {
  if (t < bird.spawnT - 1e-9) return null
  const dt = t - bird.spawnT
  return { x: bird.x0 + bird.vx * dt, y: bird.y0 + bird.vy * dt, z: bird.z0 + bird.vz * dt }
}

function positionAt(points, t) {
  if (!points || !points.length) return null
  const tt = clamp(num(t) ?? 0, points[0].t, points[points.length - 1].t)
  let lo = 0
  let hi = points.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].t < tt) lo = mid + 1
    else hi = mid
  }
  if (lo <= 0) return { x: points[0].x, y: points[0].y, z: points[0].z, t: points[0].t }
  const a = points[lo - 1]
  const b = points[lo]
  const span = b.t - a.t
  const f = span > 1e-9 ? clamp((tt - a.t) / span, 0, 1) : 0
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    t: tt,
  }
}

// ---------------------------------------------------------------------------
// real hover windows: timeline plateaus paired with raw hover_log
// ---------------------------------------------------------------------------

function detectPlateaus(points) {
  // The backend inserts the hold by duplicating a timeline point with +wait
  // seconds, so a real hold is one adjacent pair with dt >= 1.2 s and an
  // unchanged xyz (plus optional chained pairs for longer holds).
  const plateaus = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const dt = b.t - a.t
    const moved = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    if (dt >= 1.2 && moved <= 0.08) {
      const prev = plateaus[plateaus.length - 1]
      if (
        prev &&
        Math.abs(prev.t1 - a.t) <= 0.06 &&
        Math.hypot(prev.x - a.x, prev.y - a.y, prev.z - a.z) <= 0.15
      ) {
        prev.t1 = b.t
      } else {
        plateaus.push({ t0: a.t, t1: b.t, x: a.x, y: a.y, z: a.z })
      }
    }
  }
  return plateaus
}

function resolveHoverWindows(result, points, duration) {
  const logsRaw = Array.isArray(result?.dynamic?.hover_log) ? result.dynamic.hover_log : []
  const rawLogs = []
  logsRaw.forEach((h, idx) => {
    if (!h || typeof h !== 'object') return
    const birdId = num(h.bird_id ?? h.birdId)
    const tHover = num(h.t_hover ?? h.t0)
    const dur = num(h.duration ?? h.dur ?? 0)
    if (birdId === null || tHover === null || dur === null || dur <= 0) return
    rawLogs.push({
      birdId,
      tHover,
      duration: dur,
      reason: h.reason == null ? '' : String(h.reason),
      idx,
    })
  })
  if (!rawLogs.length) return { hovers: [], plateaus: [], rawLogs: [] }

  const plateaus = detectPlateaus(points)
  // Keep only plateaus whose length is compatible with a logged hold length
  // (same filter as birdMotion.js) so a stray 1.2 s slowdown is not paired.
  const loggedDurations = new Set(rawLogs.map((l) => Math.round(l.duration * 10) / 10))
  const candidates = plateaus
    .filter((p) => {
      if (p.t0 >= duration - 0.05) return false
      const d = p.t1 - p.t0
      for (const ld of loggedDurations) if (Math.abs(d - ld) <= CLIMB_RATE_TOL) return true
      return false
    })
    .sort((a, b) => a.t0 - b.t0)
  // Sort raw logs ascending by insertion time (ties keep log order) and pair
  // 1:1 with chronological holds; unpaired logs fall back to raw insertion time.
  const logsSorted = rawLogs.slice().sort((a, b) => a.tHover - b.tHover || a.idx - b.idx)
  const paired = Math.min(logsSorted.length, candidates.length)
  const hovers = []
  for (let i = 0; i < paired; i++) {
    const log = logsSorted[i]
    const pl = candidates[i]
    const t0 = Math.max(0, pl.t0)
    const t1 = Math.min(duration, pl.t1)
    if (t1 <= t0 + 0.2) continue
    hovers.push({
      birdId: log.birdId,
      t0,
      t1,
      duration: t1 - t0,
      tRaw: log.tHover,
      logDuration: log.duration,
      reason: log.reason,
      source: 'timeline',
    })
  }
  for (let i = paired; i < logsSorted.length; i++) {
    const log = logsSorted[i]
    if (log.tHover >= duration - 0.05) continue
    const t0 = Math.max(0, log.tHover)
    const t1 = Math.min(duration, log.tHover + log.duration)
    if (t1 <= t0 + 0.2) continue
    hovers.push({
      birdId: log.birdId,
      t0,
      t1,
      duration: t1 - t0,
      tRaw: log.tHover,
      logDuration: log.duration,
      reason: log.reason,
      source: 'log',
    })
  }
  hovers.sort((a, b) => a.t0 - b.t0 || a.birdId - b.birdId)
  return { hovers, plateaus: candidates, rawLogs }
}

// ---------------------------------------------------------------------------
// bird nominal-line vs timeline
// ---------------------------------------------------------------------------

function computeBirdConflicts(birds, points, threshold, uncertainty) {
  const out = []
  for (const b of birds) {
    const speed = Math.hypot(b.vx, b.vy, b.vz)
    let best = null
    for (const p of points) {
      if (p.t < b.spawnT) continue
      const bp = birdPositionAt(b, p.t)
      if (!bp) continue
      const rawDist = Math.hypot(p.x - bp.x, p.y - bp.y, p.z - bp.z)
      const d = rawDist - (b.radius + uncertainty)
      if (!best || d < best.d) best = { d, rawDist, t: p.t, uav: { x: p.x, y: p.y, z: p.z }, bird: bp }
    }
    const passValid = best !== null
    const minDistance = passValid ? r2(best.d) : null
    const t = passValid ? r2(best.t) : null
    const from = birdPositionAt(b, Math.max(0, b.spawnT))
    const tEnd = points.length ? points[points.length - 1].t : 0
    const to = birdPositionAt(b, Math.max(0, tEnd))
    out.push({
      birdId: b.id,
      minDistance,
      t,
      conflict: passValid ? minDistance < threshold - 1e-9 : false,
      passMargin: passValid ? r2(minDistance - threshold) : null,
      rawMinDistance: passValid ? r2(best.rawDist) : null,
      threshold,
      spawnT: r2(b.spawnT),
      speed: r2(speed),
      radius: r2(b.radius),
      uncertainty: r2(uncertainty),
      uav: passValid ? { x: r2(best.uav.x), y: r2(best.uav.y), z: r2(best.uav.z) } : null,
      bird: passValid ? { x: r2(best.bird.x), y: r2(best.bird.y), z: r2(best.bird.z) } : null,
      corridor: {
        from: from ? { x: r2(from.x), y: r2(from.y), z: r2(from.z), t: r2(Math.max(0, b.spawnT)) } : null,
        to: to ? { x: r2(to.x), y: r2(to.y), z: r2(to.z), t: r2(Math.max(0, tEnd)) } : null,
      },
    })
  }
  return out
}

function buildBirds(result, birds, conflicts, dynamic, threshold, uncertainty, points) {
  const rawStats = Array.isArray(dynamic?.birds) ? dynamic.birds : []
  const stats = rawStats
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      bird_id: num(s.bird_id ?? s.birdId),
      min_distance: num(s.min_distance ?? s.minDistance),
      t: num(s.t),
    }))
    .filter((s) => s.bird_id !== null)
  const statsById = new Map(stats.map((s) => [s.bird_id, s]))
  const dynamicMin = num(dynamic?.min_distance)
  const stateMin = stats.reduce((m, s) => (s.min_distance !== null && (m === null || s.min_distance < m) ? s.min_distance : m), null)
  const computedMin = conflicts.reduce(
    (m, c) => (c.minDistance !== null && (m === null || c.minDistance < m) ? c.minDistance : m),
    null
  )
  const minDistance = dynamicMin ?? stateMin ?? computedMin
  const events = Array.isArray(dynamic?.events)
    ? dynamic.events
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          bird_id: num(e.bird_id ?? e.birdId),
          t: num(e.t),
          distance: num(e.distance),
        }))
    : []
  const unresolved = Boolean(dynamic?.unresolved) || events.length > 0
  const birdCount = num(result?.bird_count) ?? birds.length

  // Closest bird approach: prefer the backend's final dynamic.birds stats
  // (authoritative; matches dynamic.min_distance), fall back to our nominal
  // straight-line recomputation when stats are missing/empty.
  const finiteStats = stats.filter((s) => s.min_distance !== null)
  let closest = null
  if (finiteStats.length) {
    const s = finiteStats.slice().sort((a, b) => a.min_distance - b.min_distance || a.bird_id - b.bird_id)[0]
    const c = conflicts.find((x) => x.birdId === s.bird_id) || null
    const t = s.t === null ? null : r2(s.t)
    const pos = t !== null && points?.length ? positionAt(points, t) : null
    closest = {
      birdId: s.bird_id,
      minDistance: r2(s.min_distance),
      t,
      source: 'dynamic.birds',
      passMargin: r2(s.min_distance - threshold),
      conflict: s.min_distance < threshold - 1e-9,
      speed: c?.speed ?? null,
      radius: c?.radius ?? null,
      uncertainty: c?.uncertainty ?? r2(uncertainty),
      uav: pos ? { x: r2(pos.x), y: r2(pos.y), z: r2(pos.z) } : c?.uav ?? null,
      bird: c?.bird ?? null,
    }
  } else {
    const finiteConf = conflicts.filter((c) => c.minDistance !== null).sort((a, b) => a.minDistance - b.minDistance || a.birdId - b.birdId)
    if (finiteConf.length) {
      const c = finiteConf[0]
      closest = {
        birdId: c.birdId,
        minDistance: c.minDistance,
        t: c.t,
        source: 'computed',
        passMargin: c.passMargin,
        conflict: c.conflict,
        speed: c.speed,
        radius: c.radius,
        uncertainty: c.uncertainty,
        uav: c.uav,
        bird: c.bird,
      }
    }
  }

  return {
    count: birdCount,
    stats,
    statsById,
    conflicts,
    events,
    closest,
    minDistance: r2(minDistance),
    unresolved,
    uncertainty: r2(uncertainty),
    threshold,
    note:
      'conflicts 用标称匀速直线（含 0.5 m 不确定度 + 鸟半径，与后端 assess_dynamic 一致）对最终 timeline 采样点重算；stats 保留后端 dynamic.birds；closest 优先取后端 stats。视觉防穿模航迹由 birdMotion.js 负责。',
  }
}

// ---------------------------------------------------------------------------
// timeline scan: clearance profile, per-segment statistics, related obstacles
// ---------------------------------------------------------------------------

function rawSegmentIndex(segments, t) {
  if (!segments.length) return -1
  const last = segments.length - 1
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k]
    if (t >= s.t0 - 1e-9 && (t < s.t1 - 1e-9 || (k === last && t <= s.t1 + 0.06))) return k
  }
  return t < segments[0].t0 ? 0 : last
}

function segmentIndexForTime(segments, t) {
  if (!segments.length) return -1
  // The backend rounds decision segment boundaries to 0.1 s
  // (`DecisionResult.summary`), so timeline points are matched on the same
  // rounded grid: a point at 14.98 s belongs to the segment that starts at
  // 15.0 s (its true risk point was round(14.98, 1) = 15.0), not to [0, 15.0).
  const rounded = segments.every(
    (s) =>
      Math.abs(s.t0 * 10 - Math.round(s.t0 * 10)) < 1e-6 &&
      Math.abs(s.t1 * 10 - Math.round(s.t1 * 10)) < 1e-6
  )
  const key = rounded ? Math.round(t * 10) / 10 : t
  const last = segments.length - 1
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k]
    if (key >= s.t0 - 0.01 && (key < s.t1 - 1e-9 || (k === last && key <= s.t1 + 0.06))) return k
  }
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k]
    if (key >= s.t0 - 0.06 && key <= s.t1 + 0.06) return k
  }
  return key < segments[0].t0 ? 0 : last
}

function scanTimeline({ points, staticObs, segments, terrain, threshold, duration }) {
  const relatedCutoff = threshold + RELATED_EXTRA
  const infos = []
  const segStats = segments.map(() => ({
    count: 0,
    minC: Infinity,
    minCIndex: -1,
    minH: Infinity,
    minHIndex: -1,
    minAgl: Infinity,
    minAglIndex: -1,
    related: new Map(),
  }))
  let minC = Infinity
  let minCIndex = -1
  let minCInfosIndex = -1
  let maxY = null

  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    let bestC = Infinity
    let bestObs = -1
    let bestH = Infinity
    let bestHObs = -1
    const si = segmentIndexForTime(segments, p.t)
    const st = si >= 0 ? segStats[si] : null
    for (let k = 0; k < staticObs.length; k++) {
      const o = staticObs[k]
      const dx = p.x - o.x
      const dz = p.z - o.z
      const d = Math.sqrt(dx * dx + dz * dz)
      const surf = d > o.radius ? d - o.radius : 0
      let dy = 0
      if (p.y > o.top) dy = p.y - o.top
      else if (p.y < o.ground) dy = o.ground - p.y
      const c = dy === 0 ? surf : Math.sqrt(surf * surf + dy * dy)
      if (c < bestC) {
        bestC = c
        bestObs = k
      }
      const h = d - o.radius
      if (h < bestH) {
        bestH = h
        bestHObs = k
      }
      if (st && (c < relatedCutoff || h < relatedCutoff)) {
        const key = `${o.kind}:${o.index}`
        let e = st.related.get(key)
        if (!e) {
          e = { kind: o.kind, index: o.index, clearance: c, horizontal: h, t: p.t }
          st.related.set(key, e)
        } else {
          if (c < e.clearance) {
            e.clearance = c
            e.t = p.t
          }
          if (h < e.horizontal) e.horizontal = h
        }
      }
    }
    const agl = terrain.available ? p.y - terrain.at(p.x, p.z) : null
    infos.push({
      t: p.t,
      x: p.x,
      y: p.y,
      z: p.z,
      c: bestC,
      obs: bestObs,
      h: bestH,
      hobs: bestHObs,
      agl,
      seg: si,
    })
    if (bestC < minC) {
      minC = bestC
      minCIndex = bestObs
      minCInfosIndex = i
    }
    if (maxY === null || p.y > maxY) maxY = p.y
    if (st) {
      st.count++
      if (bestC < st.minC) {
        st.minC = bestC
        st.minCIndex = i
      }
      if (bestH < st.minH) {
        st.minH = bestH
        st.minHIndex = i
      }
      if (agl !== null && agl < st.minAgl) {
        st.minAgl = agl
        st.minAglIndex = i
      }
    }
  }
  return {
    infos,
    segStats,
    minC,
    minCIndex,
    minCInfosIndex,
    maxY,
    relatedCutoff,
  }
}

function profileIndices(infos, minInfosIndex, duration) {
  const n = infos.length
  if (!n) return []
  if (n <= MAX_PROFILE_POINTS) return infos.map((_, i) => i)
  const span = num(duration) ?? infos[n - 1].t - infos[0].t
  const step = Math.max(PROFILE_STEP_MIN, span / (MAX_PROFILE_POINTS - 4))
  const picked = []
  const seen = new Set()
  let lastT = -Infinity
  for (let i = 0; i < n; i++) {
    if (i === 0 || infos[i].t - lastT >= step - 1e-9 || i === n - 1) {
      picked.push(i)
      seen.add(i)
      lastT = infos[i].t
    }
  }
  if (minInfosIndex >= 0 && !seen.has(minInfosIndex)) picked.push(minInfosIndex)
  picked.sort((a, b) => a - b)
  return picked
}

// ---------------------------------------------------------------------------
// direct-flight reference line
// ---------------------------------------------------------------------------

function buildDirect({ result, terrain, tbObs, nfzObs, start, goal, threshold, agl }) {
  const sx = num(start?.[0])
  const sz = num(start?.[1])
  const gx = num(goal?.[0])
  const gz = num(goal?.[1])
  const empty = {
    available: false,
    agl,
    threshold,
    from: null,
    to: null,
    length: null,
    horizontalLength: null,
    sampleCount: 0,
    minClearance: null,
    minAt: null,
    obstacle: null,
    terrain: { available: terrain.available, minClearance: null, minAt: null, crossed: false, hit: null, deficit: 0 },
    nfz: { margin: null, marginAt: null, crossed: false, penetration: 0, hit: null, zones: nfzObs.length },
    hit: null,
    blocked: false,
    blockedBy: null,
    deficit: 0,
    terrainDeficit: 0,
    nfzPenetration: 0,
    causes: [],
    profile: [],
    brief: '直飞参考线无法计算（缺少起点/终点）',
    explanation: '直飞参考线无法计算：缺少起点/终点坐标。',
  }
  if (sx === null || sz === null || gx === null || gz === null) return empty

  const horizontalLength = Math.hypot(gx - sx, gz - sz)
  const startGround = terrain.available ? terrain.at(sx, sz) : 0
  const goalGround = terrain.available ? terrain.at(gx, gz) : 0
  const sy = startGround + agl
  const gy = goalGround + agl
  const length3d = Math.hypot(horizontalLength, gy - sy)
  const from = { x: r2(sx), y: r2(sy), z: r2(sz) }
  const to = { x: r2(gx), y: r2(gy), z: r2(gz) }

  const profile = []
  let minC = Infinity
  let minInfo = null
  let minTerrain = Infinity
  let minTerrainInfo = null
  let minNfzMargin = Infinity
  let minNfzInfo = null
  let firstTree = null
  let firstTerrain = null
  let firstNfz = null

  for (let i = 0; i <= DIRECT_SAMPLES; i++) {
    const u = i / DIRECT_SAMPLES
    const x = sx + (gx - sx) * u
    const z = sz + (gz - sz) * u
    const y = sy + (gy - sy) * u
    const along = u * horizontalLength

    // nearest tree / building (obstacles only; NFZ handled separately)
    let cBest = Infinity
    let cObs = null
    for (const o of tbObs) {
      const c = clearanceRaw(x, y, z, o)
      if (c < cBest) {
        cBest = c
        cObs = o
      }
    }
    if (cObs && cBest < minC) {
      minC = cBest
      minInfo = { u, along, x, y, z, obs: cObs }
    }
    // terrain
    const terr = terrain.available ? terrain.at(x, z) : null
    const terrClr = terr === null ? null : y - terr
    if (terrClr !== null && terrClr < minTerrain) {
      minTerrain = terrClr
      minTerrainInfo = { u, along, x, y, z, clearance: terrClr }
    }
    // NFZ (horizontal margin; NFZ is a 1000 m tall cylinder)
    let nfzMargin = null
    let nfzZone = null
    for (const z0 of nfzObs) {
      const m = Math.hypot(x - z0.x, z - z0.z) - z0.radius
      if (nfzMargin === null || m < nfzMargin) {
        nfzMargin = m
        nfzZone = z0
      }
    }
    if (nfzMargin !== null && nfzMargin < minNfzMargin) {
      minNfzMargin = nfzMargin
      minNfzInfo = { u, along, x, y, z, zone: nfzZone, margin: nfzMargin }
    }
    const treeConflict = cObs !== null && cBest < threshold - 1e-9
    if (treeConflict && !firstTree) {
      firstTree = {
        u: r2(u),
        along: r2(along),
        x: r2(x),
        y: r2(y),
        z: r2(z),
        kind: cObs.kind,
        index: cObs.index,
        label: cObs.label,
        clearance: r2(cBest),
      }
    }
    if (terrClr !== null && terrClr < 0 && !firstTerrain) {
      firstTerrain = {
        u: r2(u),
        along: r2(along),
        x: r2(x),
        y: r2(y),
        z: r2(z),
        kind: 'TERRAIN',
        index: null,
        label: '地形',
        clearance: r2(terrClr),
        terrain: r2(terr),
      }
    }
    if (nfzMargin !== null && nfzMargin < 0 && !firstNfz) {
      firstNfz = {
        u: r2(u),
        along: r2(along),
        x: r2(x),
        y: r2(y),
        z: r2(z),
        kind: 'NFZ',
        index: nfzZone.index,
        label: nfzZone.label,
        margin: r2(nfzMargin),
        clearance: r2(nfzMargin),
      }
    }
    profile.push({
      u: r2(u),
      along: r2(along),
      x: r2(x),
      y: r2(y),
      z: r2(z),
      clearance: cObs ? r2(cBest) : null,
      kind: cObs ? cObs.kind : null,
      index: cObs ? cObs.index : null,
      terrainClearance: terrClr === null ? null : r2(terrClr),
      nfzMargin: nfzMargin === null ? null : r2(nfzMargin),
    })
  }

  const causes = [firstTree, firstTerrain, firstNfz]
    .filter(Boolean)
    .sort((a, b) => a.u - b.u)
    .map(hitPoint)

  const minClearance = minInfo ? r2(minC) : null
  const obstacle = minInfo ? obstacleSummary(minInfo.obs, minC) : null
  const minAt = minInfo
    ? {
        u: r2(minInfo.u),
        along: r2(minInfo.along),
        x: r2(minInfo.x),
        y: r2(minInfo.y),
        z: r2(minInfo.z),
        obstacle,
      }
    : null

  const terrainCrossed = firstTerrain !== null
  const terrainMin = minTerrainInfo
    ? {
        u: r2(minTerrainInfo.u),
        along: r2(minTerrainInfo.along),
        x: r2(minTerrainInfo.x),
        y: r2(minTerrainInfo.y),
        z: r2(minTerrainInfo.z),
        clearance: r2(minTerrainInfo.clearance),
      }
    : null
  const terrainBlock = {
    available: terrain.available,
    minClearance: terrainMin ? terrainMin.clearance : null,
    minAt: terrainMin,
    crossed: terrainCrossed,
    hit: hitPoint(firstTerrain), // [x,y,z] + {u, along, kind:'TERRAIN', clearance, terrain, ...}
    deficit: terrainCrossed ? r2(Math.max(0, -minTerrain)) : 0,
  }

  const nfzMargin = minNfzInfo ? r2(minNfzInfo.margin) : null
  const nfzMinAt = minNfzInfo
    ? {
        u: r2(minNfzInfo.u),
        along: r2(minNfzInfo.along),
        x: r2(minNfzInfo.x),
        y: r2(minNfzInfo.y),
        z: r2(minNfzInfo.z),
        index: minNfzInfo.zone.index,
        label: minNfzInfo.zone.label,
        margin: nfzMargin,
      }
    : null
  const nfzBlock = {
    margin: nfzMargin,
    marginAt: nfzMinAt,
    crossed: firstNfz !== null,
    penetration: firstNfz !== null ? r2(Math.max(0, -minNfzMargin)) : 0,
    hit: hitPoint(firstNfz), // [x,y,z] + {u, along, kind:'NFZ', index, label, margin, clearance}
    zones: nfzObs.length,
  }

  const hit = causes.length ? causes[0] : null
  const blocked =
    (minClearance !== null && minClearance < threshold - 1e-9) || terrainCrossed || firstNfz !== null
  const blockedBy = hit ? hit.kind : null
  const deficit = minClearance === null ? 0 : r2(Math.max(0, threshold - minClearance))

  // ---- human-readable brief / explanation (Chinese, with real numbers) ----
  const fmtCause = (c) => {
    if (c.kind === 'TERRAIN') return `穿越地形（最低离地 ${fmt(terrainBlock.minClearance)} m，低于地表 ${fmt(terrainBlock.deficit)} m）`
    if (c.kind === 'NFZ') return `穿越${c.label}（最大侵入 ${fmt(nfzBlock.penetration)} m）`
    return `首个冲突在距起点 ${fmt(c.along)} m 处（${c.label}，净空 ${fmt(c.clearance)} m）`
  }
  const notCrossed = []
  if (!terrainCrossed && terrain.available && terrainBlock.minClearance !== null) {
    notCrossed.push(`地形最低离地 ${fmt(terrainBlock.minClearance)} m`)
  }
  if (firstNfz === null && nfzMargin !== null) {
    notCrossed.push(`禁飞区未穿越（最小水平余量 ${fmt(nfzMargin)} m，${nfzMinAt.label}）`)
  }

  let brief
  let explanation
  if (!blocked) {
    const parts = []
    if (minClearance !== null) parts.push(`最小净空 ${fmt(minClearance)} m（${obstacle.label}，阈值 ${fmt(threshold)} m）`)
    else parts.push('无树/建筑障碍')
    parts.push(...notCrossed)
    brief = `直飞无冲突：${parts.join('；')}`
    explanation = `直飞参考线可行：${parts.join('；')}。`
  } else {
    const parts = []
    if (minClearance !== null && minClearance < threshold - 1e-9) {
      parts.push(
        `最小净空 ${fmt(minClearance)} m（${obstacle.label}，阈值 ${fmt(threshold)} m，差 ${fmt(deficit)} m）`
      )
    } else if (minClearance !== null) {
      parts.push(`树/建筑最小净空 ${fmt(minClearance)} m（${obstacle.label}，≥ 阈值 ${fmt(threshold)} m）`)
    } else {
      parts.push('无树/建筑障碍')
    }
    // first conflict is only worth calling out when it is not the min obstacle
    // (otherwise it duplicates the min-clearance clause)
    if (
      hit &&
      (hit.kind === 'TREE' || hit.kind === 'BUILDING') &&
      obstacle &&
      (hit.kind !== obstacle.kind || hit.index !== obstacle.index)
    ) {
      parts.push(fmtCause(hit))
    } else if (hit && hit.kind === 'NFZ') {
      parts.push(fmtCause(hit))
    } else if (hit && hit.kind === 'TERRAIN') {
      parts.push(fmtCause(hit))
    }
    if (terrainCrossed && !(hit && hit.kind === 'TERRAIN')) parts.push(fmtCause(firstTerrain))
    if (firstNfz && !(hit && hit.kind === 'NFZ')) parts.push(fmtCause(firstNfz))
    parts.push(...notCrossed)
    brief = `直飞不可行：${parts.join('；')}`
    explanation = `直飞参考线不可行：${parts.join('；')}。`
  }

  return {
    available: true,
    agl,
    threshold,
    from,
    to,
    length: r2(length3d),
    horizontalLength: r2(horizontalLength),
    sampleCount: DIRECT_SAMPLES + 1,
    minClearance,
    minAt,
    obstacle,
    terrain: terrainBlock,
    nfz: nfzBlock,
    hit,
    blocked,
    blockedBy,
    deficit,
    terrainDeficit: terrainBlock.deficit,
    nfzPenetration: nfzBlock.penetration,
    causes,
    profile,
    brief,
    explanation,
  }
}

// Backend power-model estimate for the straight reference line: take-off from
// ground to the reference altitude, cruise at the vehicle's cruise speed along
// the reference line (wind ignored, acceleration/turn ignored), descent.
// Constants come from `result.vehicle`; fall back to the documented defaults.
function estimateDirectEnergy(direct, result, terrain, agl) {
  if (!direct || !direct.available) return null
  const vcfg = result?.vehicle || {}
  const cruise = num(vcfg.cruise_speed) ?? 8
  const hoverP = num(vcfg.hover_power_w) ?? 260
  const speedP = num(vcfg.speed_power_w) ?? 2.2
  const climbP = num(vcfg.climb_power_w) ?? 95
  const climbRate = num(vcfg.max_climb_rate) ?? 4
  const descRate = num(vcfg.max_descent_rate) ?? 5
  if (!(cruise > 0) || !(climbRate > 0) || !(descRate > 0)) return null
  const sx = direct.from.x
  const sz = direct.from.z
  const gx = direct.to.x
  const gz = direct.to.z
  const startGround = terrain.available ? terrain.at(sx, sz) : direct.from.y - agl
  const goalGround = terrain.available ? terrain.at(gx, gz) : direct.to.y - agl
  let energyWh = 0
  // vertical take-off
  const climb0 = Math.max(0, direct.from.y - startGround)
  if (climb0 > 0) {
    const t = climb0 / climbRate
    energyWh += ((hoverP + speedP * climbRate * climbRate + climbP * climbRate) * t) / 3600
  }
  // cruise along the reference line (3-D length at cruise ground speed)
  const len = direct.length ?? direct.horizontalLength ?? 0
  if (len > 0) {
    const t = len / cruise
    const uy = len > 1e-9 ? (direct.to.y - direct.from.y) / len : 0
    const vz = cruise * uy
    energyWh += ((hoverP + speedP * cruise * cruise + climbP * Math.max(0, vz)) * t) / 3600
  }
  // vertical landing
  const desc = Math.max(0, direct.to.y - goalGround)
  if (desc > 0) {
    const t = desc / descRate
    energyWh += ((hoverP + speedP * descRate * descRate) * t) / 3600
  }
  return r2(energyWh)
}

// ---------------------------------------------------------------------------
// failure / outcome
// ---------------------------------------------------------------------------

function buildFailure(result, metrics, dynamic, threshold, duration) {
  const outcome = String(result?.outcome ?? '').trim().toUpperCase()
  const action = String(result?.action ?? '').trim().toUpperCase()
  if (outcome === 'COMPLETE') return null
  const failureCode = String(result?.failure_code ?? '').trim().toUpperCase()
  const outcomeReason = String(result?.outcome_reason ?? '').trim()
  const failureReason = String(result?.failure_reason ?? '').trim()
  const isFailureOutcome = outcome === 'RETURN' || outcome === 'HOVER' || outcome === 'ABORT'
  if (!isFailureOutcome && !failureCode) return null
  const effectiveOutcome = outcome || (failureCode === 'DYNAMIC' ? 'HOVER' : 'RETURN')
  const effectiveAction = action || (failureCode === 'DYNAMIC' ? 'HOLD' : failureCode ? 'RTH' : '')
  const title = FAILURE_TITLE[failureCode] || OUTCOME_LABEL[effectiveOutcome] || '任务未完成'
  const reason = failureReason || outcomeReason || `${OUTCOME_LABEL[effectiveOutcome] || '任务未完成'}（${failureCode || effectiveOutcome}）`
  const dynMin = num(dynamic?.min_distance)
  const dynUnresolved = Boolean(dynamic?.unresolved) || (Array.isArray(dynamic?.events) && dynamic.events.length > 0)
  return {
    code: failureCode,
    title,
    reason,
    outcome: effectiveOutcome,
    action: effectiveAction,
    outcomeLabel: result?.outcome_label || OUTCOME_LABEL[effectiveOutcome] || effectiveOutcome,
    actionLabel: result?.action_label || ACTION_LABEL[effectiveAction] || effectiveAction,
    dynamicUnresolved: dynUnresolved,
    conflictMinDistance: dynMin,
    batteryPct: num(metrics?.battery_pct),
    minClearance: num(metrics?.min_clearance),
    t: duration > 0 ? r2(duration) : 0,
  }
}

// Failure reason with the title prefixed only when the backend reason does not
// already start with/contain it (avoids "电量不足。电量不足：..." duplication).
function failureStatement(failure) {
  if (!failure) return ''
  const r = String(failure.reason || '').trim()
  const t = String(failure.title || '').trim()
  if (!r) return t
  if (!t || r.includes(t) || r.startsWith(t.slice(0, Math.min(6, t.length)))) return r
  return `${t}：${r}`
}

// Short, number-bearing failure summary for events / tour.
function failureBrief(failure, search, dynamic) {
  if (!failure) return ''
  const code = failure.code
  if (code === 'BATTERY') {
    const pct = failure.batteryPct
    return pct === null ? '电量不足，低于返航余量；中止并返航（RTH）' : `电量不足：到达后预计剩余 ${fmt(pct)}%（低于返航余量）；中止并返航（RTH）`
  }
  if (code === 'DYNAMIC') {
    const d = failure.conflictMinDistance ?? dynamic?.minDistance
    return `飞鸟冲突未消解：最小间距 ${fmt(d)} m；悬停等待（HOLD）`
  }
  if (code === 'CLEARANCE') {
    return `安全净空不足：最小净空 ${fmt(failure.minClearance)} m；中止任务（ABORT）`
  }
  if (code === 'WIND') return '风场超出机体能力；中止并返航（RTH）'
  if (code === 'DYNAMICS') return '动力学超限；中止任务（ABORT）'
  if (code === 'PERCEPTION') return '感知受限规划失败；返航（RTH）'
  if (code === 'NO_SOLUTION') {
    return search?.expanded != null
      ? `无可行航路（搜索扩展 ${fmtInt(search.expanded)} 节点）；返航（RTH）`
      : '无可行航路；返航（RTH）'
  }
  return truncate(failure.reason, 56)
}

// ---------------------------------------------------------------------------
// search / metric summary block
// ---------------------------------------------------------------------------

function buildSearch({ result, direct, clearance, hovers, failure, threshold }) {
  const metrics = result?.metrics || {}
  const searchRaw = result?.search || {}
  const plan = result?.plan || {}
  const modeRaw = String(searchRaw.mode ?? result?.planner ?? '').toLowerCase()
  const is2d = modeRaw === '2.5d' || modeRaw === '25d' || modeRaw === '2.5'
  const plannerLabel = is2d ? '2.5D A*+APF' : '3D A*'
  const expanded = num(searchRaw.expanded) ?? num(plan.expanded)
  const openPeak = num(searchRaw.open_peak) ?? num(plan.open_peak)
  const orderCount = Array.isArray(searchRaw.order) ? searchRaw.order.length : 0
  const traceCount = Array.isArray(searchRaw.trace) ? searchRaw.trace.length : 0
  const elapsedRaw = num(plan.elapsed_ms) ?? num(searchRaw.elapsed_ms)
  const elapsedMs = elapsedRaw !== null && elapsedRaw > 0 ? r2(elapsedRaw) : null
  const planLength = num(metrics.path_length)
  const horizontal = num(direct?.horizontalLength)
  const directLength = horizontal !== null ? r2(horizontal) : null
  const ratio = planLength !== null && directLength !== null && directLength > 1e-6 ? r2(planLength / directLength) : null
  const flightTime = num(metrics.flight_time)
  const energy = num(metrics.energy)
  const batteryPct = num(metrics.battery_pct)
  const minClearance = num(metrics.min_clearance) ?? num(clearance?.min)
  const hoverTimeRaw = num(result?.profile?.hover_time)
  const hoverTime = hoverTimeRaw !== null ? r2(hoverTimeRaw) : r2(hovers.reduce((s, h) => s + h.duration, 0))
  const replans = num(plan.replans)
  const searchTotal = num(searchRaw.total)
  const directEnergy = estimateDirectEnergy(direct, result, makeTerrain(result), num(direct?.agl) ?? DEFAULT_AGL)
  const energyDelta = directEnergy !== null && energy !== null ? r2(energy - directEnergy) : null
  const outcome = String(result?.outcome ?? '').trim().toUpperCase()
  const action = String(result?.action ?? '').trim().toUpperCase()
  const outcomeLabel = result?.outcome_label || OUTCOME_LABEL[outcome] || outcome || ''
  const actionLabel = result?.action_label || ACTION_LABEL[action] || action || ''
  const min = r2(minClearance)
  const course = failure
    ? `${failure.outcomeLabel}${failure.action ? `（${failure.outcome} / ${failure.action}）` : ''}`
    : outcome === 'COMPLETE'
      ? '任务成功（COMPLETE / GO）'
      : outcome
        ? `${outcomeLabel}（${outcome}${action ? ` / ${action}` : ''}）`
        : '结果未注明'

  const parts = []
  const head = `${plannerLabel} 搜索：`
  if (expanded !== null) {
    let s = `扩展 ${fmtInt(expanded)} 个节点`
    if (openPeak !== null) s += `（开放列表峰值 ${fmtInt(openPeak)}）`
    parts.push(s)
  } else {
    parts.push('搜索扩展数据缺失')
  }
  if (elapsedMs !== null) parts.push(`耗时 ${fmtElapsed(elapsedMs)}`)
  if (orderCount || traceCount) parts.push(`扩展采样 ${orderCount} 点 / 搜索树 ${traceCount} 点`)
  let text = head + parts.join('，')
  if (planLength !== null) {
    let s = `；规划路径 ${fmt(planLength)} m`
    if (directLength !== null && ratio !== null) s += `（直飞水平距离 ${fmt(directLength)} m 的 ${fmt(ratio)}×）`
    if (flightTime !== null) s += `，飞行 ${fmt(flightTime)} s`
    if (energy !== null) s += `，能耗 ${fmt(energy)} Wh`
    if (batteryPct !== null) s += `，到达剩余电量 ${fmt(batteryPct)}%`
    text += s
  }
  if (min !== null) text += `；最小净空 ${fmt(min)} m`
  if (hovers.length) text += `；真实悬停 ${hovers.length} 次（累计 ${fmt(hoverTime)} s）`
  text += `；结论：${course}`
  if (failure?.reason) text += `——${failure.reason}`
  text += '。'

  return {
    mode: is2d ? '2.5d' : modeRaw || '3d',
    plannerLabel,
    expanded,
    openPeak,
    orderCount,
    traceCount,
    elapsedMs,
    searchTotal,
    replans,
    planLength: planLength === null ? null : r2(planLength),
    directLength,
    directLength3d: num(direct?.length) === null ? null : r2(direct.length),
    ratio,
    flightTime: flightTime === null ? null : r2(flightTime),
    energy: energy === null ? null : r2(energy),
    batteryPct: batteryPct === null ? null : r2(batteryPct),
    minClearance: min,
    hoverCount: hovers.length,
    hoverTime,
    threshold,
    directEnergyEstimate: directEnergy,
    energyDelta,
    energyEstimateNote:
      '直飞能耗按后端功率模型粗估（result.vehicle 的悬停/速度/爬升功率 + 巡航 8 m/s、无风、忽略加减速与转弯；含 12 m 起降段）；非后端仿真的直飞任务值。',
    outcome: outcome || null,
    action: action || null,
    outcomeLabel,
    actionLabel,
    summaryText: text,
  }
}

// ---------------------------------------------------------------------------
// decision segments ("why" cards)
// ---------------------------------------------------------------------------

function directComparisonText(search) {
  if (!search) return '直飞对比数据缺失'
  const bits = []
  if (search.planLength !== null && search.directLength !== null) {
    const delta = r2(search.planLength - search.directLength)
    bits.push(`规划路径 ${fmt(search.planLength)} m vs 直飞水平 ${fmt(search.directLength)} m（${fmtSigned(delta)} m）`)
  } else if (search.planLength !== null) {
    bits.push(`规划路径 ${fmt(search.planLength)} m`)
  }
  if (search.energy !== null && search.directEnergyEstimate !== null) {
    bits.push(`能耗 ${fmt(search.energy)} Wh vs 直飞粗估 ${fmt(search.directEnergyEstimate)} Wh（${fmtSigned(search.energyDelta)} Wh）`)
  } else if (search.energy !== null) {
    bits.push(`能耗 ${fmt(search.energy)} Wh`)
  }
  bits.push(
    search.directMinClearance !== undefined
      ? `直飞最小净空 ${fmt(search.directMinClearance)} m`
      : '直飞最小净空 —'
  )
  return bits.join('；')
}

function dist3(a, b) {
  if (!a || !b) return 0
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
}

function buildSegments({ segments, scan, staticObs, hovers, failure, threshold, direct, search, duration, points }) {
  const infos = scan.infos
  const out = []
  for (let k = 0; k < segments.length; k++) {
    const segRaw = segments[k]
    const behavior = segRaw.behavior
    const reason = segRaw.reason
    const st = scan.segStats[k] || { count: 0, minC: Infinity, minCIndex: -1, minH: Infinity, minHIndex: -1, minAgl: Infinity }
    const segInfos = infos.filter((p) => p.seg === k)
    const hasC = st.count > 0 && st.minC < Infinity
    const cInfo = hasC ? infos[st.minCIndex] : null
    const cObs = hasC ? staticObs[cInfo.obs] : null
    const minClearance = hasC ? r2(st.minC) : null
    const minAt = cInfo ? { t: r2(cInfo.t), x: r2(cInfo.x), y: r2(cInfo.y), z: r2(cInfo.z) } : null
    const obstacle = cObs ? obstacleSummary(cObs, st.minC) : null
    const hInfo = st.count > 0 && st.minH < Infinity ? infos[st.minHIndex] : null
    const hObs = hInfo ? staticObs[hInfo.hobs] : null
    const minClearance2d = hInfo ? r2(st.minH) : null
    const minClearance2dAt = hInfo ? { t: r2(hInfo.t), x: r2(hInfo.x), y: r2(hInfo.y), z: r2(hInfo.z) } : null
    const paragraphAgl = st.count > 0 && st.minAgl < Infinity ? r2(st.minAgl) : null
    const segDuration = r2(Math.max(0, segRaw.t1 - segRaw.t0))
    const segEnd = duration > 0 ? Math.min(segRaw.t1, duration) : segRaw.t1

    // real hover windows overlapping this segment.  A hold that merely *starts* at
// the segment's end belongs to the next segment, so overlap requires the
// window to reach at least 0.05 s into the segment interior.
    const hoversOverlap = hovers.filter(
      (h) => h.t0 < segRaw.t1 - 0.05 && h.t1 > segRaw.t0 + 0.05
    )
    const hoversInside = hovers.filter(
      (h) => h.t0 >= segRaw.t0 - HOVER_EDGE_MARGIN && h.t1 <= segRaw.t1 + HOVER_EDGE_MARGIN
    )

    // Path length inside the segment (3-D along the timeline).  Points are
    // assigned to segments by their *raw* times so every timeline point is
    // covered exactly once; boundary gaps are bridged by interpolating the UAV
    // position at the raw t0/t1, making the per-segment values partition the
    // overall timeline polyline.  (Stats use the rounded 0.1 s assignment.)
    const segT0 = segRaw.t0
    const segT1 = duration > 0 ? Math.min(segRaw.t1, duration) : segRaw.t1
    const startPos = duration > 0 && points?.length ? positionAt(points, segT0) : null
    const endPos = duration > 0 && points?.length ? positionAt(points, segT1) : null
    const pathInfos = infos.filter((p) => rawSegmentIndex(segments, p.t) === k)
    let segPathLength = null
    if (pathInfos.length) {
      let sum = 0
      if (startPos) sum += dist3(startPos, pathInfos[0])
      for (let i = 1; i < pathInfos.length; i++) sum += dist3(pathInfos[i - 1], pathInfos[i])
      if (endPos) sum += dist3(pathInfos[pathInfos.length - 1], endPos)
      segPathLength = r2(sum)
    } else if (startPos && endPos) {
      // No timeline sample landed inside the raw segment interval (rounded
      // boundary): bridge the boundary positions so the partition stays whole.
      segPathLength = r2(dist3(startPos, endPos))
    }
    let segStraightLength = null
    if (startPos && endPos) segStraightLength = r2(dist3(startPos, endPos))
    else if (segInfos.length >= 2) segStraightLength = r2(dist3(segInfos[0], segInfos[segInfos.length - 1]))

    // "clearance ok" is the *no-risk* decision reason, so only treat other
    // clearance-/risk-bearing reasons as a clearance trigger.
    const clearanceReason = (/clearance/i.test(reason) && !/clearance\s*ok/i.test(reason)) || /risk/i.test(reason)
    const clearanceHit = minClearance !== null && minClearance < threshold - 1e-9
    const warningOnly = clearanceReason && !clearanceHit

    // ---- trigger classification (clearance > real-hover dynamic > RETURN > terrain > none)
    let trigger = null
    if (behavior === 'RETURN') {
      const fcode = failure?.code || ''
      let type = 'none'
      let actual = null
      let text
      if (fcode === 'CLEARANCE') {
        type = 'clearance'
        actual = failure.minClearance
        text = `安全净空不足：最小净空 ${fmt(failure.minClearance)} m < 阈值 ${fmt(threshold)} m（${failure.reason}）`
      } else if (fcode === 'DYNAMIC') {
        type = 'dynamic'
        actual = failure.conflictMinDistance
        text = `飞鸟冲突未消解：最小间距 ${fmt(failure.conflictMinDistance)} m < 阈值 ${fmt(threshold)} m（${failure.reason}）`
      } else {
        text = failure ? failure.reason : reasonLabel(reason)
      }
      trigger = {
        type,
        threshold,
        actual,
        actual2d: null,
        reason,
        reasonLabel: reasonLabel(reason),
        failureCode: fcode || null,
        triggeredBy: 'failure',
        text,
      }
    } else if ((clearanceReason || clearanceHit) && minClearance !== null) {
      const isNfz = cObs?.kind === 'NFZ'
      const type = isNfz ? 'nfz' : 'clearance'
      let text
      let triggeredBy = '3d-clearance'
      if (isNfz) {
        triggeredBy = 'nfz'
        text = `禁飞区边缘：段内到${cObs.label}最小净空 ${fmt(minClearance)} m，${minClearance < threshold ? `低于阈值 ${fmt(threshold)} m` : `阈值 ${fmt(threshold)} m`}`
      } else if (clearanceHit) {
        text = `净空不足：段内最小净空 ${fmt(minClearance)} m < 阈值 ${fmt(threshold)} m（差 ${fmt(r2(threshold - minClearance))} m），最近 ${obstacle?.label ?? '障碍'}`
      } else if (/below safety/i.test(reason)) {
        triggeredBy = '2d-clearance'
        text = `决策层按水平净空判据判为低净空：2D 水平净空最低 ${fmt(minClearance2d)} m < 阈值 ${fmt(threshold)} m；3D 最小净空 ${fmt(minClearance)} m（飞越树冠/建筑上方），实际未碰撞`
      } else if (warningOnly) {
        triggeredBy = 'decision-warning'
        const bothAbove = minClearance >= threshold - 1e-9 && (minClearance2d === null || minClearance2d >= threshold - 1e-9)
        text = `决策层判为${riskKindLabel(reason)}（净空/TTC 判据）：段内 2D 水平净空最低 ${fmt(minClearance2d)} m、3D 最小净空 ${fmt(minClearance)} m${bothAbove ? `，均不低于阈值 ${fmt(threshold)} m` : `（安全阈值 ${fmt(threshold)} m）`}`
      } else {
        triggeredBy = 'decision-reason'
        text = `决策层触发（${reasonLabel(reason)}）：段内 3D 最小净空 ${fmt(minClearance)} m，阈值 ${fmt(threshold)} m`
      }
      trigger = {
        type,
        threshold,
        actual: minClearance,
        actual2d: minClearance2d,
        reason,
        reasonLabel: reasonLabel(reason),
        triggeredBy,
        text,
      }
    } else if (hoversOverlap.length > 0) {
      // Real hold window(s) overlap this segment.  The static decision layer
      // does not label bird waits, so the effective behavior in those windows
      // is HOVER (playback.behaviorAt); trigger 'dynamic' covers both a HOVER
      // segment on the hold and a CRUISE segment spanning the hold.
      const use = hoversInside.length ? hoversInside : hoversOverlap
      const passes = use.map((h) => h.passDistance).filter((v) => v !== null && v !== undefined)
      const actual = passes.length ? r2(Math.min(...passes)) : null
      const focus = use.find((h) => h.passDistance === actual) || use[0]
      const total = r2(use.reduce((s, h) => s + h.duration, 0))
      const text =
        actual !== null
          ? `真实悬停窗内实际悬停避让：${use.length} 次（累计 ${fmt(total)} s）；等待后鸟-机最小间距 ${fmt(actual)} m（t=${fmt(focus?.passTime)} s），${actual >= threshold ? '高于' : '低于'}阈值 ${fmt(threshold)} m`
          : `真实悬停窗内实际悬停避让：${use.length} 次（累计 ${fmt(total)} s）；动态间距数据缺失`
      trigger = {
        type: 'dynamic',
        threshold,
        actual,
        actual2d: null,
        reason: reason || (hoversOverlap[0]?.reason ?? ''),
        reasonLabel: reasonLabel(reason) === '未注明' ? '飞鸟悬停避让（真实悬停窗）' : reasonLabel(reason),
        triggeredBy: 'hover-window',
        text,
        hoverIndexes: use.map((h) => h.index),
      }
    } else if (paragraphAgl !== null && paragraphAgl < -0.5) {
      trigger = {
        type: 'terrain',
        threshold,
        actual: paragraphAgl,
        actual2d: null,
        reason,
        reasonLabel: reasonLabel(reason),
        triggeredBy: 'terrain',
        text: `地形逼近：段内最低离地 ${fmt(paragraphAgl)} m（低于地表 ${fmt(Math.abs(paragraphAgl))} m）`,
      }
    } else {
      let text
      if (minClearance !== null) {
        text = `无触发约束：段内最小净空 ${fmt(minClearance)} m ≥ 阈值 ${fmt(threshold)} m（余量 ${fmtSigned(r2(minClearance - threshold))} m）；${reasonLabel(reason)}`
      } else {
        text = `无触发约束：段内无静态障碍净空数据（${reasonLabel(reason)}）`
      }
      trigger = {
        type: 'none',
        threshold,
        actual: minClearance,
        actual2d: minClearance2d,
        reason,
        reasonLabel: reasonLabel(reason),
        triggeredBy: 'none',
        text,
      }
    }

    // ---- related obstacles: nearest + anything within threshold + 6.5 m
    const relatedMap = new Map()
    for (const e of st.related ? st.related.values() : []) {
      relatedMap.set(`${e.kind}:${e.index}`, {
        ...obstacleSummary(staticObs.find((o) => o.kind === e.kind && o.index === e.index), e.clearance),
        horizontal: r2(e.horizontal),
        t: r2(e.t),
      })
    }
    if (cObs && !relatedMap.has(`${cObs.kind}:${cObs.index}`)) {
      relatedMap.set(`${cObs.kind}:${cObs.index}`, {
        ...obstacleSummary(cObs, st.minC),
        horizontal: minClearance2d,
        t: minAt?.t ?? null,
      })
    }
    const relatedObstacles = [...relatedMap.values()].sort((a, b) => a.clearance - b.clearance).slice(0, 5)

    // ---- labels / title / badge / tone
    const realHoverHere = hoversOverlap.length > 0
    const isHoverRecommendation = behavior === 'HOVER' && !realHoverHere
    let title
    let badge
    if (behavior === 'CRUISE') {
      title = realHoverHere ? '巡航与悬停等待' : '巡航段'
      badge = '巡航'
    } else if (behavior === 'DETOUR') {
      title = obstacle?.kind === 'NFZ' && trigger.type === 'nfz' ? '禁飞区边缘绕行' : '绕行避障'
      badge = '绕行'
    } else if (behavior === 'CLIMB') {
      title = '爬升越障'
      badge = '爬升'
    } else if (behavior === 'HOVER') {
      title = realHoverHere ? '悬停等待飞鸟' : '低净空建议悬停（实际绕行）'
      badge = realHoverHere ? '悬停' : '建议悬停'
    } else if (behavior === 'RETURN') {
      title = '返航 / 中止'
      badge = '返航/中止'
    } else {
      title = behaviorLabel(behavior)
      badge = behaviorLabel(behavior)
    }
    let tone = 'ok'
    if (failure && behavior === 'RETURN') tone = 'danger'
    else if (trigger.type === 'dynamic') tone = 'dynamic'
    else if ((trigger.type === 'clearance' || trigger.type === 'nfz') && trigger.actual !== null && trigger.actual < threshold - 1e-9) tone = 'danger'
    else if (trigger.type === 'clearance' || trigger.type === 'nfz' || trigger.type === 'terrain') tone = 'warn'

    // ---- headline
    let headline
    if (behavior === 'RETURN') {
      headline = `返航/中止：${failure ? failure.title : reasonLabel(reason)}`
    } else if (trigger.type === 'dynamic') {
      headline = `动态避让：${hoversOverlap.length} 次真实悬停避让，等待后最小间距 ${fmt(trigger.actual)} m（阈值 ${fmt(threshold)} m）`
    } else if (trigger.type === 'clearance' && clearanceHit) {
      headline = `净空不足：段内最小净空 ${fmt(minClearance)} m 低于阈值 ${fmt(threshold)} m（${obstacle?.label ?? '障碍'}）`
    } else if (isHoverRecommendation) {
      headline = `低净空建议悬停：2D 水平净空 ${fmt(minClearance2d)} m，实际 3D 净空 ${fmt(minClearance)} m（飞越树冠），回放按绕行处理`
    } else if (trigger.type === 'clearance' && warningOnly) {
      headline = `${behaviorLabel(behavior)}：${riskKindLabel(reason)}——3D 最小净空 ${fmt(minClearance)} m，2D 水平净空 ${fmt(minClearance2d)} m（阈值 ${fmt(threshold)} m）`
    } else if (trigger.type === 'nfz') {
      headline = `禁飞区边缘：段内到${obstacle?.label ?? '禁飞区'}净空 ${fmt(minClearance)} m（阈值 ${fmt(threshold)} m）`
    } else if (trigger.type === 'terrain') {
      headline = `地形逼近：段内最低离地 ${fmt(paragraphAgl)} m`
    } else if (realHoverHere) {
      headline = `巡航与悬停：段内含 ${hoversOverlap.length} 次真实飞鸟悬停（累计 ${fmt(r2(hoversOverlap.reduce((s, h) => s + h.duration, 0)))} s），静态最小净空 ${fmt(minClearance)} m`
    } else if (minClearance !== null) {
      headline = `巡航：段内最小净空 ${fmt(minClearance)} m，高于阈值 ${fmt(threshold)} m（余量 ${fmtSigned(r2(minClearance - threshold))} m）`
    } else {
      headline = `${behaviorLabel(behavior)}：${reasonLabel(reason)}`
    }

    // ---- why rows
    const triggerRow =
      trigger.type === 'dynamic'
        ? trigger.text
        : trigger.type === 'none'
          ? trigger.text
          : trigger.type === 'clearance'
            ? trigger.text
            : trigger.text
    const nearestRows = []
    if (obstacle) {
      nearestRows.push(
        `${obstacle.label}（${radiusWord(obstacle.kind)} ${fmt(obstacle.radius, 1)} m、高 ${fmt(obstacle.height, 1)} m），段内最小净空 ${fmt(minClearance)} m${minAt ? `（t=${fmt(minAt.t)} s）` : ''}`
      )
    } else if (st.count === 0) {
      nearestRows.push('段内无 timeline 采样点（无净空数据）')
    } else {
      nearestRows.push('段内无静态障碍（树/建筑/禁飞区）')
    }
    if (minClearance2d !== null && (isHoverRecommendation || warningOnly || trigger.type === 'none')) {
      nearestRows.push(`2D 水平净空最低 ${fmt(minClearance2d)} m${hObs ? `（${hObs.label}）` : ''}`)
    }
    const directValue = (() => {
      if (!direct) return '直飞对比数据缺失'
      const bits = []
      if (search && search.planLength !== null && search.directLength !== null) {
        bits.push(
          `路径 ${fmt(search.planLength)} m vs 直飞水平 ${fmt(search.directLength)} m（${fmtSigned(r2(search.planLength - search.directLength))} m）`
        )
      }
      if (search && search.energy !== null && search.directEnergyEstimate !== null) {
        bits.push(
          `能耗 ${fmt(search.energy)} Wh vs 直飞粗估 ${fmt(search.directEnergyEstimate)} Wh（${fmtSigned(search.energyDelta)} Wh）`
        )
      } else if (search && search.energy !== null) {
        bits.push(`能耗 ${fmt(search.energy)} Wh`)
      }
      if (direct.available && direct.minClearance !== null) {
        bits.push(
          `直飞最小净空 ${fmt(direct.minClearance)} m${direct.obstacle ? `（${direct.obstacle.label}）` : ''}${direct.blocked ? '，直飞不可行' : ''}`
        )
      } else if (direct.available) {
        bits.push(`直飞最小净空 —（${direct.blockedBy || '无树/建筑障碍'}）`)
      } else {
        bits.push('直飞参考线不可用')
      }
      return bits.join('；')
    })()
    let altValue
    let note
    if (behavior === 'RETURN') {
      altValue = `失效保护：${failure?.actionLabel || failure?.action || '返航保护'}（${failure?.action || 'RTH'}）；RTH/HOLD 为决策级展示，不模拟空中返航航迹。`
      note = `失败原因取自 result.failure_code / failure_reason；${failure?.dynamicUnresolved ? '飞鸟冲突未消解与主失败原因同时存在（按后端优先级取主因）。' : '按后端优先级给出主因。'}`
    } else if (trigger.type === 'dynamic') {
      altValue = `按 hover_log 在飞鸟到达前悬停等待通过；${trigger.actual !== null ? (trigger.actual >= threshold ? '等待后间距高于阈值，冲突消解。' : '等待后间距仍低于阈值，冲突未消解。') : '等待后间距数据缺失。'}`
      note = '真实悬停窗口由 timeline 静止平台识别并与 hover_log 按 t_hover 升序配对；间距取自 dynamic.birds（含 0.5 m 不确定度 + 鸟半径）。'
    } else if (trigger.type === 'clearance' || trigger.type === 'nfz') {
      altValue = clearanceHit
        ? `备选：抬升或侧向绕行至净空 ≥ ${fmt(threshold)} m，或悬停等待；本段按决策层 ${behaviorLabel(behavior)} 通过（${reasonLabel(reason)}）。`
        : `备选：不机动则维持当前风险等级（${riskKindLabel(reason)}）；决策层按“${reasonLabel(reason)}”选择${behavior === 'HOVER' ? '建议悬停（实际继续绕行）' : behaviorLabel(behavior)}。`
      note =
        '3D 净空按树冠/建筑/禁飞区圆柱表面计算（与后端 metrics 同口径）；决策层 assess_path 的净空是 2D 水平距离（忽略高度），所以会出现“水平进入树冠投影、3D 仍在树冠上方”的低净空提示段；回放把这类 HOVER 段按绕行处理。'
    } else if (trigger.type === 'terrain') {
      altValue = '备选：爬升或侧向绕开地形；本段由 A* 轨迹直接通过。'
      note = '地形净空 y - terrain（最近格点采样，与 ConsoleView 一致）；决策层本身不按地形分段。'
    } else {
      altValue = '无需机动：净空充足，保持巡航（决策层 reason = clearance ok）。'
      note = `净空为 3D 圆柱表面距离；阈值 ${fmt(threshold)} m；路径差为规划 3D 轨迹长 vs 起终点水平直飞距离；能耗差按后端功率模型粗估直飞。`
    }
    if (realHoverHere && trigger.type !== 'dynamic') {
      note += ` 本段内含 ${hoversOverlap.length} 次真实飞鸟悬停（${hoversOverlap.map((h) => `${fmt(h.t0)}–${fmt(h.t1)} s`).join('、')}），实际行为在悬停窗内为 HOVER（见悬停事件）。`
    }
    const rows = [
      { label: '触发约束（实际 vs 阈值）', value: triggerRow },
      { label: '最近障碍（类型/编号/净空/冠幅）', value: nearestRows.join('；') },
      { label: '相对直飞（路径差 / 能耗差 / 直飞净空）', value: directValue },
      { label: '替代方案 / 说明', value: altValue },
    ]
    if (segPathLength !== null) {
      rows.splice(3, 0, {
        label: '本段航程（timeline 折线）',
        value: `${fmt(segPathLength)} m（段首尾直线 ${fmt(segStraightLength)} m，多走 ${fmtSigned(r2(segPathLength - segStraightLength))} m）`,
      })
    }

    out.push({
      index: k,
      t0: r2(segRaw.t0),
      t1: r2(segRaw.t1),
      tEnd: r2(segEnd),
      duration: segDuration,
      behavior,
      behaviorLabel: behaviorLabel(behavior),
      reason,
      reasonLabel: reasonLabel(reason),
      minClearance,
      minClearance2d,
      minClearance2dAt,
      minAt,
      obstacle,
      minAgl: paragraphAgl,
      pathLength: segPathLength,
      straightLength: segStraightLength,
      trigger,
      hoverOverlap: hoversOverlap.map((h) => ({
        index: h.index,
        birdId: h.birdId,
        t0: r2(h.t0),
        t1: r2(h.t1),
        duration: r2(h.duration),
        passDistance: h.passDistance,
        passTime: h.passTime,
      })),
      hoversInside: hoversInside.map((h) => h.index),
      recommendedOnly: isHoverRecommendation,
      effectiveBehavior: isHoverRecommendation ? 'DETOUR' : realHoverHere && behavior === 'CRUISE' ? 'HOVER' : behavior,
      title,
      badge,
      tone,
      why: {
        headline,
        rows,
        note,
      },
      relatedObstacles,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// key avoidance episodes (merged consecutive non-cruise / clearance-triggered
// segments) used by the event timeline and the tour's route step
// ---------------------------------------------------------------------------

function rangeStats(infos, staticObs, t0, t1) {
  let count = 0
  let minC = Infinity
  let minI = -1
  let minH = Infinity
  let minHI = -1
  for (let i = 0; i < infos.length; i++) {
    const p = infos[i]
    if (p.t < t0 - 1e-9 || p.t > t1 + 1e-9) continue
    count++
    if (p.c < minC) {
      minC = p.c
      minI = i
    }
    if (p.h < minH) {
      minH = p.h
      minHI = i
    }
  }
  if (!count || minI < 0) return { count, minClearance: null, minAt: null, obstacle: null, minClearance2d: null, minAt2d: null }
  const p = infos[minI]
  const o = staticObs[p.obs]
  const hp = minHI >= 0 ? infos[minHI] : null
  const ho = hp ? staticObs[hp.hobs] : null
  return {
    count,
    minClearance: r2(minC),
    minAt: { t: r2(p.t), x: r2(p.x), y: r2(p.y), z: r2(p.z) },
    obstacle: o ? obstacleSummary(o, minC) : null,
    minClearance2d: hp ? r2(minH) : null,
    minAt2d: hp ? { t: r2(hp.t), x: r2(hp.x), y: r2(hp.y), z: r2(hp.z), obstacle: ho ? obstacleSummary(ho, minH) : null } : null,
  }
}

function buildEpisodes({ segments, scan, staticObs, hovers, threshold, treesCount, takeoffEnd, duration }) {
  const worthy = (s) =>
    s.behavior !== 'RETURN' &&
    s.trigger.type !== 'dynamic' &&
    (s.behavior === 'DETOUR' ||
      s.behavior === 'CLIMB' ||
      s.behavior === 'HOVER' ||
      s.trigger.type === 'clearance' ||
      s.trigger.type === 'nfz' ||
      s.trigger.type === 'terrain')
  const groups = []
  let cur = null
  for (const s of segments) {
    if (!worthy(s)) {
      cur = null
      continue
    }
    if (cur && s.t0 - cur.t1 <= 0.35) {
      cur.t1 = Math.max(cur.t1, s.t1)
      cur.segments.push(s)
    } else {
      cur = { t0: s.t0, t1: s.t1, segments: [s] }
      groups.push(cur)
    }
  }
  const episodes = []
  for (const g of groups) {
    const triggerTypes = new Set(g.segments.map((s) => s.trigger.type))
    const behaviors = g.segments.map((s) => s.behavior)
    const hasClimb = behaviors.includes('CLIMB')
    const hasDetour = behaviors.includes('DETOUR')
    const hasNfz = triggerTypes.has('nfz') && triggerTypes.size === 1
    let tStart = g.t0
    if (tStart <= 0.05 && takeoffEnd > 0.5 && g.t1 > takeoffEnd + 0.5) tStart = takeoffEnd
    const tEnd = duration > 0 ? Math.min(g.t1, duration) : g.t1
    const stats = rangeStats(scan.infos, staticObs, tStart, tEnd)
    const durationS = r2(tEnd - tStart)
    let minC = stats.minClearance
    // merge segment min if range scan missed due to rounding at boundaries
    for (const s of g.segments) {
      if (s.minClearance !== null && (minC === null || s.minClearance < minC)) {
        if (s.minAt && s.minAt.t >= tStart - 0.06 && s.minAt.t <= tEnd + 0.06) {
          minC = s.minClearance
          stats.minClearance = s.minClearance
          stats.minAt = s.minAt
          stats.obstacle = s.obstacle
        }
      }
    }
    const keep =
      durationS >= 1.0 || hasClimb || hasNfz || (minC !== null && minC < threshold - 1e-9)
    if (!keep) continue
    const behaviorCounts = {}
    for (const b of behaviors) behaviorCounts[b] = (behaviorCounts[b] || 0) + 1
    const behaviorSummary = Object.entries(behaviorCounts)
      .map(([b, n]) => (b === 'HOVER' ? `低净空提示×${n}` : `${behaviorLabel(b)}×${n}`))
      .join(' / ')
    let kind = 'detour'
    if (hasClimb) kind = 'climb'
    else if (hasNfz) kind = 'nfz'
    let title
    if (kind === 'climb') title = '爬升越障'
    else if (kind === 'nfz') title = '禁飞区边缘绕行'
    else title = treesCount >= 100 ? '进入密林 · 绕行避障' : '绕行避障'
    const shortBits = []
    shortBits.push(`${fmt(tStart)}–${fmt(tEnd)} s：${g.segments.length} 段决策（${behaviorSummary}）`)
    if (minC !== null) shortBits.push(`段内最小净空 ${fmt(minC)} m${stats.obstacle ? `（${stats.obstacle.label}）` : ''}`)
    const short = shortBits.join('，')
    const hoverIndexes = hovers
      .filter((h) => h.t0 < tEnd + HOVER_EDGE_MARGIN && h.t1 > tStart - HOVER_EDGE_MARGIN)
      .map((h) => h.index)
    episodes.push({
      index: episodes.length,
      t0: r2(tStart),
      t1: r2(tEnd),
      duration: durationS,
      segmentIndexes: g.segments.map((s) => s.index),
      segmentIndex: g.segments[0].index,
      segmentCount: g.segments.length,
      behavior: hasClimb ? 'CLIMB' : 'DETOUR',
      behaviors: behaviorCounts,
      behaviorSummary,
      kind,
      title,
      short,
      minClearance: minC,
      minClearance2d: stats.minClearance2d,
      minAt: stats.minAt,
      obstacle: stats.obstacle,
      hoverIndexes,
      importance: durationS >= 2 || (minC !== null && minC < threshold - 1e-9) || hasNfz ? 'high' : 'mid',
      anchor: stats.minAt,
    })
  }
  return episodes
}

// ---------------------------------------------------------------------------
// hovers with "why wait" text
// ---------------------------------------------------------------------------

function nearestStaticAt(x, y, z, staticObs) {
  if (!staticObs.length) return { clearance: null, obstacle: null }
  let bestC = Infinity
  let bestO = null
  for (const o of staticObs) {
    const c = clearanceRaw(x, y, z, o)
    if (c < bestC) {
      bestC = c
      bestO = o
    }
  }
  return { clearance: r2(bestC), obstacle: obstacleSummary(bestO, bestC) }
}

function buildHovers({ hovers, points, staticObs, birds, threshold, dynamic, duration }) {
  const statsById = birds.statsById
  const conflictById = new Map(birds.conflicts.map((c) => [c.birdId, c]))
  return hovers.map((h, index) => {
    const pos = positionAt(points, h.t0)
    const position = pos ? { x: r2(pos.x), y: r2(pos.y), z: r2(pos.z) } : null
    const hold = pos ? nearestStaticAt(pos.x, pos.y, pos.z, staticObs) : { clearance: null, obstacle: null }
    const stat = statsById.get(h.birdId)
    const conflict = conflictById.get(h.birdId)
    let passDistance = null
    let passTime = null
    let passSource = null
    if (stat && stat.min_distance !== null) {
      passDistance = r2(stat.min_distance)
      passTime = stat.t === null ? null : r2(stat.t)
      passSource = 'dynamic.birds'
    } else if (conflict && conflict.minDistance !== null) {
      passDistance = conflict.minDistance
      passTime = conflict.t
      passSource = 'computed'
    }
    const actualPass = passDistance === null ? null : passDistance >= threshold - 1e-9
    const passMargin = passDistance === null ? null : r2(passDistance - threshold)
    const reasonLabelText = h.reason ? reasonLabel(h.reason) : '飞鸟航路交汇'
    const reasonPhrase = h.reason ? `（${reasonLabelText}）` : ''
    const sourceNote = h.source === 'timeline' ? '' : '（未识别到静止平台，按 hover_log 插入时刻回退）'
    let why
    if (passDistance !== null) {
      const above = passDistance >= threshold - 1e-9
      why = `飞鸟 #${h.birdId}${reasonPhrase}：在 ${fmt(h.t0)} s 起悬停 ${fmt(h.duration)} s${sourceNote}；等待后鸟-机最小间距 ${fmt(passDistance)} m（t=${fmt(passTime)} s），${above ? `高于阈值 ${fmt(threshold)} m（余量 ${fmtSigned(passMargin)} m）` : `仍低于阈值 ${fmt(threshold)} m（差 ${fmt(Math.abs(passMargin))} m）`}。`
    } else {
      why = `飞鸟 #${h.birdId}${reasonPhrase}：在 ${fmt(h.t0)} s 起悬停 ${fmt(h.duration)} s${sourceNote}；等待后鸟-机最小间距数据缺失。`
    }
    if (hold.clearance !== null) {
      why += ` 悬停点静态 3D 净空 ${fmt(hold.clearance)} m${hold.obstacle ? `（${hold.obstacle.label}）` : ''}。`
    }
    if (dynamic && dynamic.unresolved && actualPass === false) {
      why += ' 该飞鸟冲突最终未消解。'
    }
    return {
      index,
      birdId: h.birdId,
      t0: r2(h.t0),
      t1: r2(h.t1),
      duration: r2(h.duration),
      tRaw: r2(h.tRaw),
      logDuration: r2(h.logDuration),
      delay: r2(h.t0 - h.tRaw),
      source: h.source,
      reason: h.reason,
      reasonLabel: reasonLabelText,
      position,
      hoverClearance: hold.clearance,
      hoverObstacle: hold.obstacle,
      passDistance,
      passTime,
      passSource,
      passMargin,
      actualPass,
      unresolved: Boolean(dynamic?.unresolved),
      title: `悬停等待飞鸟 #${h.birdId}`,
      why,
    }
  })
}

// ---------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------

function detectPhases(points) {
  if (!points.length) return { takeoffEnd: 0, landingStart: 0 }
  const first = points[0]
  const last = points[points.length - 1]
  let k = 0
  while (k < points.length - 1 && Math.hypot(points[k + 1].x - first.x, points[k + 1].z - first.z) < 0.5) k++
  const takeoffEnd = points[k].t
  let j = points.length - 1
  while (j > 0 && Math.hypot(points[j - 1].x - last.x, points[j - 1].z - last.z) < 0.5) j--
  const landingStart = points[j].t
  return { takeoffEnd, landingStart }
}

function buildEvents({
  result,
  points,
  duration,
  phases,
  clearance,
  direct,
  segments,
  episodes,
  hovers,
  birds,
  failure,
  search,
  staticObs,
  terrain,
}) {
  if (!points.length) {
    const evs = []
    if (direct?.available && direct.blocked) {
      evs.push({
        id: 'direct',
        t: 0,
        kind: 'direct',
        importance: 'high',
        title: '直飞参考线不可行',
        short: direct.brief,
        anchor: direct.hit
          ? anchorPoint(direct.hit.x, direct.hit.y, direct.hit.z, 0)
          : direct.minAt
            ? anchorPoint(direct.minAt.x, direct.minAt.y, direct.minAt.z, 0)
            : null,
        anchorKind: direct.hit?.kind ?? null,
        essential: false,
        priority: 20,
      })
    }
    if (failure) {
      evs.push({
        id: 'return',
        t: 0,
        kind: 'return',
        importance: 'high',
        title: `${failure.outcomeLabel}${failure.action ? `（${failure.action}）` : ''}`,
        short: failureBrief(failure, search, birds),
        anchor: null,
        essential: true,
        priority: 5,
      })
    }
    evs.sort((a, b) => a.t - b.t || (EVENT_RANK[a.kind] ?? 9) - (EVENT_RANK[b.kind] ?? 9))
    return evs.map(({ essential, priority, ...rest }) => rest)
  }

  const uavAt = (t) => {
    const p = positionAt(points, t)
    return p ? { x: r2(p.x), y: r2(p.y), z: r2(p.z) } : null
  }
  const anchorAtTime = (t) => {
    const p = uavAt(t)
    return p ? anchorPoint(p.x, p.y, p.z, t) : null
  }
  const candidates = []
  const push = (e) => candidates.push(e)

  // take-off
  {
    const tEnd = r2(Math.min(phases.takeoffEnd, duration))
    const p = positionAt(points, tEnd)
    const yEnd = p ? r2(p.y) : null
    const y0 = r2(points[0].y)
    const hasClimb = phases.takeoffEnd > 0.05
    push({
      id: 'takeoff',
      t: r2(points[0].t),
      tEnd: hasClimb ? tEnd : undefined,
      kind: 'takeoff',
      importance: 'mid',
      title: hasClimb ? '起飞爬升' : '起飞',
      short: hasClimb
        ? `${fmt(points[0].t)}–${fmt(tEnd)} s 垂直起飞至 ${fmt(yEnd)} m`
        : `从起点出发（${fmt(y0)} m）`,
      anchor: anchorAtTime(hasClimb ? tEnd : points[0].t),
      essential: true,
      priority: 5,
    })
  }

  // landing (only when the mission actually completes; failure uses 'return')
  if (!failure) {
    const t0 = r2(Math.min(phases.landingStart, duration))
    const yEnd = r2(points[points.length - 1].y)
    push({
      id: 'landing',
      t: t0,
      tEnd: r2(duration),
      kind: 'landing',
      importance: 'mid',
      title: '降落',
      short:
        t0 < duration - 0.2
          ? `${fmt(t0)}–${fmt(duration)} s 下降至终点（${fmt(yEnd)} m）`
          : `到达终点（${fmt(yEnd)} m）`,
      anchor: anchorAtTime(t0),
      essential: true,
      priority: 8,
    })
  }

  // minimum clearance point
  if (clearance.min !== null && clearance.minAt) {
    const margin = clearance.margin
    push({
      id: 'minclear',
      t: r2(clearance.minAt.t),
      kind: 'minclear',
      importance: margin !== null && margin < 5 ? 'high' : 'mid',
      title: `最小净空 ${fmt(clearance.min)} m`,
      short: `t=${fmt(clearance.minAt.t)} s，${clearance.obstacle?.label ?? '障碍'}（${clearance.obstacle ? `${radiusWord(clearance.obstacle.kind)} ${fmt(clearance.obstacle.radius, 1)} m` : '—'}）；阈值 ${fmt(clearance.threshold)} m，${margin !== null && margin >= 0 ? `余量 ${fmtSigned(margin)} m` : `缺口 ${fmt(Math.abs(margin ?? 0))} m`}`,
      anchor: anchorPoint(clearance.minAt.x, clearance.minAt.y, clearance.minAt.z, clearance.minAt.t),
      essential: true,
      priority: 5,
    })
  }

  // real hover windows
  for (const h of hovers) {
    let short
    if (h.passDistance !== null) {
      short = `${fmt(h.t0)}–${fmt(h.t1)} s 悬停 ${fmt(h.duration)} s；等待后最小间距 ${fmt(h.passDistance)} m（t=${fmt(h.passTime)} s）${h.passDistance < clearance.threshold - 1e-9 ? '，仍低于阈值' : ''}`
    } else {
      short = `${fmt(h.t0)}–${fmt(h.t1)} s 悬停 ${fmt(h.duration)} s；等待后间距数据缺失`
    }
    push({
      id: `hover-${h.index}`,
      t: r2(h.t0),
      tEnd: r2(h.t1),
      kind: 'hover',
      importance: 'high',
      title: `悬停等待飞鸟 #${h.birdId}`,
      short,
      birdId: h.birdId,
      segmentIndex: segments.find((s) => h.t0 >= s.t0 - 0.06 && h.t0 <= s.t1 + 0.06)?.index ?? null,
      hoverIndex: h.index,
      anchor: h.position ? anchorPoint(h.position.x, h.position.y, h.position.z, h.t0) : null,
      essential: true,
      priority: 4,
    })
  }

  // closest bird approach (backend stats preferred, nominal recomputation fallback)
  const bestBird =
    birds.closest ||
    (birds.conflicts || [])
      .filter((c) => c.minDistance !== null)
      .sort((a, b) => a.minDistance - b.minDistance || a.birdId - b.birdId)[0] ||
    null
  if (bestBird) {
    const margin = r2(bestBird.minDistance - clearance.threshold)
    const above = !(bestBird.minDistance < clearance.threshold - 1e-9)
    push({
      id: 'bird-closest',
      t: r2(bestBird.t ?? 0),
      kind: 'bird',
      importance: above ? 'mid' : 'high',
      title: `飞鸟 #${bestBird.birdId} 最近接近 ${fmt(bestBird.minDistance)} m`,
      short: `t=${fmt(bestBird.t)} s；含 ${fmt(birds.uncertainty, 1)} m 不确定度 + 鸟半径；${above ? '高于' : '低于'}阈值 ${fmt(clearance.threshold)} m（${above ? `余量 ${fmtSigned(margin)}` : `差 ${fmt(Math.abs(margin))}`} m）`,
      birdId: bestBird.birdId,
      anchor: bestBird.uav
        ? anchorPoint(bestBird.uav.x, bestBird.uav.y, bestBird.uav.z, bestBird.t)
        : bestBird.t !== null
          ? anchorAtTime(bestBird.t)
          : null,
      essential: true,
      priority: 6,
    })
  }

  // key avoidance episodes
  episodes.forEach((ep, i) => {
    push({
      id: `episode-${i}`,
      t: r2(ep.t0),
      tEnd: r2(ep.t1),
      kind: ep.kind === 'climb' ? 'climb' : ep.kind === 'nfz' ? 'nfz' : 'detour',
      importance: ep.importance,
      title: ep.title,
      short: ep.short,
      segmentIndex: ep.segmentIndex,
      segmentIndexes: ep.segmentIndexes,
      anchor: ep.anchor,
      essential: i === 0,
      priority: 30 + i,
    })
  })

  // long cruise segment (context anchor; only when it is not the whole mission)
  const cruiseSegs = segments.filter((s) => s.behavior === 'CRUISE')
  const longestCruise = cruiseSegs.slice().sort((a, b) => b.duration - a.duration)[0]
  // Skip a "cruise" segment that is essentially the take-off itself (starts at
  // 0); it would duplicate the take-off event.
  if (longestCruise && longestCruise.duration >= 10 && longestCruise.t0 > phases.takeoffEnd + 0.5) {
    const inside = hovers.filter((h) => h.t0 >= longestCruise.t0 - 0.1 && h.t1 <= longestCruise.t1 + 0.1)
    const total = longestCruise.duration > 0 ? r2((longestCruise.duration / duration) * 100) : null
    const bits = [`${fmt(longestCruise.t0)}–${fmt(longestCruise.t1)} s 巡航 ${fmt(longestCruise.duration)} s${total !== null ? `（占全程 ${fmt(total, 1)}%）` : ''}`]
    if (inside.length) bits.push(`含 ${inside.length} 次真实飞鸟悬停`)
    if (longestCruise.minClearance !== null) bits.push(`静态最小净空 ${fmt(longestCruise.minClearance)} m`)
    push({
      id: 'cruise',
      t: r2(longestCruise.t0),
      tEnd: r2(Math.min(longestCruise.t1, duration)),
      kind: 'cruise',
      importance: 'mid',
      title: inside.length ? '巡航与悬停等待' : '长距离巡航',
      short: bits.join('，'),
      segmentIndex: longestCruise.index,
      anchor: anchorAtTime(longestCruise.t0),
      essential: false,
      priority: 50,
    })
  }

  // direct-flight reference (spatial, mission-start anchor)
  if (direct?.available && direct.blocked) {
    push({
      id: 'direct',
      t: r2(points[0].t),
      kind: 'direct',
      importance: 'high',
      title: '直飞参考线不可行',
      short: direct.brief,
      anchor: direct.hit
        ? anchorPoint(direct.hit.x, direct.hit.y, direct.hit.z, points[0].t)
        : direct.minAt
          ? anchorPoint(direct.minAt.x, direct.minAt.y, direct.minAt.z, points[0].t)
          : null,
      anchorKind: direct.hit?.kind ?? direct.blockedBy ?? null,
      essential: false,
      priority: 20,
    })
  }

  // failure / return
  if (failure) {
    push({
      id: 'return',
      t: duration > 0 ? r2(duration) : 0,
      tEnd: duration > 0 ? r2(duration) : undefined,
      kind: 'return',
      importance: 'high',
      title: `${failure.outcomeLabel}${failure.action ? `（${failure.action}）` : ''}`,
      short: failureBrief(failure, search, birds),
      anchor: duration > 0 ? anchorAtTime(duration) : null,
      essential: true,
      priority: 5,
    })
  }

  // ---- sort, dedupe neighbouring same-kind events, cap to MAX_EVENTS ----
  candidates.sort((a, b) => a.t - b.t || (EVENT_RANK[a.kind] ?? 9) - (EVENT_RANK[b.kind] ?? 9) || a.priority - b.priority)
  const lastByKind = new Map()
  const deduped = []
  for (const c of candidates) {
    const last = lastByKind.get(c.kind)
    if (last && Math.abs(c.t - last.t) < 1.0) continue
    lastByKind.set(c.kind, c)
    deduped.push(c)
  }
  let selected = deduped
  if (deduped.length > MAX_EVENTS) {
    // Real holds are essential; when even essentials overflow the cap (only
    // possible with synthetic >14-hold timelines), keep the highest-priority
    // essentials first (holds > take-off > min-clearance > bird > landing >
    // episode), then fill the remaining slots with non-essentials.
    const ordered = deduped.slice().sort((a, b) => a.priority - b.priority || a.t - b.t)
    const chosen = new Set()
    for (const c of ordered) {
      if (chosen.size >= MAX_EVENTS) break
      if (c.essential) chosen.add(c)
    }
    for (const c of ordered) {
      if (chosen.size >= MAX_EVENTS) break
      if (!c.essential) chosen.add(c)
    }
    selected = deduped.filter((c) => chosen.has(c))
  }
  selected.sort((a, b) => a.t - b.t || (EVENT_RANK[a.kind] ?? 9) - (EVENT_RANK[b.kind] ?? 9) || a.priority - b.priority)
  return selected.map(({ essential, priority, segmentIndexes, ...rest }) => {
    if (segmentIndexes) rest.segmentIndexes = segmentIndexes
    return rest
  })
}

// ---------------------------------------------------------------------------
// findings
// ---------------------------------------------------------------------------

function buildFindings({
  result,
  duration,
  clearance,
  direct,
  hovers,
  birds,
  failure,
  threshold,
  search,
  segments,
  terrain,
}) {
  const out = []
  const add = (f) => out.push(f)
  const metrics = result?.metrics || {}
  const maxY = (() => {
    let m = null
    for (const p of result?.timeline || []) {
      const y = num(Array.isArray(p) ? p[1] : p?.y)
      if (y !== null && (m === null || y > m)) m = y
    }
    return m
  })()

  if (failure) {
    let detail = failure.reason
    if (failure.dynamicUnresolved && failure.code !== 'DYNAMIC') {
      const dynMin = failure.conflictMinDistance
      detail += `；另有飞鸟冲突未消解（最小间距 ${fmt(dynMin)} m${dynMin !== null && dynMin < threshold ? ` < 阈值 ${fmt(threshold)} m` : ''}）`
    }
    if (search?.expanded !== null && search?.expanded !== undefined && /无可行航路|感知受限/.test(failure.title)) {
      detail += `；搜索扩展 ${fmtInt(search.expanded)} 个节点后未找到可行路径`
    }
    const lastPos = (() => {
      const tl = result?.timeline
      if (!Array.isArray(tl) || !tl.length) return null
      const p = tl[tl.length - 1]
      if (Array.isArray(p)) return { x: r2(p[0]), y: r2(p[1]), z: r2(p[2]) }
      if (p && typeof p === 'object') return { x: r2(p.x), y: r2(p.y), z: r2(p.z) }
      return null
    })()
    add({
      id: 'failure',
      kind: 'failure',
      title: `${failure.outcomeLabel}${failure.action ? `（${failure.action}）` : ''}：${failure.title}`,
      detail,
      strength: 'high',
      t: duration > 0 ? r2(duration) : 0,
      anchor: lastPos ? anchorPoint(lastPos.x, lastPos.y, lastPos.z, duration > 0 ? duration : 0) : null,
      priority: 10,
    })
  }

  if (direct?.available && direct.blocked) {
    add({
      id: 'direct',
      kind: 'direct',
      title: direct.blockedBy === 'NFZ' ? '直飞参考线穿越禁飞区' : direct.blockedBy === 'TERRAIN' ? '直飞参考线穿越地形' : '直飞参考线被障碍阻挡',
      detail: direct.explanation,
      strength: 'high',
      t: 0,
      anchor: direct.hit
        ? anchorPoint(direct.hit.x, direct.hit.y, direct.hit.z, 0)
        : direct.minAt
          ? anchorPoint(direct.minAt.x, direct.minAt.y, direct.minAt.z, 0)
          : null,
      priority: 20,
    })
    if (direct.terrain?.crossed) {
      add({
        id: 'direct-terrain',
        kind: 'terrain',
        title: `直飞穿越地形（最低低于地表 ${fmt(direct.terrain.minClearance !== null ? -direct.terrain.minClearance : direct.terrainDeficit)} m）`,
        detail: `直飞参考高度 ${fmt(direct.from.y)}→${fmt(direct.to.y)} m（AGL ${fmt(direct.agl, 1)} m），在距起点 ${fmt(direct.terrain.minAt?.along)} m 处仅离地 ${fmt(direct.terrain.minClearance)} m，低于地表 ${fmt(direct.terrainDeficit)} m；规划轨迹最高 ${fmt(maxY)} m，通过爬升/绕行避开山体（直飞参考线 3D 长度 ${fmt(direct.length)} m）。`,
        strength: 'high',
        t: 0,
        anchor: direct.terrain.minAt
          ? anchorPoint(direct.terrain.minAt.x, direct.terrain.minAt.y, direct.terrain.minAt.z, 0)
          : null,
        priority: 30,
      })
    }
    if (direct.nfz?.crossed) {
      add({
        id: 'direct-nfz',
        kind: 'nfz',
        title: `直飞穿越${direct.nfz.hit.label}（最大侵入 ${fmt(direct.nfz.penetration)} m）`,
        detail: `直飞参考线在距起点 ${fmt(direct.nfz.hit.along)} m 处进入${direct.nfz.hit.label}（半径 ${fmt(findNfzRadius(result, direct.nfz.hit.index), 1)} m），最大水平侵入 ${fmt(direct.nfz.penetration)} m；规划轨迹绕开禁飞区（最小水平余量 ${fmt(direct.nfz.margin)} m）。`,
        strength: 'high',
        t: 0,
        anchor: anchorPoint(direct.nfz.hit.x, direct.nfz.hit.y, direct.nfz.hit.z, 0),
        priority: 35,
      })
    }
  }

  if (clearance.min !== null && clearance.minAt) {
    const margin = clearance.margin
    const delta =
      clearance.metricsMin !== null
        ? `；后端 metrics.min_clearance = ${fmt(clearance.metricsMin)} m（重算差 ${fmtSigned(clearance.metricsDelta)} m，API 障碍坐标保留 1 位小数所致）`
        : ''
    add({
      id: 'clearance',
      kind: 'clearance',
      title: `最小净空 ${fmt(clearance.min)} m（${clearance.obstacle?.label ?? '障碍'}）`,
      detail: `t=${fmt(clearance.minAt.t)} s 处 3D 净空最小：${clearance.obstacle?.label ?? '障碍'}（${clearance.obstacle ? `${radiusWord(clearance.obstacle.kind)} ${fmt(clearance.obstacle.radius, 1)} m、高 ${fmt(clearance.obstacle.height, 1)} m` : '—'}），${margin >= 0 ? '高于' : '低于'}阈值 ${fmt(threshold)} m（${margin >= 0 ? '余量 ' : '缺口 '}${fmtSigned(margin)} m）${delta}。`,
      strength: clearance.min < threshold - 1e-9 || margin < 3 ? 'high' : 'mid',
      t: r2(clearance.minAt.t),
      anchor: anchorPoint(clearance.minAt.x, clearance.minAt.y, clearance.minAt.z, clearance.minAt.t),
      priority: 40,
    })
  }

  // ---- dynamic findings ----
  const passById = new Map()
  for (const h of hovers) {
    const prev = passById.get(h.birdId)
    if (!prev || (h.passDistance !== null && (prev.passDistance === null || h.passDistance < prev.passDistance))) {
      passById.set(h.birdId, h)
    }
  }
  const hoversPerBird = new Map()
  for (const h of hovers) {
    if (!hoversPerBird.has(h.birdId)) hoversPerBird.set(h.birdId, [])
    hoversPerBird.get(h.birdId).push(h)
  }
  const birdIds = [...hoversPerBird.keys()].sort((a, b) => a - b)
  if (hovers.length > 0 && hovers.length <= 3) {
    for (const h of hovers) {
      const unresolved = h.passDistance !== null && h.passDistance < threshold - 1e-9
      add({
        id: `hover-${h.index}`,
        kind: 'hover',
        title: `悬停等待飞鸟 #${h.birdId}（${fmt(h.duration)} s）`,
        detail: h.why,
        strength: unresolved ? 'high' : 'mid',
        t: r2(h.t0),
        anchor: h.position ? anchorPoint(h.position.x, h.position.y, h.position.z, h.t0) : null,
        birdId: h.birdId,
        priority: 50 + h.index,
      })
    }
  } else if (birdIds.length) {
    for (const id of birdIds) {
      const arr = hoversPerBird.get(id)
      const first = arr[0]
      const last = arr[arr.length - 1]
      const total = r2(arr.reduce((s, h) => s + h.duration, 0))
      const ref = passById.get(id)
      const pd = ref?.passDistance ?? null
      const pt = ref?.passTime ?? null
      const unresolved = pd !== null && pd < threshold - 1e-9
      const passText =
        pd !== null
          ? `等待后鸟-机最小间距 ${fmt(pd)} m（t=${fmt(pt)} s），${pd >= threshold ? '高于' : '仍低于'}阈值 ${fmt(threshold)} m`
          : '等待后间距数据缺失'
      add({
        id: `hover-bird-${id}`,
        kind: 'hover',
        title: `为飞鸟 #${id} 悬停 ${arr.length} 次（累计 ${fmt(total)} s）`,
        detail: `真实悬停窗 ${arr.map((h) => `${fmt(h.t0)}–${fmt(h.t1)} s`).join('、')}；${passText}${unresolved ? '，飞鸟冲突未消解' : ''}。${first.index === last.index ? '' : ' 同一飞鸟的多段悬停按真实窗口依次配对 hover_log。'}`,
        strength: unresolved ? 'high' : 'mid',
        t: r2(first.t0),
        anchor: first.position ? anchorPoint(first.position.x, first.position.y, first.position.z, first.t0) : null,
        birdId: id,
        priority: 50 + birdIds.indexOf(id),
      })
    }
  }
  const closest =
    birds.closest ||
    (birds.conflicts || [])
      .filter((c) => c.minDistance !== null)
      .sort((a, b) => a.minDistance - b.minDistance || a.birdId - b.birdId)[0] ||
    null
  if (closest) {
    const conf = (birds.conflicts || []).find((c) => c.birdId === closest.birdId) || null
    const speed = closest.speed ?? conf?.speed ?? null
    const radius = closest.radius ?? conf?.radius ?? null
    const unc = closest.uncertainty ?? conf?.uncertainty ?? birds.uncertainty
    const margin = r2(closest.minDistance - threshold)
    const unresolved = closest.minDistance < threshold - 1e-9
    const lead =
      closest.source === 'dynamic.birds'
        ? `后端 dynamic.birds（最终 timeline 采样，含 ${fmt(unc, 1)} m 不确定度 + 鸟半径 ${fmt(radius, 1)} m）`
        : '沿最终 timeline 采样重算标称直线航迹'
    add({
      id: 'bird-closest',
      kind: 'hover',
      title: `飞鸟 #${closest.birdId} 最近接近 ${fmt(closest.minDistance)} m（t=${fmt(closest.t)} s）`,
      detail: `${lead}：飞鸟 #${closest.birdId}（速度 ${fmt(speed, 1)} m/s、半径 ${fmt(radius, 1)} m）与无人机最小间距 ${fmt(closest.minDistance)} m，${unresolved ? `低于阈值 ${fmt(threshold)} m（缺口 ${fmt(Math.abs(margin))} m）` : `高于阈值 ${fmt(threshold)} m（余量 ${fmtSigned(margin)} m）`}。`,
      strength: unresolved ? 'high' : 'mid',
      t: closest.t,
      anchor: closest.uav ? anchorPoint(closest.uav.x, closest.uav.y, closest.uav.z, closest.t) : null,
      birdId: closest.birdId,
      priority: 70,
    })
  }

  // NFZ segment trigger (when not already covered by a direct NFZ finding)
  if (!(direct?.nfz?.crossed)) {
    const nfzSeg = segments.find((s) => s.trigger.type === 'nfz')
    if (nfzSeg) {
      add({
        id: 'nfz-seg',
        kind: 'nfz',
        title: `禁飞区边缘绕行（段内最小净空 ${fmt(nfzSeg.minClearance)} m）`,
        detail: `t=${fmt(nfzSeg.t0)}–${fmt(nfzSeg.t1)} s 决策段紧邻${nfzSeg.obstacle?.label ?? '禁飞区'}：段内最小净空 ${fmt(nfzSeg.minClearance)} m，${nfzSeg.trigger.text}。`,
        strength: nfzSeg.minClearance !== null && nfzSeg.minClearance < threshold - 1e-9 ? 'high' : 'mid',
        t: r2(nfzSeg.t0),
        anchor: nfzSeg.minAt ? anchorPoint(nfzSeg.minAt.x, nfzSeg.minAt.y, nfzSeg.minAt.z, nfzSeg.t0) : null,
        priority: 55,
      })
    }
  }

  // high first, then priority, then time; cap 8
  const strengthRank = (s) => (s === 'high' ? 0 : 1)
  out.sort((a, b) => strengthRank(a.strength) - strengthRank(b.strength) || a.priority - b.priority || (a.t ?? 0) - (b.t ?? 0))
  return out.slice(0, MAX_FINDINGS).map(({ priority, ...rest }) => rest)
}

function findNfzRadius(result, index) {
  const nfz = result?.nfz
  if (!Array.isArray(nfz) || index === null || index === undefined) return null
  const zone = nfz[index]
  if (Array.isArray(zone)) return num(zone[2])
  if (zone && typeof zone === 'object') return num(zone.radius ?? zone.r)
  return null
}

// ---------------------------------------------------------------------------
// 30 s defence tour
// ---------------------------------------------------------------------------

function distributeDuration(n) {
  // Split 30 s so the sum is exactly 30.00 (2-decimal cents).
  const cents = 3000
  const base = Math.floor(cents / n)
  const rem = cents - base * n
  const arr = []
  for (let i = 0; i < n; i++) arr.push((base + (i < rem ? 1 : 0)) / 100)
  return arr
}

/**
 * Build the 5–7 step / ~30 s defence tour from a model returned by
 * `buildExplain` (also exposed as `model.tour`).  `result` is accepted for
 * parity with the documented signature and as a tolerant fallback; all
 * numbers come from the explain model.  Works for complete, failure
 * (no-solution), 2.5D, hover-free and missing-data results.
 */
export function buildTour(explain, result) {
  const e = explain && typeof explain === 'object' ? explain : {}
  const fallbackResult = result && typeof result === 'object' ? result : {}
  const duration = num(e.duration) ?? 0
  const hasTimeline = duration > 0 && Array.isArray(e.events)
  const threshold = num(e.threshold) ?? DEFAULT_THRESHOLD
  const agl = num(e.agl) ?? DEFAULT_AGL
  const direct = e.direct || null
  const search = e.search || null
  const clearance = e.clearance || null
  const hovers = Array.isArray(e.hovers) ? e.hovers : []
  const birds = e.birds || null
  const failure = e.failure || null
  const episodes = Array.isArray(e.episodes) ? e.episodes : []
  const segments = Array.isArray(e.segments) ? e.segments : []
  const obstacles = e.obstacles || null
  const treesCount = obstacles?.trees?.length ?? num(fallbackResult.tree_count) ?? 0
  const buildingsCount = obstacles?.buildings?.length ?? num(fallbackResult.building_count) ?? 0
  const nfzCount = obstacles?.nfz?.length ?? num(fallbackResult.nfz?.length) ?? 0
  const birdCount = birds?.count ?? num(fallbackResult.bird_count) ?? 0
  const outcome = e.outcome || ''
  const outcomeLabel = e.outcomeLabel || OUTCOME_LABEL[outcome] || outcome || ''
  const plannerLabel = search?.plannerLabel || (e.planner === '2.5d' ? '2.5D A*+APF' : e.planner ? '3D A*' : '规划器')
  const clampT = (t) => {
    if (!(duration > 0)) return 0
    return r2(clamp(num(t) ?? 0, 0, duration))
  }
  const steps = []
  const add = (step) => steps.push(step)

  // 1) environment / constraints -------------------------------------------------
  {
    const bits = []
    if (treesCount) {
      const rs = (obstacles?.trees || []).map((t) => t.radius)
      const hs = (obstacles?.trees || []).map((t) => t.height)
      let tre = `树 ${treesCount} 棵`
      if (rs.length) tre += `（冠幅 ${fmt(Math.min(...rs), 1)}–${fmt(Math.max(...rs), 1)} m、高 ${fmt(Math.min(...hs), 1)}–${fmt(Math.max(...hs), 1)} m）`
      bits.push(tre)
    } else if (treesCount === 0 && obstacles) {
      bits.push('无树')
    }
    if (buildingsCount) bits.push(`建筑 ${buildingsCount} 栋`)
    if (nfzCount) bits.push(`禁飞区 ${nfzCount} 个`)
    if (birdCount || birds?.conflicts?.length) bits.push(`飞鸟 ${birdCount || birds.conflicts.length} 只`)
    const envText = bits.length
      ? `场景约束：${bits.join('、')}；安全阈值 ${fmt(threshold)} m（${e.thresholdNote || '安全距离 + 机体半径'}），直飞参考高度 ${fmt(agl, 1)} m AGL；采用 ${plannerLabel} 规划。`
      : `场景数据缺失；安全阈值 ${fmt(threshold)} m（${e.thresholdNote || '默认'}）；采用 ${e.planner || '规划器'}。`
    add({
      id: 'environment',
      title: '环境与安全约束',
      text: envText,
      t: 0,
      layerHints: ['obstacles', 'terrain'],
      essential: true,
    })
  }

  // 2) direct-flight conflict ---------------------------------------------------
  if (direct?.available) {
    let text = direct.explanation
    if (direct.blocked && search?.planLength !== null && search?.planLength !== undefined && search?.directLength !== null && search?.directLength !== undefined) {
      const delta = r2(search.planLength - search.directLength)
      const maxStr = clearance?.min !== null && clearance?.min !== undefined ? `，全程实际最小净空 ${fmt(clearance.min)} m` : ''
      text += ` 绕行后规划路径 ${fmt(search.planLength)} m（直飞水平 ${fmt(search.directLength)} m 的 ${fmt(search.ratio ?? r2(search.planLength / search.directLength))}×，多走 ${fmtSigned(delta)} m）${maxStr}。`
    } else if (!direct.blocked && search?.planLength !== null && search?.planLength !== undefined && search?.ratio !== null) {
      text += ` 实际规划路径 ${fmt(search.planLength)} m，为直飞水平距离的 ${fmt(search.ratio)}×。`
    }
    add({
      id: 'direct',
      title: '直飞为什么不行',
      text,
      t: 0,
      layerHints: ['direct', 'terrain', 'nfz'],
    })
  }

  // 3) search scale -------------------------------------------------------------
  {
    if (search) {
      const bits = []
      if (search.expanded !== null && search.expanded !== undefined) {
        let s = `扩展 ${fmtInt(search.expanded)} 个节点`
        if (search.openPeak !== null && search.openPeak !== undefined) s += `、开放列表峰值 ${fmtInt(search.openPeak)}`
        bits.push(s)
      } else {
        bits.push('搜索规模数据缺失')
      }
      if (search.elapsedMs !== null && search.elapsedMs !== undefined) bits.push(`耗时 ${fmtElapsed(search.elapsedMs)}`)
      if (search.orderCount || search.traceCount) bits.push(`扩展采样 ${search.orderCount} 点 / 搜索树 ${search.traceCount} 点`)
      if (search.replans !== null && search.replans !== undefined) bits.push(`滚动重规划 ${search.replans} 次`)
      let text = `${plannerLabel} 搜索规模：${bits.join('，')}。`
      if (search.planLength !== null && search.planLength !== undefined) {
        text += ` 规划路径 ${fmt(search.planLength)} m`
        if (search.directLength !== null && search.directLength !== undefined && search.ratio !== null) {
          text += `（直飞水平 ${fmt(search.directLength)} m 的 ${fmt(search.ratio)}×）`
        }
        if (search.flightTime !== null && search.flightTime !== undefined) text += `，飞行 ${fmt(search.flightTime)} s`
        if (search.energy !== null && search.energy !== undefined) text += `，能耗 ${fmt(search.energy)} Wh`
        text += '。'
      } else {
        text += ' 未生成可行路径。'
      }
      add({ id: 'search', title: '搜索规模与路径', text, t: 0, layerHints: ['search'] })
    } else {
      add({
        id: 'search',
        title: '搜索规模与路径',
        text: '搜索结果数据缺失：无法给出扩展节点数、路径长度与耗时。',
        t: 0,
        layerHints: ['search'],
      })
    }
  }

  // 4) key avoidance / route -----------------------------------------------------
  if (hasTimeline && (episodes.length || segments.length || (clearance && clearance.min !== null))) {
    const key = episodes[0] || null
    let t = 0
    let text
    if (key) {
      // Start at the episode's first segment so the replay/segment selection
      // lands on the detour/climb segment itself (not a later hover window).
      t = key.t0
      const others = episodes.slice(1)
      const bits = []
      bits.push(`${key.title}（${fmt(key.t0)}–${fmt(key.t1)} s，${key.segmentCount} 段：${key.behaviorSummary}）`)
      if (key.minClearance !== null) bits.push(`段内最小净空 ${fmt(key.minClearance)} m${key.obstacle ? `（${key.obstacle.label}）` : ''}`)
      text = `关键避障：${bits.join('，')}`
      if (others.length) {
        text += `；另有 ${others.length} 段重要绕行（${others.map((o) => `${fmt(o.t0)}–${fmt(o.t1)} s`).join('、')}）`
      }
      text += '。'
      if (search?.planLength !== null && search?.planLength !== undefined && search?.directLength !== null && search?.directLength !== undefined) {
        text += ` 规划轨迹全长 ${fmt(search.planLength)} m，比直飞水平距离多 ${fmtSigned(r2(search.planLength - search.directLength))} m。`
      }
      if (key.kind === 'climb') text += ' 爬升用于越过树冠/地形，代价是更长的爬升能耗与时间。'
    } else {
      t = clearance?.minAt?.t ?? 0
      const bs = segments.reduce((acc, s) => {
        acc[s.behavior] = (acc[s.behavior] || 0) + 1
        return acc
      }, {})
      const bsum = Object.entries(bs)
        .map(([b, n]) => `${behaviorLabel(b)}×${n}`)
        .join(' / ')
      text = `航迹与决策：共 ${segments.length} 段（${bsum || '无决策分段'}），未出现持续绕行/爬升段`
      if (clearance?.min !== null && clearance?.min !== undefined) text += `，全程最小净空 ${fmt(clearance.min)} m`
      text += '。'
    }
    add({
      id: 'route',
      title: '关键绕行与爬升',
      text,
      t: clampT(t),
      layerHints: ['trajectory', 'segments'],
    })
  }

  // 5) minimum clearance ----------------------------------------------------------
  if (clearance && clearance.min !== null && clearance.minAt) {
    const margin = clearance.margin
    const deltaText =
      clearance.metricsMin !== null
        ? `（重算口径；后端指标 ${fmt(clearance.metricsMin)} m，差 ${fmtSigned(clearance.metricsDelta)} m）`
        : ''
    let text = `最小净空：t=${fmt(clearance.minAt.t)} s 处 ${fmt(clearance.min)} m${deltaText}，最近障碍 ${clearance.obstacle?.label ?? '—'}`
    if (clearance.obstacle) text += `（${radiusWord(clearance.obstacle.kind)} ${fmt(clearance.obstacle.radius, 1)} m、高 ${fmt(clearance.obstacle.height, 1)} m）`
    text += `；${margin >= 0 ? '高于' : '低于'}阈值 ${fmt(threshold)} m（${margin >= 0 ? '余量 ' : '缺口 '}${fmtSigned(margin)} m）。`
    if (direct?.available && direct.minClearance !== null) {
      text += ` 作为对照，直飞参考线全程最小净空仅 ${fmt(direct.minClearance)} m${direct.obstacle ? `（${direct.obstacle.label}）` : ''}，说明绕行是净空达标的必要条件。`
    }
    add({
      id: 'clearance',
      title: '最小净空点',
      text,
      t: clampT(clearance.minAt.t),
      layerHints: ['clearance', 'obstacles'],
    })
  }

  // 6) dynamic hover --------------------------------------------------------------
  if (hovers.length) {
    const focus = hovers
      .slice()
      .sort((a, b) => {
        const da = a.passDistance === null ? Infinity : a.passDistance
        const db = b.passDistance === null ? Infinity : b.passDistance
        return da - db || a.index - b.index
      })[0]
    const total = r2(hovers.reduce((s, h) => s + h.duration, 0))
    const birdIds = [...new Set(hovers.map((h) => h.birdId))].sort((a, b) => a - b)
    const t = focus ? (focus.t0 + focus.t1) / 2 : 0
    let text = `动态避让：${hovers.length} 次真实悬停（累计 ${fmt(total)} s，涉及飞鸟 ${birdIds.map((b) => `#${b}`).join('、')}）`
    if (focus) {
      text += `；最紧一次为飞鸟 #${focus.birdId}（${fmt(focus.t0)}–${fmt(focus.t1)} s 悬停 ${fmt(focus.duration)} s）`
      if (focus.passDistance !== null) {
        text += `，等待后鸟-机最小间距 ${fmt(focus.passDistance)} m（t=${fmt(focus.passTime)} s），${focus.passDistance >= threshold - 1e-9 ? '高于' : '仍低于'}阈值 ${fmt(threshold)} m`
      } else {
        text += '，等待后间距数据缺失'
      }
    }
    text += '。'
    if (birds?.unresolved) {
      const main =
        failure && failure.code !== 'DYNAMIC'
          ? `；按后端失效保护优先级，主因为${failure.title}，保护动作 ${failure.action}（${failure.actionLabel || failure.action}）`
          : '，保护动作为悬停等待（HOLD）'
      text += ` 飞鸟冲突未完全消解（后端最小间距 ${fmt(birds.minDistance)} m，阈值 ${fmt(threshold)} m）${main}。`
    } else if (focus?.passDistance !== null && focus?.passDistance >= threshold - 1e-9) {
      text += ' 悬停不改变几何，只把时间轴后移 6 s，等鸟通过后继续原航线。'
    }
    add({
      id: 'hover',
      title: '飞鸟悬停避让',
      text,
      t: clampT(t),
      layerHints: ['hovers', 'birds'],
    })
  }

  // failure step (only without a timeline, so a no-solution result still gets 5–7 steps)
  if (failure && !hasTimeline) {
    add({
      id: 'failure',
      title: '失败原因与保护动作',
      text: `失败原因：${failureStatement(failure)}。结论：${failure.outcomeLabel}${failure.action ? `（${failure.outcome} / ${failure.action}）` : ''}——${failure.title}。${search?.expanded !== null && search?.expanded !== undefined ? `搜索扩展 ${fmtInt(search.expanded)} 个节点后未找到可行路径。` : ''}`,
      t: 0,
      layerHints: ['failure', 'search'],
    })
  }

  // 7) outcome / metrics -----------------------------------------------------------
  {
    let title = failure ? '结论与保护动作' : '指标结论'
    let text
    if (failure) {
      const bits = []
      if (search?.planLength !== null && search?.planLength !== undefined) {
        bits.push(`路径 ${fmt(search.planLength)} m`)
        if (search.ratio !== null) bits.push(`为直飞 ${fmt(search.ratio)}×`)
        if (search.flightTime !== null && search.flightTime !== undefined) bits.push(`飞行 ${fmt(search.flightTime)} s`)
        if (search.energy !== null && search.energy !== undefined) bits.push(`能耗 ${fmt(search.energy)} Wh`)
        if (search.batteryPct !== null && search.batteryPct !== undefined) bits.push(`到达剩余电量 ${fmt(search.batteryPct)}%`)
      }
      if (search?.minClearance !== null && search?.minClearance !== undefined) bits.push(`最小净空 ${fmt(search.minClearance)} m`)
      if (hovers.length) bits.push(`真实悬停 ${hovers.length} 次`)
      const metricsText = bits.length ? ` ${bits.join('，')}。` : ''
      const stmt = failureStatement(failure)
      text = `结论：${failure.outcomeLabel}${failure.action ? `（${failure.outcome} / ${failure.action}）` : ''}——${stmt}${/[。！？]$/.test(stmt) ? '' : '。'}${metricsText}`
    } else if (outcome === 'COMPLETE' || (search?.planLength !== null && search?.planLength !== undefined && !failure)) {
      const bits = []
      if (search?.planLength !== null && search?.planLength !== undefined) {
        bits.push(`路径 ${fmt(search.planLength)} m${search.ratio !== null ? `（直飞 ${fmt(search.ratio)}×）` : ''}`)
      }
      if (search?.flightTime !== null && search?.flightTime !== undefined) bits.push(`飞行 ${fmt(search.flightTime)} s`)
      if (search?.energy !== null && search?.energy !== undefined) bits.push(`能耗 ${fmt(search.energy)} Wh`)
      if (search?.batteryPct !== null && search?.batteryPct !== undefined) bits.push(`到达剩余电量 ${fmt(search.batteryPct)}%`)
      if (search?.minClearance !== null && search?.minClearance !== undefined) {
        bits.push(`最小净空 ${fmt(search.minClearance)} m（${search.minClearance >= threshold ? '≥' : '<'} 阈值 ${fmt(threshold)} m）`)
      }
      if (hovers.length) bits.push(`真实悬停 ${hovers.length} 次`)
      if (birds?.minDistance !== null && birds?.minDistance !== undefined) bits.push(`鸟-机最小间距 ${fmt(birds.minDistance)} m`)
      text = `结论：${outcomeLabel || '任务成功'}${outcome === 'COMPLETE' ? '（COMPLETE / GO）' : outcome ? `（${outcome}${e.action ? ` / ${e.action}` : ''}）` : ''}。${bits.join('，') || '指标数据缺失'}。`
    } else {
      text = `结论：数据不足，无法生成复盘结论（缺少 outcome 与指标）；请先在控制台运行一次规划。${outcomeLabel ? `当前标签：${outcomeLabel}。` : ''}`
    }
    const endAnom = (Array.isArray(e.anomalies) ? e.anomalies : []).find((a) => a.id === 'trajectory-end')
    if (endAnom) text += ` 注意：${endAnom.detail}`
    add({
      id: 'outcome',
      title,
      text,
      t: duration > 0 ? clampT(Math.max(0, duration - 1)) : 0,
      layerHints: ['metrics', 'failure'],
      essential: true,
    })
  }

  // ---- pad to 5–7 steps (missing-data / no-solution edge cases) ----
  if (steps.length < 5) {
    const outcomeStep = steps.find((s) => s.id === 'outcome')
    const constraints = {
      id: 'constraints',
      title: '判定口径',
      text: `安全阈值 ${fmt(threshold)} m（${e.thresholdNote || '安全距离 + 机体半径'}）；净空为 3D 到树冠/建筑/禁飞区圆柱表面的距离（与后端 metrics 同口径）；直飞参考高度 ${fmt(agl, 1)} m AGL；路径长度为 3D 轨迹长，直飞长度为起终点水平距离。`,
      t: 0,
      layerHints: ['clearance', 'direct'],
    }
    const advice = {
      id: 'advice',
      title: '复盘建议',
      text: '当前结果缺少可回放轨迹或环境数据；请先在控制台运行一次规划后再查看复盘导览。',
      t: 0,
      layerHints: [],
    }
    if (outcomeStep) steps.splice(steps.indexOf(outcomeStep), 0, constraints)
    else steps.push(constraints)
    if (steps.length < 5) steps.push(advice)
  }
  if (steps.length > 7) steps.splice(7)

  // ---- durations sum to exactly 30.00 s, t clamped to replay duration ----
  const durations = distributeDuration(steps.length)
  return steps.map((s, i) => ({
    id: s.id,
    title: s.title,
    text: s.text,
    t: duration > 0 ? clampT(s.t) : 0,
    duration: durations[i],
    layerHints: Array.isArray(s.layerHints) ? s.layerHints : [],
  }))
}

// ---------------------------------------------------------------------------
// orchestrator
// ---------------------------------------------------------------------------

function resolveThreshold(result, opts) {
  const o = num(opts?.safetyThreshold) ?? num(opts?.threshold)
  if (o !== null) return { threshold: r2(o), source: 'opts' }
  const s = result?.safety
  if (s && typeof s === 'object') {
    const eff = num(s.effective)
    if (eff !== null) return { threshold: r2(eff), source: 'safety.effective' }
    const req = num(s.requested)
    if (req !== null) {
      const vr = num(s.vehicle_radius) ?? 0.5
      return { threshold: r2(req + vr), source: 'safety.requested' }
    }
  } else if (s !== undefined && s !== null) {
    const n = num(s)
    if (n !== null) return { threshold: r2(n + 0.5), source: 'safety' }
  }
  return { threshold: DEFAULT_THRESHOLD, source: 'default' }
}

function thresholdNote(threshold, source, result) {
  const s = result?.safety
  const req = num(s?.requested)
  const vr = num(s?.vehicle_radius)
  const composed = req !== null && vr !== null ? `安全距离 ${fmt(req, 1)} + 机体半径 ${fmt(vr, 1)} = ${fmt(threshold)} m` : null
  if (source === 'opts') {
    // The console always passes the resolved threshold explicitly, so prefer a
    // human-readable composition when result.safety tells us where it came from.
    return composed || `安全判定阈值 ${fmt(threshold)} m`
  }
  if (source === 'safety.effective') {
    return composed || `安全判定阈值 ${fmt(threshold)} m`
  }
  if (source === 'safety.requested') return composed || `安全判定阈值 ${fmt(threshold)} m`
  if (source === 'safety') return `安全距离 ${fmt(threshold - 0.5, 1)} + 0.5 m = ${fmt(threshold)} m`
  return `默认 ${fmt(threshold)} m`
}

function resolveAgl(result, opts) {
  const a = num(opts?.agl) ?? num(result?.agl) ?? num(result?.flight_agl) ?? num(result?.realism?.agl) ?? DEFAULT_AGL
  return r2(clamp(a, 0, 500))
}

/**
 * Build the full analysis model from a `/api/plan` result.
 *
 * @param {object} result  /api/plan JSON (may be null / partial / failed)
 * @param {{safetyThreshold?: number, agl?: number}} [opts]
 * @returns {object} model — see file header for conventions and fields
 */
export function buildExplain(result, opts = {}) {
  const res = result && typeof result === 'object' ? result : {}
  const options = opts && typeof opts === 'object' ? opts : {}

  const { threshold, source: thresholdSource } = resolveThreshold(res, options)
  const agl = resolveAgl(res, options)
  const terrain = makeTerrain(res)
  const timeline = parseTimeline(res)
  const duration = timeline.length ? r2(timeline[timeline.length - 1].t) : 0
  const segmentsRaw = parseSegments(res)
  const trees = parseObstacles(res.trees, 'TREE')
  const buildings = parseObstacles(res.buildings, 'BUILDING')
  const nfz = parseObstacles(res.nfz, 'NFZ')
  const staticObs = [...trees, ...buildings, ...nfz]
  const tbObs = [...trees, ...buildings]
  const start = Array.isArray(res.start) ? res.start.map(Number) : null
  const goal = Array.isArray(res.goal) ? res.goal.map(Number) : null
  const obstacles = {
    trees: trees.map(({ kind, index, x, z, ground, radius, height, top, label }) => ({
      kind, index, x, z, ground, radius, height, top, label,
    })),
    buildings: buildings.map(({ kind, index, x, z, ground, radius, height, top, label }) => ({
      kind, index, x, z, ground, radius, height, top, label,
    })),
    nfz: nfz.map(({ kind, index, x, z, ground, radius, height, top, label }) => ({
      kind, index, x, z, ground, radius, height, top, label,
    })),
  }

  // ---- birds (nominal straight line vs final timeline) ----
  const realistic = res.realism && typeof res.realism === 'object' ? res.realism : {}
  const uncertainty = num(realistic.bird_uncertainty) ?? DEFAULT_UNCERTAINTY
  const birdList = parseBirds(res)
  const dynamic = res.dynamic && typeof res.dynamic === 'object' ? res.dynamic : null
  const conflicts = computeBirdConflicts(birdList, timeline, threshold, uncertainty)
  const birds = buildBirds(res, birdList, conflicts, dynamic, threshold, uncertainty, timeline)

  // ---- real hover windows ----
  const hoverRes = resolveHoverWindows(res, timeline, duration)
  const hovers = buildHovers({
    hovers: hoverRes.hovers,
    points: timeline,
    staticObs,
    birds,
    threshold,
    dynamic,
    duration,
  })

  // ---- timeline scan + clearance ----
  const scan = scanTimeline({ points: timeline, staticObs, segments: segmentsRaw, terrain, threshold, duration })
  const metricsMin = num(res.metrics?.min_clearance)
  const clearanceObj = (() => {
    const base = {
      profile: [],
      min: null,
      minAt: null,
      obstacle: null,
      margin: null,
      metricsMin: metricsMin === null ? null : r2(metricsMin),
      metricsDelta: null,
      aligned: null,
      computedMin: scan.minC < Infinity ? r2(scan.minC) : null,
      profileCount: 0,
      timelinePointCount: timeline.length,
      obstacleCount: staticObs.length,
      includesNfz: true,
      threshold,
      samplingNote:
        'profile 沿最终 timeline 采样：默认全量（约 0.5 s/点），超 300 点时按 ≥0.48 s 抽稀并强制保留全程最小点与末点；min 始终在全部 timeline 点上精确求得。地形高度取最近格点（与 ConsoleView 一致）。',
      alignmentTolerance: 0.15,
      metricsAvailable: metricsMin !== null,
    }
    // Per spec: when result.metrics.min_clearance is missing / null (no
    // solution), expose null + empty profile (never a made-up clearance).
    if (metricsMin === null || scan.minC === Infinity || !staticObs.length || !timeline.length) {
      return base
    }
    const indices = profileIndices(scan.infos, scan.minCInfosIndex, duration)
    const profile = indices.map((i) => {
      const p = scan.infos[i]
      const o = staticObs[p.obs]
      return {
        t: r2(p.t),
        x: r2(p.x),
        y: r2(p.y),
        z: r2(p.z),
        clearance: r2(p.c),
        kind: o.kind,
        index: o.index,
        label: o.label,
      }
    })
    const minP = scan.infos[scan.minCInfosIndex]
    const minO = staticObs[scan.minCIndex]
    const min = r2(scan.minC)
    const delta = r2(scan.minC - metricsMin)
    return {
      ...base,
      profile,
      min,
      minAt: { t: r2(minP.t), x: r2(minP.x), y: r2(minP.y), z: r2(minP.z) },
      obstacle: obstacleSummary(minO, scan.minC),
      margin: r2(min - threshold),
      metricsMin: r2(metricsMin),
      metricsDelta: delta,
      aligned: Math.abs(delta) <= 0.15 + 1e-9,
      profileCount: profile.length,
    }
  })()

  // ---- direct reference line ----
  const direct = buildDirect({
    result: res,
    terrain,
    tbObs,
    nfzObs: nfz,
    start,
    goal,
    threshold,
    agl,
  })

  // ---- outcome / failure ----
  const failure = buildFailure(res, res.metrics || {}, dynamic, threshold, duration)

  // ---- search & metric summary ----
  const search = buildSearch({ result: res, direct, clearance: clearanceObj, hovers, failure, threshold })
  // direct min clearance exposed for why rows / tour convenience
  search.directMinClearance = direct.available ? direct.minClearance : null
  search.directBlocked = direct.available ? direct.blocked : null
  search.directObstacle = direct.obstacle || null

  // ---- segments ("why" cards) ----
  const segments = buildSegments({
    segments: segmentsRaw,
    scan,
    staticObs,
    hovers,
    failure,
    threshold,
    direct,
    search,
    duration,
    points: timeline,
  })

  // ---- key avoidance episodes ----
  const phases = detectPhases(timeline)
  const episodes = buildEpisodes({
    segments,
    scan,
    staticObs,
    hovers,
    threshold,
    treesCount: trees.length,
    takeoffEnd: phases.takeoffEnd,
    duration,
  })

  // ---- events / findings ----
  const events = buildEvents({
    result: res,
    points: timeline,
    duration,
    phases,
    clearance: clearanceObj,
    direct,
    segments,
    episodes,
    hovers,
    birds,
    failure,
    search,
    staticObs,
    terrain,
  })
  const findings = buildFindings({
    result: res,
    duration,
    clearance: clearanceObj,
    direct,
    hovers,
    birds,
    failure,
    threshold,
    search,
    segments,
    terrain,
  })

  // ---- trajectory-end sanity check (2.5D APF can stop far from goal) ----
  const lastTl = timeline.length ? timeline[timeline.length - 1] : null
  const goalX = num(goal?.[0])
  const goalZ = num(goal?.[1])
  const endDistanceToGoal =
    lastTl && goalX !== null && goalZ !== null ? r2(Math.hypot(lastTl.x - goalX, lastTl.z - goalZ)) : null
  const reachedGoal = endDistanceToGoal === null ? null : endDistanceToGoal <= 2
  const anomalies = []
  if (reachedGoal === false) {
    anomalies.push({
      id: 'trajectory-end',
      kind: 'route',
      strength: 'mid',
      title: '轨迹末点未抵达 goal',
      detail: `最终 timeline 末点 (${r2(lastTl.x)}, ${r2(lastTl.y)}, ${r2(lastTl.z)}) 距 goal 水平 ${fmt(endDistanceToGoal)} m（> 2 m，轨迹未收敛到终点）；本复盘所有航迹/净空/悬停统计均按实际 timeline 计算，未按 goal 修正。`,
      t: r2(lastTl.t),
      anchor: anchorPoint(lastTl.x, lastTl.y, lastTl.z, lastTl.t),
    })
  }

  // ---- outcome labels / threshold note ----
  const rawOutcome = String(res.outcome ?? '').trim().toUpperCase()
  const outcome = rawOutcome || failure?.outcome || (search.planLength !== null ? 'COMPLETE' : '')
  const outcomeLabel = res.outcome_label || failure?.outcomeLabel || OUTCOME_LABEL[outcome] || outcome || ''
  const action = String(res.action ?? '').trim().toUpperCase() || failure?.action || ''
  const actionLabel = res.action_label || failure?.actionLabel || ACTION_LABEL[action] || action || ''
  const thresholdNoteText = thresholdNote(threshold, thresholdSource, res)

  const model = {
    version: EXPLAIN_VERSION,
    ok: true,
    seed: num(res.seed),
    threshold,
    thresholdSource,
    thresholdNote: thresholdNoteText,
    agl,
    planner: search.mode === '2.5d' ? '2.5d' : search.mode,
    plannerLabel: search.plannerLabel,
    duration,
    start: start ? start.map((v) => r2(v)) : null,
    goal: goal ? goal.map((v) => r2(v)) : null,
    outcome,
    outcomeLabel,
    action,
    actionLabel,
    failure,
    terrain: {
      available: terrain.available,
      size: terrain.size,
      extent: terrain.extent,
      sampling: 'nearest-grid-node (ConsoleView terrainAt)',
      heightsChecked: timeline.length,
    },
    obstacles,
    clearance: clearanceObj,
    direct,
    search,
    segments,
    episodes,
    hovers,
    birds,
    events,
    findings,
    timeline: {
      pointCount: timeline.length,
      t0: timeline.length ? r2(timeline[0].t) : null,
      tEnd: timeline.length ? duration : null,
      takeoffEnd: timeline.length ? r2(phases.takeoffEnd) : null,
      landingStart: timeline.length ? r2(phases.landingStart) : null,
      maxY: scan.maxY === null ? null : r2(scan.maxY),
      endDistanceToGoal,
      reachedGoal,
    },
    anomalies,
    hoverResolution: {
      rawLogCount: hoverRes.rawLogs.length,
      plateauCount: hoverRes.plateaus.length,
      hoverCount: hovers.length,
      method: 'timeline plateau (dt>=1.2s, same xyz) paired 1:1 by ascending raw t_hover; unpaired logs fall back to raw insertion time',
    },
    notes: {
      clearance:
        '3D 净空 = hypot(max(0, 水平距离 - 半径), 到 [ground, top] 的垂直间隙)，与后端 metrics 同口径；包含禁飞区圆柱（kind 可为 NFZ）。API 把树/建筑坐标与半径保留 1 位小数，重算与后端 metrics 有 ≤0.1 m 级舍入差（aligned 标记 ≤0.15 m）。',
      direct:
        '直飞参考线：y 从 terrain(start)+agl 线性插值到 terrain(goal)+agl（agl 默认 12 m，与 ConsoleView buildDirect 同口径）；最小净空只对树/建筑；地形用 y-terrain 判定；NFZ 用水平余量 dist-r 判定（<0 为穿越，未设阈值余量）。',
      decision2d:
        'decision.segments 由后端 assess_path 生成，其净空为 2D 水平距离（忽略高度）；段内 minClearance 是 3D 重算值，minClearance2d 是决策层水平口径。HOVER 段若不含真实悬停窗，仅为低净空建议，回放按绕行（DETOUR）处理。',
      energy:
        '能耗差 = 实际 metrics.energy - 按后端功率模型粗估的直飞参考能耗（result.vehicle 参数、巡航 8 m/s、无风、忽略加减速/转弯、含起降段）；直飞不可行时仍给出几何假设下的粗估，仅供对比。',
      paths:
        '整体路径长度/直飞长度/比值以 metrics.path_length 与起终点水平距离为准；段内“本段航程”按 timeline 折线（坐标保留 2 位小数）估算，各段之和等于 timeline 折线长（默认 3D 与 metrics 一致；2.5D 1.2 万点细密轨迹因坐标舍入累计，折线长 3474.74 m vs metrics 3450.18 m，约 +0.7%，整体仍以 metrics 为准）。',
      events:
        '事件上限 20 条（常规 ≤18；2.5D 14 次真实悬停时会用满 20）；同 kind 且相距 <1.0 s 的重复事件会被去重；真实悬停事件优先保留。',
    },
  }
  model.tour = buildTour(model, res)
  return model
}