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
  const hovers = (result?.dynamic?.hover_log || [])
    .map((h) => ({
      bird_id: h.bird_id,
      t_hover: Number(h.t_hover),
      duration: Number(h.duration || 0),
    }))
    .filter((h) => Number.isFinite(h.t_hover) && h.duration > 0)
    .map((h) => ({ ...h, t1: h.t_hover + h.duration }))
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