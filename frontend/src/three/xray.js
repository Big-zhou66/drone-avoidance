// Algorithm "X-ray" overlays for the replay / review mode.
//
// Built as one reusable Three.js group so ConsoleView can toggle layers and
// re-use it in both static review and replay:
//   contours / landmarks  — terrain semantics from the scenario
//   rings                 — obstacle footprints + safety rings close to the route
//   field                 — clearance "danger field" at cruise altitude
//   corridor              — safety tube along the trajectory, coloured by clearance
//   pins                  — min-clearance and hover explanation markers
//   search                — sampled expansion order + search-tree edges
//   birds                 — nominal predicted bird tracks + closest-approach pins
//   selection             — dynamic highlight for the selected decision segment
//
// All coordinates are world metres, +Y up.

import * as THREE from 'three'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t

function clearGroup(group) {
  for (const child of [...group.children]) {
    group.remove(child)
    child.traverse?.((o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
        else o.material.dispose()
      }
    })
  }
}

function obstacleClearance(x, y, z, o) {
  const d = Math.hypot(x - o.x, z - o.z)
  const top = o.ground + o.height
  if (y >= o.ground && y <= top) return d - o.radius
  if (y > top) return Math.hypot(Math.max(0, d - o.radius), y - top)
  // below ground: use horizontal to the base
  return d - o.radius
}

// ---------------------------------------------------------------------------
// Terrain contours (marching squares)
// ---------------------------------------------------------------------------
function buildContours(result, terrainAt) {
  const g = new THREE.Group()
  g.name = 'contours'
  const grid = result?.terrain?.heights
  const extent = result?.terrain?.extent || 200
  if (!grid?.length || !grid[0]?.length) return g
  const N = grid.length
  const zN = grid[0].length
  const step = (2 * extent) / (N - 1)
  const pos = []
  const col = []
  const minor = new THREE.Color(0xd6e4ec)
  const major = new THREE.Color(0xf0d9a8)
  const levels = []
  for (let h = 20; h < 280; h += 20) levels.push(h)
  const sample = (ix, iz) => {
    const x = -extent + ix * step
    const z = -extent + iz * step
    const yi = clamp(ix, 0, N - 1)
    const zi = clamp(iz, 0, zN - 1)
    // terrain grid in API: heights[x][z] or heights[z][x]? Console terrainAt uses grid[gi][gj]
    // where gi indexes x and gj indexes z: heights[gi][gj].
    const v = grid[Math.round(yi)]?.[Math.round(zi)] ?? 0
    return { x, z, v }
  }
  for (const level of levels) {
    const c = level % 100 === 0 ? major : minor
    for (let ix = 0; ix < N - 1; ix++) {
      for (let iz = 0; iz < zN - 1; iz++) {
        const a = sample(ix, iz)
        const b = sample(ix + 1, iz)
        const c2 = sample(ix + 1, iz + 1)
        const d = sample(ix, iz + 1)
        const pts = []
        const edge = (p, q) => {
          if ((p.v < level) === (q.v < level)) return
          const t = (level - p.v) / (q.v - p.v || 1e-9)
          pts.push([lerp(p.x, q.x, t), lerp(p.z, q.z, t)])
        }
        edge(a, b); edge(b, c2); edge(c2, d); edge(d, a)
        if (pts.length >= 2) {
          for (let k = 0; k + 1 < pts.length; k += 2) {
            const p = pts[k]
            const q = pts[k + 1]
            const y1 = terrainAt(p[0], p[1]) + 0.35
            const y2 = terrainAt(q[0], q[1]) + 0.35
            pos.push(p[0], y1, p[1], q[0], y2, q[1])
            col.push(c.r, c.g, c.b, c.r, c.g, c.b)
          }
        }
      }
    }
  }
  if (!pos.length) return g
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false,
  })
  const lines = new THREE.LineSegments(geo, mat)
  lines.renderOrder = 4
  g.add(lines)
  return g
}

// ---------------------------------------------------------------------------
// Landmark labels (pass / ridge / forest belt / village / bird lane ...)
// ---------------------------------------------------------------------------
function buildLandmarks(result, terrainAt, makeLabel) {
  const g = new THREE.Group()
  g.name = 'landmarks'
  const marks = result?.scenario?.landmarks || result?.landmarks || []
  const kindColor = {
    pass: '#2a6f97', ridge: '#4a5568', forest: '#2f6b3f', clearing: '#3c7a4a',
    village: '#7a4a2a', nfz: '#a33a3a', bird: '#b04a55', birdlane: '#b04a55', tree: '#6a5a22',
    lane: '#b04a55', search: '#2a6f97', default: '#31566b',
  }
  for (const m of marks) {
    const x = Number(m.x)
    const z = Number(m.z)
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue
    const ground = terrainAt(x, z)
    const color = kindColor[m.kind] || kindColor.default
    const stem = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x, ground + 0.5, z),
      new THREE.Vector3(x, ground + 16, z),
    ])
    const line = new THREE.Line(stem, new THREE.LineBasicMaterial({
      color: new THREE.Color(color), transparent: true, opacity: 0.7, depthTest: false,
    }))
    line.renderOrder = 30
    g.add(line)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.5, 28),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthTest: false }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, ground + 0.9, z)
    ring.renderOrder = 29
    g.add(ring)
    const lb = makeLabel(m.label || '', x, ground + 20, z, color)
    lb.scale.set(22, 5.5, 1)
    g.add(lb)
  }
  return g
}

// ---------------------------------------------------------------------------
// Obstacle footprints + safety rings near the route
// ---------------------------------------------------------------------------
function buildRings(result, explain, terrainAt, threshold) {
  const g = new THREE.Group()
  g.name = 'rings'
  const trees = result?.trees || []
  const buildings = result?.buildings || []
  const ringGeo = new THREE.RingGeometry(0.92, 1.0, 26)
  ringGeo.rotateX(-Math.PI / 2)
  const makeRing = (items, color, radiusFn, yOff = 0.5) => {
    if (!items.length) return null
    const inst = new THREE.InstancedMesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
      items.length,
    )
    const dummy = new THREE.Object3D()
    items.forEach((o, i) => {
      dummy.position.set(o.x, o.y + yOff, o.z)
      dummy.rotation.set(0, 0, 0)
      const r = radiusFn(o)
      dummy.scale.set(r, 1, r)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
    })
    inst.instanceMatrix.needsUpdate = true
    inst.renderOrder = 5
    return inst
  }
  const toObjs = (arr, kind) => arr.map((t, index) => ({
    x: +t[0], z: +t[1], ground: +t[2], radius: +t[3], height: +t[4], index, kind,
  }))
  const treeObjs = toObjs(trees, 'TREE')
  const bldObjs = toObjs(buildings, 'BUILDING')
  // Footprints for every obstacle (ground rings).
  const foot = [
    ...treeObjs.map((o) => ({ ...o, y: o.ground, rad: Math.max(0.6, o.radius) })),
    ...bldObjs.map((o) => ({ ...o, y: o.ground, rad: Math.max(0.8, o.radius) })),
  ]
  const footMesh = makeRing(foot, 0x6b8a5f, (o) => o.rad, 0.6)
  if (footMesh) g.add(footMesh)
  // Safety rings only for obstacles that actually constrain the route.
  const near = new Set()
  const addKey = (kind, index) => {
    // clearance.profile can be nearest to an NFZ (kind:'NFZ'); those are not in
    // tree/building arrays and must not be mistaken for a building index.
    if ((kind === 'TREE' || kind === 'BUILDING') && Number.isFinite(index)) near.add(`${kind}:${index}`)
  }
  for (const p of explain?.clearance?.profile || []) addKey(p.kind, p.index)
  for (const seg of explain?.segments || []) {
    for (const o of seg.relatedObstacles || []) if (o?.kind) addKey(o.kind, o.index)
    if (seg.obstacle?.kind) addKey(seg.obstacle.kind, seg.obstacle.index)
  }
  const safetyItems = []
  for (const key of near) {
    const [kind, idx] = key.split(':')
    const o = (kind === 'TREE' ? treeObjs : bldObjs)[Number(idx)]
    if (!o) continue
    safetyItems.push({ ...o, y: o.ground, rad: o.radius + threshold })
  }
  if (safetyItems.length) {
    const safetyMesh = makeRing(
      safetyItems,
      0x0b9b93,
      (o) => o.rad,
      0.75,
    )
    if (safetyMesh) {
      safetyMesh.material.opacity = 0.55
      g.add(safetyMesh)
    }
  }
  return g
}

// ---------------------------------------------------------------------------
// Danger / clearance field at cruise altitude
// ---------------------------------------------------------------------------
function buildField(result, explain, terrainAt, threshold) {
  const g = new THREE.Group()
  g.name = 'field'
  const extent = result?.terrain?.extent || 200
  const trees = result?.trees || []
  const buildings = result?.buildings || []
  const nfz = result?.nfz || []
  const agl = Number(result?.params?.agl ?? explain?.agl ?? 12) || 12
  const N = 48
  const objs = []
  for (const t of trees) objs.push({ x: t[0], z: t[1], ground: t[2], radius: t[3], height: t[4] })
  for (const b of buildings) objs.push({ x: b[0], z: b[1], ground: b[2], radius: b[3], height: b[4] })
  const hAt = (x, z) => terrainAt(x, z)
  const pos = []
  const col = []
  const idx = []
  const colorAt = (x, z) => {
    const terrain = hAt(x, z)
    const y = terrain + agl
    let minC = Infinity
    for (const o of objs) {
      const c = obstacleClearance(x, y, z, o)
      if (c < minC) minC = c
    }
    let nfzInside = false
    for (const n of nfz) {
      if (Math.hypot(x - n[0], z - n[1]) < n[2]) { nfzInside = true; break }
    }
    // terrain clearance at cruise altitude is approximately agl; steep walls
    // are already excluded by the field altitude not following the slope, so
    // keep the colour based on obstacle/NFZ clearance.
    const t = clamp((minC - threshold) / 10, 0, 1)
    let r, gg, b
    if (nfzInside || minC < threshold) { r = 0.86; gg = 0.24; b = 0.22 }
    else if (t < 0.45) { r = 0.92; gg = 0.68; b = 0.26 }
    else { r = 0.18; gg = 0.66; b = 0.5 }
    return [r, gg, b]
  }
  for (let ix = 0; ix < N; ix++) {
    for (let iz = 0; iz < N; iz++) {
      const x = -extent + (2 * extent * ix) / (N - 1)
      const z = -extent + (2 * extent * iz) / (N - 1)
      pos.push(x, hAt(x, z) + 0.85, z)
      const c = colorAt(x, z)
      col.push(c[0], c[1], c[2])
    }
  }
  for (let ix = 0; ix < N - 1; ix++) {
    for (let iz = 0; iz < N - 1; iz++) {
      const a = ix * N + iz
      const b = (ix + 1) * N + iz
      const c = (ix + 1) * N + iz + 1
      const d = ix * N + iz + 1
      idx.push(a, b, c, a, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 3
  g.add(mesh)
  return g
}

// ---------------------------------------------------------------------------
// Safety corridor tube coloured by clearance
// ---------------------------------------------------------------------------
function buildCorridor(result, explain, terrainAt, threshold) {
  const g = new THREE.Group()
  g.name = 'corridor'
  const tl = result?.timeline || []
  if (tl.length < 2) return g
  const profile = explain?.clearance?.profile || []
  const clearanceAt = (t) => {
    if (!profile.length) return null
    let lo = 0
    let hi = profile.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (profile[mid].t < t) lo = mid + 1
      else hi = mid
    }
    const a = profile[Math.max(0, lo - 1)]
    const b = profile[lo]
    if (!a || !b) return a?.clearance ?? b?.clearance ?? null
    const span = b.t - a.t
    const f = span > 1e-6 ? clamp((t - a.t) / span, 0, 1) : 0
    return lerp(a.clearance, b.clearance, f)
  }
  // downsample to ~1.2 s so the tube stays light
  const pts = []
  for (let i = 0; i < tl.length; i++) {
    if (i === 0 || i === tl.length - 1 || i % 2 === 0) pts.push(tl[i])
  }
  const R = Math.max(2, threshold)
  const radial = 6
  const pos = []
  const col = []
  const idx = []
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let tx = next[0] - prev[0]
    let ty = next[1] - prev[1]
    let tz = next[2] - prev[2]
    const tn = Math.hypot(tx, ty, tz) || 1
    tx /= tn; ty /= tn; tz /= tn
    // basis perpendicular to tangent
    const up = Math.abs(ty) > 0.9 ? [1, 0, 0] : [0, 1, 0]
    let ux = ty * up[2] - tz * up[1]
    let uy = tz * up[0] - tx * up[2]
    let uz = tx * up[1] - ty * up[0]
    const un = Math.hypot(ux, uy, uz) || 1
    ux /= un; uy /= un; uz /= un
    const vx = ty * uz - tz * uy
    const vy = tz * ux - tx * uz
    const vz = tx * uy - ty * ux
    const c = clearanceAt(p[3])
    let cc
    if (c == null) cc = [0.25, 0.7, 0.65]
    else if (c < threshold) cc = [0.9, 0.25, 0.22]
    else if (c < threshold + 4.5) cc = [0.93, 0.68, 0.24]
    else cc = [0.16, 0.72, 0.62]
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      pos.push(
        p[0] + (ux * ca + vx * sa) * R,
        p[1] + (uy * ca + vy * sa) * R,
        p[2] + (uz * ca + vz * sa) * R,
      )
      col.push(cc[0], cc[1], cc[2])
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const a = i * radial + k
      const b = i * radial + ((k + 1) % radial)
      const c = (i + 1) * radial + k
      const d = (i + 1) * radial + ((k + 1) % radial)
      idx.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 6
  g.add(mesh)
  return g
}

// ---------------------------------------------------------------------------
// Pins + labels: min clearance / hover explanation
// ---------------------------------------------------------------------------
function buildPins(result, explain, terrainAt, makeLabel) {
  const g = new THREE.Group()
  g.name = 'pins'
  const addPin = (x, y, z, color, label, labelY = 7, scale = 22) => {
    const stem = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(x, y + labelY - 1.2, z),
    ])
    const line = new THREE.Line(stem, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.85 }))
    line.renderOrder = 31
    g.add(line)
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 12, 10),
      new THREE.MeshBasicMaterial({ color, depthTest: false }),
    )
    dot.position.set(x, y, z)
    dot.renderOrder = 32
    g.add(dot)
    if (label) {
      const lb = makeLabel(label, x, y + labelY, z, '#223c4c')
      lb.scale.set(scale, scale * 0.25, 1)
      g.add(lb)
    }
  }
  const min = explain?.clearance
  if (min && min.minAt && Number.isFinite(min.min)) {
    const text = `最小净空 ${min.min.toFixed(2)} m`
    addPin(min.minAt.x, min.minAt.y, min.minAt.z, 0x0b9b93, text, 8, 24)
  }
  // Hover waits are shown by the event strip, why-card and the idle drone on the
  // route; extra hover pins only stacked labels in the narrow corridor.
  return g
}

// ---------------------------------------------------------------------------
// Search samples + tree edges
// ---------------------------------------------------------------------------
function buildSearchLayer(result, terrainAt, resultPlanner) {
  const g = new THREE.Group()
  g.name = 'search'
  const search = result?.search || {}
  const order = search.order || []
  const trace = search.trace || []
  const is3d = search.mode === '3d' || (order[0]?.length === 3 && search.mode !== '2.5d')
  if (order.length) {
    const pos = new Float32Array(order.length * 3)
    const col = new Float32Array(order.length * 3)
    const c0 = new THREE.Color(0x2f6fb5)
    const c1 = new THREE.Color(0xf0b42c)
    const c2 = new THREE.Color(0xe0604a)
    const tmp = new THREE.Color()
    for (let i = 0; i < order.length; i++) {
      const p = order[i]
      const f = i / Math.max(1, order.length - 1)
      if (is3d && p.length >= 3) {
        pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2]
      } else {
        pos[i * 3] = p[0]; pos[i * 3 + 1] = terrainAt(p[0], p[1]) + 1.6; pos[i * 3 + 2] = p[1]
      }
      if (f < 0.55) tmp.copy(c0).lerp(c1, f / 0.55)
      else tmp.copy(c1).lerp(c2, (f - 0.55) / 0.45)
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const mat = new THREE.PointsMaterial({
      // constant screen-space dots: world-sized points become giant squares in
      // the close chase camera. 4 px reads as a sample cloud in overview too.
      size: 4, vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false, sizeAttenuation: false,
    })
    const pts = new THREE.Points(geo, mat)
    pts.renderOrder = 7
    g.add(pts)
  }
  if (trace.length) {
    const seg = []
    for (const t of trace) {
      if (!Array.isArray(t) || t.length < 6) continue
      seg.push(t[0], t[1], t[2], t[3], t[4], t[5])
    }
    if (seg.length) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3))
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        color: 0x6d8a9c, transparent: true, opacity: 0.28, depthWrite: false,
      }))
      lines.renderOrder = 5
      g.add(lines)
    }
  }
  return g
}

// ---------------------------------------------------------------------------
// Nominal bird prediction tracks + closest-approach pins
// ---------------------------------------------------------------------------
function buildBirdsPrediction(result, terrainAt, makeLabel) {
  const g = new THREE.Group()
  g.name = 'birds'
  const birds = result?.birds || []
  const tl = result?.timeline || []
  if (!birds.length || !tl.length) return g
  const duration = tl[tl.length - 1][3]
  const color = 0xd9883a
  const sampleDrone = (t) => {
    if (t <= tl[0][3]) return tl[0]
    for (let i = 1; i < tl.length; i++) {
      if (tl[i][3] >= t) {
        const a = tl[i - 1]
        const b = tl[i]
        const f = b[3] > a[3] ? (t - a[3]) / (b[3] - a[3]) : 0
        return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f), t]
      }
    }
    return tl[tl.length - 1]
  }
  for (const b of birds) {
    const t0 = Number(b.spawn_t) || 0
    if (t0 >= duration) continue
    const P0 = [b.x0, b.y0, b.z0]
    const P1 = [b.x0 + (b.vx || 0) * (duration - t0), b.y0 + (b.vy || 0) * (duration - t0), b.z0 + (b.vz || 0) * (duration - t0)]
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(...P0),
      new THREE.Vector3(...P1),
    ])
    const line = new THREE.Line(geo, new THREE.LineDashedMaterial({
      color, dashSize: 5, gapSize: 3.5, transparent: true, opacity: 0.55, depthWrite: false,
    }))
    line.computeLineDistances()
    line.renderOrder = 23
    g.add(line)
    // closest nominal approach with the UAV
    let best = { d: Infinity }
    for (let t = Math.max(0, t0); t <= duration; t += 0.25) {
      const bx = b.x0 + (b.vx || 0) * (t - t0)
      const by = b.y0 + (b.vy || 0) * (t - t0)
      const bz = b.z0 + (b.vz || 0) * (t - t0)
      const u = sampleDrone(t)
      const d = Math.hypot(bx - u[0], by - u[1], bz - u[2])
      if (d < best.d) best = { d, t, x: bx, y: by, z: bz }
    }
    // Only the genuinely close nominal passes get a sphere + label; the rest keep
// their dashed prediction line so the corridor labels do not stack up.
    if (best.d < 12) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(1.6, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xd95f6b, depthTest: false }),
      )
      m.position.set(best.x, best.y, best.z)
      m.renderOrder = 31
      g.add(m)
      const lb = makeLabel(`鸟#${b.id} 最近 ${best.d.toFixed(1)} m`, best.x, best.y + 6, best.z, '#8a3b2a')
      lb.scale.set(24, 6, 1)
      g.add(lb)
    }
  }
  return g
}

// ---------------------------------------------------------------------------
// Public controller
// ---------------------------------------------------------------------------
export function createXrayLayers({ result, explain, terrainAt, makeLabel, safetyThreshold = 5.5, scene }) {
  const root = new THREE.Group()
  root.name = 'xray-layers'
  const groups = {
    contours: buildContours(result, terrainAt),
    landmarks: buildLandmarks(result, terrainAt, makeLabel),
    rings: buildRings(result, explain, terrainAt, safetyThreshold),
    field: buildField(result, explain, terrainAt, safetyThreshold),
    corridor: buildCorridor(result, explain, terrainAt, safetyThreshold),
    pins: buildPins(result, explain, terrainAt, makeLabel),
    search: buildSearchLayer(result, terrainAt),
    birds: buildBirdsPrediction(result, terrainAt, makeLabel),
    selection: new THREE.Group(),
  }
  groups.selection.name = 'selection'
  groups.selection.renderOrder = 40
  for (const g of Object.values(groups)) root.add(g)
  scene?.add(root)

  function setLayer(name, visible) {
    const g = groups[name]
    if (g) g.visible = !!visible
    if (name === 'contours' || name === 'landmarks' || name === 'rings' || name === 'field' || name === 'corridor' || name === 'pins' || name === 'search' || name === 'birds' || name === 'selection') {
      // handled above
    }
  }
  function setAllVisible(visible) {
    for (const k of Object.keys(groups)) setLayer(k, visible)
  }
  function setSelectedSegment(i) {
    clearGroup(groups.selection)
    const seg = explain?.segments?.[Number(i)]
    if (!seg) return
    const at = seg.minAt || null
    const obs = seg.obstacle || seg.relatedObstacles?.[0] || null
    if (obs && Number.isFinite(obs.x) && Number.isFinite(obs.z)) {
      const gy = Number.isFinite(obs.ground) ? obs.ground : terrainAt(obs.x, obs.z)
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(1, obs.radius + 0.8), Math.max(1.6, obs.radius + 2.4), 40),
        new THREE.MeshBasicMaterial({ color: 0xffc24a, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.set(obs.x, gy + 1.2, obs.z)
      ring.renderOrder = 38
      groups.selection.add(ring)
      const top = gy + (Number(obs.height) || 20)
      const targetY = Math.min(top, at ? at.y : top)
      const pts = at
        ? [new THREE.Vector3(at.x, at.y, at.z), new THREE.Vector3(obs.x, targetY, obs.z)]
        : [new THREE.Vector3(obs.x, gy, obs.z), new THREE.Vector3(obs.x, top, obs.z)]
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineDashedMaterial({ color: 0xffc24a, dashSize: 3.5, gapSize: 2.5, depthTest: false, transparent: true, opacity: 0.95 }),
      )
      line.computeLineDistances()
      line.renderOrder = 39
      groups.selection.add(line)
      if (at) {
        const lb = makeLabel(`净空 ${Number(seg.minClearance ?? obs.clearance ?? 0).toFixed(2)} m`, (at.x + obs.x) / 2, (at.y + targetY) / 2 + 4, (at.z + obs.z) / 2, '#7a5410')
        lb.scale.set(22, 5.5, 1)
        groups.selection.add(lb)
      }
    } else if (at) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(2.2, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffc24a, depthTest: false }),
      )
      dot.position.set(at.x, at.y, at.z)
      dot.renderOrder = 38
      groups.selection.add(dot)
      const lb = makeLabel(seg.title || seg.behaviorLabel || '决策段', at.x, at.y + 7, at.z, '#7a5410')
      lb.scale.set(22, 5.5, 1)
      groups.selection.add(lb)
    }
  }
  function dispose() {
    scene?.remove(root)
    clearGroup(root)
  }

  return {
    root,
    groups,
    setLayer,
    setAllVisible,
    setSelectedSegment,
    dispose,
  }
}