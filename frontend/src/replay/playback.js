// Pure playback model for the mission replay demo.
// Input: the /api/plan result. Output: timeline helpers, cue sheet for the
// camera director, and sampling at any mission time. No Vue / Three imports.

const HOVER_VIEW_MARGIN = 0.6
const PROFILE_CANDIDATES = [0.38, 0.44, 0.5, 0.56]
const PROFILE_SPAN_FRAC = 0.12

function horizontalDistance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

function nearestIndexByTime(points, t) {
  if (!points.length) return 0
  let lo = 0
  let hi = points.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].t < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Position at time t, interpolating linearly between timeline samples. */
function positionAt(points, t) {
  if (!points.length) return { x: 0, y: 0, z: 0 }
  const tt = Math.min(Math.max(t, 0), points[points.length - 1].t)
  const i = nearestIndexByTime(points, tt)
  if (i === 0) return { x: points[0].x, y: points[0].y, z: points[0].z }
  const a = points[i - 1]
  const b = points[i]
  const span = b.t - a.t
  const f = span > 1e-9 ? Math.min(1, Math.max(0, (tt - a.t) / span)) : 0
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
  }
}

function headingAt(points, t) {
  // Long look-ahead/behind windows keep the heading stable through hover
  // holds and vertical take-off/landing legs (where short baselines vanish).
  for (const look of [0.8, 1.8, 3.5, 8, 20, 45]) {
    const tt = points[points.length - 1].t
    const a = positionAt(points, Math.min(tt, t + look))
    const b = positionAt(points, Math.max(0, t - look))
    const dx = a.x - b.x
    const dz = a.z - b.z
    const norm = Math.hypot(dx, dz)
    if (norm > 1.2) return { x: dx / norm, z: dz / norm }
  }
  return { x: 0, z: 1 }
}

// ---------------------------------------------------------------------------
// Smooth flight sampling for replay visuals
// ---------------------------------------------------------------------------
// The API timeline is a set of timed waypoints sampled from the speed-profile
// integrator. Playing it back with straight-line interpolation gives visible
// corners at every sample. For the 3D replay we evaluate a monotone cubic
// Hermite (PCHIP) through x/y/z: it passes exactly through every waypoint, is
// C1 continuous, never overshoots on vertical take-off/landing or hover holds,
// and yields analytic velocity/acceleration for banking, pitching and camera
// look-ahead. The canonical `sampleAt` stays linear for deterministic tests
// and URL frozen frames.
const INTERP_CACHE = new WeakMap()

function pchipTangents(times, values) {
  const n = values.length
  if (n < 2) return new Array(n).fill(0)
  const h = new Array(n - 1)
  const d = new Array(n - 1)
  for (let i = 0; i < n - 1; i++) {
    h[i] = times[i + 1] - times[i]
    d[i] = h[i] > 1e-9 ? (values[i + 1] - values[i]) / h[i] : 0
  }
  const m = new Array(n).fill(0)
  if (n === 2) {
    m[0] = d[0]
    m[1] = d[0]
    return m
  }
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0 || h[i - 1] <= 1e-9 || h[i] <= 1e-9) {
      m[i] = 0
    } else {
      const w1 = 2 * h[i] + h[i - 1]
      const w2 = h[i] + 2 * h[i - 1]
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    }
  }
  // Endpoint slopes (Fritsch-Carlson shape-preserving clamp).
  const endSlope = (h0, h1, d0, d1) => {
    let v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
    if (v * d0 <= 0) v = 0
    else if (d0 * d1 < 0 && Math.abs(v) > 3 * Math.abs(d0)) v = 3 * d0
    return v
  }
  const endSlope2 = (hLast, hPrev, dLast, dPrev) => {
    let v = ((2 * hLast + hPrev) * dLast - hLast * dPrev) / (hLast + hPrev)
    if (v * dLast <= 0) v = 0
    else if (dLast * dPrev < 0 && Math.abs(v) > 3 * Math.abs(dLast)) v = 3 * dLast
    return v
  }
  m[0] = endSlope(h[0], h[1], d[0], d[1])
  m[n - 1] = endSlope2(h[n - 2], h[n - 3], d[n - 2], d[n - 3])
  return m
}

function splineData(points) {
  if (!points.length) return null
  let cached = INTERP_CACHE.get(points)
  if (cached) return cached
  const n = points.length
  const times = points.map((p) => p.t)
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const zs = points.map((p) => p.z)
  cached = {
    n,
    times,
    xs, ys, zs,
    mx: pchipTangents(times, xs),
    my: pchipTangents(times, ys),
    mz: pchipTangents(times, zs),
    span: Math.max(0, times[n - 1] - times[0]),
  }
  INTERP_CACHE.set(points, cached)
  return cached
}

function evalHermite(times, vals, tangs, i, t) {
  const t0 = times[i]
  const t1 = times[i + 1]
  const h = t1 - t0
  if (h <= 1e-9) return { p: vals[i + 1], v: 0, a: 0 }
  const s = Math.min(1, Math.max(0, (t - t0) / h))
  const s2 = s * s
  const s3 = s2 * s
  const p0 = vals[i]
  const p1 = vals[i + 1]
  const m0 = tangs[i] * h
  const m1 = tangs[i + 1] * h
  const p = (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * m1
  const v = ((6 * s2 - 6 * s) * p0 + (3 * s2 - 4 * s + 1) * m0 + (-6 * s2 + 6 * s) * p1 + (3 * s2 - 2 * s) * m1) / h
  const a = ((12 * s - 6) * p0 + (6 * s - 4) * m0 + (-12 * s + 6) * p1 + (6 * s - 2) * m1) / (h * h)
  return { p, v, a }
}

/** Smooth position + analytic velocity/acceleration + heading at mission time t. */
export function sampleFlightAt(playback, t) {
  const pts = playback.points
  if (!pts.length) {
    return {
      t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      heading: { x: 0, z: 1 }, yaw: 0, yawRate: 0, speed: 0, speedH: 0, verticalSpeed: 0,
      index: 0,
    }
  }
  const duration = playback.duration
  const tt = Math.min(Math.max(Number(t) || 0, 0), duration)
  const d = splineData(pts)
  if (d.n === 1 || tt <= d.times[0]) {
    const p = pts[0]
    return {
      t: tt, x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      heading: headingAt(pts, tt), yaw: Math.atan2(headingAt(pts, tt).x, headingAt(pts, tt).z),
      yawRate: 0, speed: 0, speedH: 0, verticalSpeed: 0, index: 0,
    }
  }
  if (tt >= d.times[d.n - 1]) {
    const p = pts[d.n - 1]
    const hd = headingAt(pts, tt)
    return {
      t: tt, x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      heading: hd, yaw: Math.atan2(hd.x, hd.z), yawRate: 0, speed: 0, speedH: 0, verticalSpeed: 0,
      index: d.n - 1,
    }
  }
  let i = 0
  let lo = 0
  let hi = d.n - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (d.times[mid] <= tt) lo = mid + 1
    else hi = mid
  }
  i = Math.max(0, Math.min(d.n - 2, lo - 1))
  const ex = evalHermite(d.times, d.xs, d.mx, i, tt)
  const ey = evalHermite(d.times, d.ys, d.my, i, tt)
  const ez = evalHermite(d.times, d.zs, d.mz, i, tt)
  const speedH = Math.hypot(ex.v, ez.v)
  let heading
  if (speedH > 0.45) {
    heading = { x: ex.v / speedH, z: ez.v / speedH }
  } else {
    heading = headingAt(pts, tt)
  }
  // yaw-rate from a short symmetric difference of the smooth heading; fall
  // back to 0 when the quad is essentially hovering so heading never spins.
  let yawRate = 0
  if (speedH > 0.6) {
    const dt = 0.1
    const a = sampleFlightAtCore(playback, pts, d, Math.max(0, tt - dt / 2)).vx
    const az = sampleFlightAtCore(playback, pts, d, Math.max(0, tt - dt / 2)).vz
    const b = sampleFlightAtCore(playback, pts, d, Math.min(duration, tt + dt / 2)).vx
    const bz = sampleFlightAtCore(playback, pts, d, Math.min(duration, tt + dt / 2)).vz
    const sa = Math.hypot(a, az)
    const sb = Math.hypot(b, bz)
    if (sa > 0.5 && sb > 0.5) {
      let da = Math.atan2(b, bz) - Math.atan2(a, az)
      while (da > Math.PI) da -= Math.PI * 2
      while (da < -Math.PI) da += Math.PI * 2
      yawRate = da / Math.max(1e-6, Math.min(duration, tt + dt / 2) - Math.max(0, tt - dt / 2))
    }
  }
  return {
    t: tt,
    x: ex.p, y: ey.p, z: ez.p,
    vx: ex.v, vy: ey.v, vz: ez.v,
    ax: ex.a, ay: ey.a, az: ez.a,
    heading,
    yaw: Math.atan2(heading.x, heading.z),
    yawRate,
    speed: Math.hypot(ex.v, ey.v, ez.v),
    speedH,
    verticalSpeed: ey.v,
    index: nearestIndexByTime(pts, tt),
  }
}

function sampleFlightAtCore(playback, pts, d, tt) {
  if (tt <= d.times[0]) return { vx: 0, vz: 0 }
  if (tt >= d.times[d.n - 1]) return { vx: 0, vz: 0 }
  let lo = 0
  let hi = d.n - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (d.times[mid] <= tt) lo = mid + 1
    else hi = mid
  }
  const i = Math.max(0, Math.min(d.n - 2, lo - 1))
  return { vx: evalHermite(d.times, d.xs, d.mx, i, tt).v, vz: evalHermite(d.times, d.zs, d.mz, i, tt).v }
}

function detectPhases(points) {
  if (!points.length) return { takeoffEnd: 0, landingStart: 0 }
  const first = points[0]
  const last = points[points.length - 1]
  let k = 0
  while (k < points.length - 1 && horizontalDistance(points[k + 1], first) < 0.5) k++
  const takeoffEnd = points[k].t
  let j = points.length - 1
  while (j > 0 && horizontalDistance(points[j - 1], last) < 0.5) j--
  const landingStart = points[j].t
  return { takeoffEnd, landingStart }
}

/** Build the immutable playback model from an API result. */
export function buildPlayback(result) {
  const raw = result?.timeline || []
  const points = raw
    .map((p) => ({ x: Number(p[0]), y: Number(p[1]), z: Number(p[2]), t: Number(p[3]) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t)
  const duration = points.length ? points[points.length - 1].t : 0
  const segments = (result?.decision?.segments || [])
    .filter((s) => Array.isArray(s) && s.length >= 3)
    .map((s) => ({
      t0: Number(s[0]),
      t1: Number(s[1]),
      behavior: String(s[2]),
      reason: s[3] ? String(s[3]) : '',
    }))
    .sort((a, b) => a.t0 - b.t0)
  // hover_log records the time at insertion, before any *earlier* hover was
  // inserted (which shifts the whole timeline). For replay timing we detect
  // the real stationary holds from the final timeline and pair them, in time
  // order, with the logged bird ids. Falls back to raw log times when the
  // timeline contains no explicit hold (synthetic/test inputs).
  const rawHovers = (result?.dynamic?.hover_log || [])
    .map((h) => ({
      bird_id: h.bird_id,
      t_hover: Number(h.t_hover),
      duration: Number(h.duration || 0),
    }))
    .filter((h) => Number.isFinite(h.t_hover) && h.duration > 0)
  const holds = []
  for (let i = 0; i < points.length - 1;) {
    let j = i
    while (
      j + 1 < points.length &&
      Math.hypot(points[j + 1].x - points[i].x, points[j + 1].y - points[i].y, points[j + 1].z - points[i].z) < 0.08
    ) j++
    if (j > i && points[j].t - points[i].t >= 1.2) {
      holds.push({ t0: points[i].t, t1: points[j].t })
      i = j
    } else {
      i++
    }
  }
  const hovers = rawHovers.length
    ? (() => {
        const logs = [...rawHovers].sort((a, b) => a.t_hover - b.t_hover)
        if (holds.length >= logs.length) {
          return logs.map((h, k) => {
            const w = holds[k]
            return { ...h, t_hover: w.t0, duration: w.t1 - w.t0, t1: w.t1, log_t: h.t_hover }
          })
        }
        return logs.map((h) => ({ ...h, t1: h.t_hover + h.duration }))
      })()
    : []
  const { takeoffEnd, landingStart } = detectPhases(points)
  return { points, duration, segments, hovers, takeoffEnd, landingStart }
}

/** Position + heading + behavior at mission time t. */
export function sampleAt(playback, t) {
  const duration = playback.duration
  const tt = Math.min(Math.max(Number(t) || 0, 0), duration)
  const pos = positionAt(playback.points, tt)
  const i = nearestIndexByTime(playback.points, tt)
  return {
    t: tt,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    heading: headingAt(playback.points, tt),
    index: i,
  }
}

export function behaviorAt(playback, t) {
  // A bird-avoidance hold is a real pause in the timeline; the static-obstacle
  // decision segments do not know about it, so the replay HUD must report it.
  if (playback.hovers.some((h) => t >= h.t_hover && t <= h.t1)) return 'HOVER'
  const hit = playback.segments.find((s) => t >= s.t0 && t <= s.t1)
  if (!hit) return 'CRUISE'
  // decision HOVER on a low-clearance segment is a recommendation, not a
  // physical hold; the UAV keeps moving there, so call it DETOUR in the HUD.
  return hit.behavior === 'HOVER' ? 'DETOUR' : hit.behavior
}

export function phaseAt(playback, t) {
  if (t < playback.takeoffEnd) return 'TAKEOFF'
  if (t > playback.landingStart) return 'LANDING'
  return ''
}

function overlapsHover(hovers, a, b) {
  return hovers.some((h) => h.t_hover < b + HOVER_VIEW_MARGIN && h.t1 > a - HOVER_VIEW_MARGIN)
}

const MIN_CUE = 2.0
const LANDING_GUARD = 6.0

function hoverWindows(playback, duration) {
  const guard = Math.max(0, duration - LANDING_GUARD)
  return playback.hovers
    .map((h) => ({
      t0: Math.max(0, h.t_hover - HOVER_VIEW_MARGIN),
      t1: Math.min(guard, h.t1 + HOVER_VIEW_MARGIN),
    }))
    .filter((w) => w.t1 > w.t0 + 0.2)
}

function mergeAndTrim(cues) {
  const merged = []
  for (const c of cues) {
    const last = merged[merged.length - 1]
    if (last && last.view === c.view && Math.abs(last.t1 - c.t0) < 1e-6) last.t1 = c.t1
    else merged.push({ ...c })
  }
  // absorb very short middle beats into their neighbour so the director does
  // not cut twice in quick succession
  let changed = true
  while (changed && merged.length > 2) {
    changed = false
    for (let i = 1; i < merged.length - 1; i++) {
      if (merged[i].t1 - merged[i].t0 < MIN_CUE) {
        const prev = merged[i - 1]
        const next = merged[i + 1]
        if (prev.view === next.view) {
          prev.t1 = next.t1
          merged.splice(i, 2)
        } else {
          prev.t1 = merged[i].t1
          merged.splice(i, 1)
        }
        changed = true
        break
      }
    }
  }
  return merged
}

/**
 * Camera cue sheet:
 * - top overview while taking off;
 * - chase for the flying part;
 * - profile in a hover-free window in the middle;
 * - top whenever a bird-avoidance hover is active (best view for drone vs bird);
 * - chase for the final landing (never overridden by a late hover).
 * Contiguous, merged, each middle beat >= MIN_CUE seconds.
 */
export function buildCues(playback) {
  const d = playback.duration
  if (d <= 0) return []
  if (d < 8) return [{ t0: 0, t1: d, view: 'chase' }]

  const opening = Math.min(3.5, d * 0.08)
  const span = Math.max(4, d * PROFILE_SPAN_FRAC)
  let profile = null
  for (const frac of PROFILE_CANDIDATES) {
    const ps = Math.max(opening + 6, d * frac)
    const pe = Math.min(d - 5, ps + span)
    if (pe - ps < 4) continue
    if (overlapsHover(playback.hovers, ps, pe)) continue
    profile = { t0: ps, t1: pe }
    break
  }

  let base
  if (profile) {
    base = [
      { t0: 0, t1: opening, view: 'top' },
      { t0: opening, t1: profile.t0, view: 'chase' },
      { t0: profile.t0, t1: profile.t1, view: 'profile' },
      { t0: profile.t1, t1: d, view: 'chase' },
    ]
  } else {
    base = [
      { t0: 0, t1: opening, view: 'top' },
      { t0: opening, t1: d, view: 'chase' },
    ]
  }

  const hovers = hoverWindows(playback, d)
  if (!hovers.length) return mergeAndTrim(base)

  const bounds = new Set([0, d])
  for (const c of base) {
    bounds.add(c.t0)
    bounds.add(c.t1)
  }
  for (const h of hovers) {
    bounds.add(h.t0)
    bounds.add(h.t1)
  }
  const times = [...bounds].filter((x) => x >= 0 && x <= d).sort((a, b) => a - b)
  const viewAt = (t) => (base.find((c) => t >= c.t0 && t < c.t1) || base[base.length - 1]).view
  const inHover = (t) => hovers.some((h) => t >= h.t0 && t < h.t1)

  const raw = []
  for (let i = 0; i < times.length - 1; i++) {
    const a = times[i]
    const b = times[i + 1]
    if (b - a < 1e-6) continue
    raw.push({ t0: a, t1: b, view: inHover((a + b) / 2) ? 'top' : viewAt((a + b) / 2) })
  }
  return mergeAndTrim(raw)
}

export function cueAt(cues, t) {
  if (!cues.length) return null
  const hit = cues.find((c) => t >= c.t0 && t < c.t1)
  return hit || cues[cues.length - 1]
}

/** Birds visible at time t (spawn_t + constant velocity), matching backend. */
export function birdsAt(result, t) {
  return (result?.birds || [])
    .filter((b) => t >= (b.spawn_t || 0))
    .map((b) => {
      const dt = t - (b.spawn_t || 0)
      return { id: b.id, x: b.x0 + b.vx * dt, y: b.y0 + (b.vy || 0) * dt, z: b.z0 + b.vz * dt }
    })
}