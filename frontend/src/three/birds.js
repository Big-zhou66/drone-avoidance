// Realistic procedural birds for the replay demo.
//
// Four alpine species variants (buzzard, golden eagle, kestrel, raven) built
// from layered feather cards + solid bodies. Local frame: +Z is the flight
// direction (head/beak forward), +X is the bird's right wing, +Y up. Wingspan
// is about 1.8-2.2 m in local units (the replay applies a slight per-bird
// scale) with real raptor proportions: broad inner wing, fingered primaries,
// dark wingtips, fanned tail, tucked talons and a hooked beak.
//
// Returned rig (keeps the original {group, wingL, wingR} contract):
//   { group, wingL, wingR, wingL2, wingR2, tail, head, variant }
// wingL/wingR pivot at the shoulder; wingL2/wingR2 are the outer wing panels
// (children of wingL/wingR). ConsoleView drives flap/glide, banking, pitch and
// tail/head motion. Geometry and materials are cached per variant; one bird
// is ~9 meshes, so 4-20 birds stay cheap.

import * as THREE from 'three'

const DEG = Math.PI / 180
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

function col(hex) {
  const c = new THREE.Color(hex)
  return [c.r, c.g, c.b]
}

const PALETTES = [
  {
    name: 'buzzard',
    body: '#6c5038', belly: '#b49b7b', back: '#523c2b',
    wing: '#5b4331', wingDark: '#211810', covert: '#8a6a48',
    head: '#5d4735', nape: '#7c5f43',
    tail: '#634832', tailTip: '#1f1711',
    beak: '#d9b45a', beakTip: '#3b2f17', eye: '#0a0907', legs: '#c9a24a',
  },
  {
    name: 'golden-eagle',
    body: '#3c2b1c', belly: '#5a4128', back: '#2b2015',
    wing: '#34261a', wingDark: '#171009', covert: '#5d462b',
    head: '#b58a45', nape: '#c39b55',
    tail: '#3a2b1d', tailTip: '#120d08',
    beak: '#e2c26b', beakTip: '#3d331c', eye: '#0a0907', legs: '#d8b35c',
  },
  {
    name: 'kestrel',
    body: '#9a5a30', belly: '#d9c39f', back: '#7e4a2b',
    wing: '#59616b', wingDark: '#20242a', covert: '#b06c38',
    head: '#5b636d', nape: '#b77a45',
    tail: '#9c5a2e', tailTip: '#1b1d21',
    beak: '#d8b65a', beakTip: '#2c2a22', eye: '#0c0b09', legs: '#d2ac52',
  },
  {
    name: 'raven',
    body: '#15171c', belly: '#1d2027', back: '#0d0f13',
    wing: '#111318', wingDark: '#050608', covert: '#252a35',
    head: '#16181d', nape: '#1c1f26',
    tail: '#13151a', tailTip: '#050608',
    beak: '#181a1f', beakTip: '#07080a', eye: '#050505', legs: '#1e1c19',
  },
]

// Proportions in metres (local units). Shoulder x + innerSpan + outerSpan = half span.
const SHAPES = [
  { shoulder: 0.12, innerSpan: 0.40, outerSpan: 0.50, innerRootChord: 0.35, innerTipChord: 0.29, outerRootChord: 0.29, outerTipChord: 0.12, trailLen: 0.24, primaryLen: 0.27, fingers: 5, tailLen: 0.35, tailSpread: 0.19, bodyLen: 0.80, headScale: 1.0, beakLen: 0.15 },
  { shoulder: 0.13, innerSpan: 0.42, outerSpan: 0.54, innerRootChord: 0.37, innerTipChord: 0.31, outerRootChord: 0.31, outerTipChord: 0.14, trailLen: 0.26, primaryLen: 0.32, fingers: 6, tailLen: 0.38, tailSpread: 0.20, bodyLen: 0.86, headScale: 1.05, beakLen: 0.18 },
  { shoulder: 0.11, innerSpan: 0.35, outerSpan: 0.44, innerRootChord: 0.28, innerTipChord: 0.24, outerRootChord: 0.24, outerTipChord: 0.09, trailLen: 0.19, primaryLen: 0.22, fingers: 4, tailLen: 0.32, tailSpread: 0.15, bodyLen: 0.70, headScale: 0.93, beakLen: 0.12 },
  { shoulder: 0.11, innerSpan: 0.36, outerSpan: 0.46, innerRootChord: 0.30, innerTipChord: 0.25, outerRootChord: 0.25, outerTipChord: 0.10, trailLen: 0.20, primaryLen: 0.21, fingers: 4, tailLen: 0.36, tailSpread: 0.17, bodyLen: 0.78, headScale: 0.98, beakLen: 0.15 },
]

class GeoBuilder {
  constructor() {
    this.pos = []
    this.col = []
    this.idx = []
    this.n = 0
  }
  vert(x, y, z, c) {
    this.pos.push(x, y, z)
    this.col.push(c[0], c[1], c[2])
    return this.n++
  }
  tri(a, b, c) {
    this.idx.push(a, b, c)
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d)
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    g.computeVertexNormals()
    return g
  }
}

function mirrorX(geo) {
  const g = geo.clone()
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i))
  const idx = g.index
  if (idx) {
    const a = idx.array
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i + 1]
      a[i + 1] = a[i + 2]
      a[i + 2] = t
    }
    idx.needsUpdate = true
  }
  g.computeVertexNormals()
  return g
}

// A single feather card from root to tip: 3 tapered quads with a slight droop
// and a colour gradient from coverts to dark tip. Direction is normalized in
// the wing plane (x/z); `width` is the widest chord of the feather.
function addFeather(b, x0, y0, z0, dx, dz, len, width, droop, cRoot, cMid, cTip, lift = 0) {
  const dl = Math.hypot(dx, dz) || 1
  const ux = dx / dl
  const uz = dz / dl
  const sx = -uz
  const sz = ux
  const stops = [
    { t: 0.0, w: width * 0.62, y: 0, c: cRoot },
    { t: 0.34, w: width * 1.0, y: droop * 0.35 + lift * 0.5, c: mix(cRoot, cMid, 0.65) },
    { t: 0.72, w: width * 0.86, y: droop * 0.72 + lift, c: cMid },
    { t: 1.0, w: width * 0.2, y: droop + lift, c: cTip },
  ]
  const L = []
  const R = []
  for (let s = 0; s < stops.length; s++) {
    const st = stops[s]
    const cx = x0 + ux * len * st.t
    const cz = z0 + uz * len * st.t
    const cy = y0 + st.y
    L.push(b.vert(cx - sx * st.w * 0.5, cy, cz - sz * st.w * 0.5, st.c))
    R.push(b.vert(cx + sx * st.w * 0.5, cy, cz + sz * st.w * 0.5, st.c))
  }
  for (let s = 0; s < stops.length - 1; s++) {
    b.quad(R[s], L[s], L[s + 1], R[s + 1])
  }
}

function wingBaseColor(P, u, k) {
  const cover = col(P.covert)
  const wing = col(P.wing)
  const dark = col(P.wingDark)
  let c = mix(cover, wing, clamp01(k * 0.9 + u * 0.25))
  c = mix(c, dark, clamp01((k - 0.55) * 0.9 + u * 0.22))
  return c
}

function buildWingSegment(variant, outer) {
  const P = PALETTES[variant]
  const SH = SHAPES[variant]
  const S = outer ? SH.outerSpan : SH.innerSpan
  const rootC = outer ? SH.outerRootChord : SH.innerRootChord
  const tipC = outer ? SH.outerTipChord : SH.innerTipChord
  const b = new GeoBuilder()
  const cWing = col(P.wing)
  const cDark = col(P.wingDark)
  const cCover = col(P.covert)
  const cTrail = col(P.body)

  const zLead = (u) => 0.1 + 0.07 * Math.sin(u * Math.PI * 0.85) - (outer ? 0.02 : 0)
  const chord = (u) => (rootC + (tipC - rootC) * u) * (1 + 0.1 * Math.sin(u * Math.PI))
  const yBase = (u) => 0.02 * Math.sin(u * Math.PI * 0.9)

  // Base membrane: a curved, cambered wing surface with a colour gradient
  // from the pale leading-edge coverts to the dark trailing edge.
  const rows = 6
  const cols = 2
  const grid = []
  for (let r = 0; r < rows; r++) {
    const u = r / (rows - 1)
    grid.push([])
    for (let k = 0; k < cols; k++) {
      const x = u * S
      const z = zLead(u) - k * chord(u)
      const y = yBase(u) + 0.014 * Math.sin(k * Math.PI) - 0.006 * k
      grid[r].push(b.vert(x, y, z, wingBaseColor(P, u, k)))
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let k = 0; k < cols - 1; k++) {
      b.quad(grid[r][k], grid[r + 1][k], grid[r + 1][k + 1], grid[r][k + 1])
    }
  }

  // Covert feathers layered over the base near the leading edge.
  const coverts = outer ? 3 : 3
  for (let j = 0; j < coverts; j++) {
    const u = 0.16 + (j / Math.max(1, coverts - 1)) * 0.7
    const x0 = u * S
    const z0 = zLead(u) - chord(u) * 0.24
    const c0 = mix(cCover, cWing, 0.25 + 0.25 * u)
    addFeather(b, x0, yBase(u) + 0.02, z0, 0.42 + 0.25 * u, -0.9, (outer ? 0.16 : 0.18) + 0.05 * u, 0.085, -0.006, c0, mix(cWing, cCover, 0.25), mix(cWing, cDark, 0.35), 0.008)
  }

  // Trailing flight feathers: long, overlapped, dark-tipped.
  const trailCount = outer ? 5 : 4
  for (let j = 0; j < trailCount; j++) {
    const u = 0.1 + (j / (trailCount - 1)) * 0.84
    const x0 = u * S
    const z0 = zLead(u) - chord(u) * 0.94
    const len = SH.trailLen * (0.82 + 0.34 * u)
    const c0 = mix(cCover, cWing, 0.55)
    addFeather(
      b, x0, yBase(u) - 0.008, z0,
      0.28 + 0.34 * u, -1,
      len, 0.082 + 0.018 * (1 - u), -0.014,
      c0, mix(cWing, cTrail, 0.35), cDark, 0,
    )
  }

  // Fingered primaries at the outer wingtip: the classic raptor silhouette.
  if (outer) {
    const fingers = SH.fingers
    for (let j = 0; j < fingers; j++) {
      const k = j / Math.max(1, fingers - 1)
      const u = 0.6 + 0.38 * k
      const x0 = u * S
      const z0 = zLead(u) - chord(u) * (0.72 - 0.16 * k)
      const len = SH.primaryLen * (0.82 + 0.36 * k)
      const ang = (52 - 30 * k) * DEG
      addFeather(
        b, x0, yBase(u) - 0.004, z0,
        Math.cos(ang), -Math.sin(ang) - 0.25,
        len, 0.075 - 0.015 * k, -0.018,
        mix(cWing, cCover, 0.3), mix(cWing, cDark, 0.55), cDark, 0.004,
      )
    }
  }

  return b.build()
}

function buildBodyGeometry(variant) {
  const P = PALETTES[variant]
  const SH = SHAPES[variant]
  const geo = new THREE.SphereGeometry(1, 18, 12)
  geo.scale(0.155, 0.132, SH.bodyLen * 0.5)
  geo.translate(0, 0.015, -0.03)
  const p = geo.attributes.position
  const colors = new Float32Array(p.count * 3)
  const cBody = col(P.body)
  const cBelly = col(P.belly)
  const cBack = col(P.back)
  const cWing = col(P.wing)
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const z = p.getZ(i)
    let c = cBody
    // belly / breast lightening underneath and toward the front
    const under = clamp01((0.015 - y) / 0.15)
    c = mix(c, cBelly, Math.pow(under, 0.8) * 0.85)
    // darker mantle on the back
    const top = clamp01((y - 0.03) / 0.1)
    c = mix(c, cBack, top * 0.55)
    // slightly warmer shoulder toward the wings
    c = mix(c, cWing, clamp01((Math.abs(p.getX(i)) - 0.08) / 0.09) * 0.35)
    if (z > 0.25) c = mix(c, cBelly, clamp01((z - 0.25) / 0.14) * 0.35)
    colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2]
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

function buildHeadGeometry(variant) {
  const P = PALETTES[variant]
  const SH = SHAPES[variant]
  const geo = new THREE.SphereGeometry(1, 14, 10)
  geo.scale(0.105 * SH.headScale, 0.098 * SH.headScale, 0.118 * SH.headScale)
  geo.translate(0, 0.012, 0.02)
  const p = geo.attributes.position
  const colors = new Float32Array(p.count * 3)
  const cHead = col(P.head)
  const cNape = col(P.nape)
  const cBelly = col(P.belly)
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const z = p.getZ(i)
    let c = cHead
    // pale throat under the beak, golden/rufous nape at the back of the head
    c = mix(c, cBelly, clamp01((0.005 - y) / 0.08) * 0.55)
    c = mix(c, cNape, clamp01((0.03 - z) / 0.1) * 0.8)
    colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2]
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

// Beak + eyes in head-local coordinates.
function buildFaceGeometry(variant) {
  const P = PALETTES[variant]
  const SH = SHAPES[variant]
  const b = new GeoBuilder()
  const cBeak = col(P.beak)
  const cTip = col(P.beakTip)
  const cEye = col(P.eye)
  const L = SH.beakLen
  // hooked upper mandible: base ring -> mid ring -> hooked tip
  const rings = [
    { z: 0.095, y: 0.0, r: 0.044 * SH.headScale, c: cBeak },
    { z: 0.095 + L * 0.55, y: -0.006, r: 0.032 * SH.headScale, c: mix(cBeak, cTip, 0.25) },
    { z: 0.095 + L * 0.86, y: -0.018, r: 0.018 * SH.headScale, c: mix(cBeak, cTip, 0.55) },
  ]
  const sides = 8
  const ringVerts = []
  for (const r of rings) {
    const arr = []
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2
      arr.push(b.vert(Math.cos(a) * r.r, r.y + Math.sin(a) * r.r * 0.82, r.z, r.c))
    }
    ringVerts.push(arr)
  }
  for (let r = 0; r < ringVerts.length - 1; r++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides
      b.quad(ringVerts[r][s], ringVerts[r][s2], ringVerts[r + 1][s2], ringVerts[r + 1][s])
    }
  }
  const tip = b.vert(0, -0.036, 0.095 + L * 1.0, cTip)
  for (let s = 0; s < sides; s++) {
    const s2 = (s + 1) % sides
    b.tri(ringVerts[ringVerts.length - 1][s], ringVerts[ringVerts.length - 1][s2], tip)
  }
  // eyes: small dark spheres set on the sides of the head
  for (const sx of [-1, 1]) {
    const ex = sx * 0.066 * SH.headScale
    const ey = 0.048
    const ez = 0.088
    const er = 0.019
    const cy = ey
    const ring = []
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2
      ring.push(b.vert(ex + sx * 0.004, cy + Math.sin(a) * er, ez + Math.cos(a) * er, cEye))
    }
    const front = b.vert(ex + sx * 0.018, cy, ez, cEye)
    const backC = b.vert(ex - sx * 0.012, cy, ez, cEye)
    for (let s = 0; s < 6; s++) {
      const s2 = (s + 1) % 6
      b.tri(front, ring[s], ring[s2])
      b.tri(backC, ring[s2], ring[s])
    }
  }
  return b.build()
}

function buildTailGeometry(variant) {
  const P = PALETTES[variant]
  const SH = SHAPES[variant]
  const b = new GeoBuilder()
  const cTail = col(P.tail)
  const cTip = col(P.tailTip)
  const cBand = col(P.back)
  const n = 7
  for (let j = 0; j < n; j++) {
    const k = j / (n - 1) - 0.5
    const ang = k * 0.62
    const dx = Math.sin(ang) * 0.9
    const dz = -Math.cos(ang)
    const len = SH.tailLen * (1 - 0.16 * Math.abs(k))
    const x0 = k * 0.035
    const z0 = 0.02
    addFeather(
      b, x0, 0.005, z0,
      dx, dz,
      len, 0.085 - 0.015 * Math.abs(k), -0.012,
      cTail, cBand, cTip, 0,
    )
  }
  return b.build()
}

function buildLegsGeometry(variant) {
  const P = PALETTES[variant]
  const b = new GeoBuilder()
  const cLeg = col(P.legs)
  const cTip = col(P.beakTip)
  for (const sx of [-1, 1]) {
    // tucked leg: short feathered thigh + dark talon tips folded backwards
    const x0 = sx * 0.055
    const y0 = -0.085
    const z0 = -0.03
    const r0 = 0.026
    const r1 = 0.012
    const ringA = []
    const ringB = []
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2
      ringA.push(b.vert(x0 + Math.cos(a) * r0, y0 + Math.sin(a) * r0, z0, cLeg))
      ringB.push(b.vert(x0 + sx * 0.008 + Math.cos(a) * r1, y0 - 0.07 + Math.sin(a) * r1, z0 - 0.1, cLeg))
    }
    for (let s = 0; s < 6; s++) {
      const s2 = (s + 1) % 6
      b.quad(ringA[s], ringA[s2], ringB[s2], ringB[s])
    }
    const tip = b.vert(x0 + sx * 0.01, y0 - 0.115, z0 - 0.155, cTip)
    for (let s = 0; s < 6; s++) {
      const s2 = (s + 1) % 6
      b.tri(ringB[s], ringB[s2], tip)
    }
  }
  return b.build()
}

const CACHE = new Map()

function variantMaterials(variant) {
  const P = PALETTES[variant]
  return {
    feathers: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    details: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.18,
      side: THREE.DoubleSide,
    }),
    _palette: P,
  }
}

function variantAssets(variant) {
  const idx = ((Number(variant) % PALETTES.length) + PALETTES.length) % PALETTES.length
  if (CACHE.has(idx)) return CACHE.get(idx)
  const mats = variantMaterials(idx)
  const innerR = buildWingSegment(idx, false)
  const outerR = buildWingSegment(idx, true)
  const assets = {
    idx,
    name: PALETTES[idx].name,
    mats,
    body: buildBodyGeometry(idx),
    head: buildHeadGeometry(idx),
    face: buildFaceGeometry(idx),
    tail: buildTailGeometry(idx),
    legs: buildLegsGeometry(idx),
    wingInnerR: innerR,
    wingInnerL: mirrorX(innerR),
    wingOuterR: outerR,
    wingOuterL: mirrorX(outerR),
  }
  CACHE.set(idx, assets)
  return assets
}

function resolveVariant(opts) {
  const v = opts?.variant
  if (typeof v === 'number' && Number.isFinite(v)) return ((v % PALETTES.length) + PALETTES.length) % PALETTES.length
  if (typeof v === 'string') {
    const i = PALETTES.findIndex((p) => p.name === v || p.name === v.toLowerCase())
    if (i >= 0) return i
  }
  return 0
}

export function makeBird(opts = {}) {
  const variant = resolveVariant(opts)
  const A = variantAssets(variant)
  const SH = SHAPES[variant]
  const group = new THREE.Group()
  group.name = 'bird-' + A.name
  group.rotation.order = 'YXZ'

  const add = (mesh, parent = group, cast = true) => {
    mesh.castShadow = cast
    mesh.receiveShadow = false
    parent.add(mesh)
    return mesh
  }

  add(new THREE.Mesh(A.body, A.mats.feathers))
  add(new THREE.Mesh(A.legs, A.mats.details), group, false)
  const tail = add(new THREE.Mesh(A.tail, A.mats.feathers))
  tail.position.set(0, 0.012, -0.27)

  // Head group (minor pitch motion from the replay controller) with face.
  const head = new THREE.Group()
  head.position.set(0, 0.055, SH.bodyLen * 0.5 - 0.01)
  add(new THREE.Mesh(A.head, A.mats.feathers), head)
  add(new THREE.Mesh(A.face, A.mats.details), head, false)
  group.add(head)

  // Wings: shoulder -> inner panel -> outer panel (elbow). The outer panel
  // pivots inside the whole-wing group so the replay can lag the primaries.
  const sx = SH.shoulder
  const wingL = new THREE.Group()
  wingL.position.set(-sx, 0.065, 0.02)
  const wingR = new THREE.Group()
  wingR.position.set(sx, 0.065, 0.02)
  const wingL2 = new THREE.Group()
  wingL2.position.set(-SH.innerSpan, 0, 0)
  const wingR2 = new THREE.Group()
  wingR2.position.set(SH.innerSpan, 0, 0)

  wingL.add(new THREE.Mesh(A.wingInnerL, A.mats.feathers))
  wingR.add(new THREE.Mesh(A.wingInnerR, A.mats.feathers))
  wingL2.add(new THREE.Mesh(A.wingOuterL, A.mats.feathers))
  wingR2.add(new THREE.Mesh(A.wingOuterR, A.mats.feathers))
  // put the outer meshes in front of the inner ones at the overlap seam
  wingL.add(wingL2)
  wingR.add(wingR2)
  group.add(wingL, wingR)

  // Resting dihedral; the replay overwrites these every frame while playing.
  wingL.rotation.z = -0.12
  wingR.rotation.z = 0.12
  wingL2.rotation.z = -0.04
  wingR2.rotation.z = 0.04

  return { group, wingL, wingR, wingL2, wingR2, tail, head, variant, variantName: A.name }
}

export default makeBird