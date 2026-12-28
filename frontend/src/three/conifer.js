// Procedural, instanced conifer forest.
//
// Each tree variant is a real 3-D crown: 13 overlapping branch whorls built from
// alpha-tested needle-bough cards (two tilted cards per branch), a dark solid
// core to block see-through gaps, and a tapered bark-textured trunk. 260 trees
// are rendered with a handful of InstancedMeshes (one per variant), so the
// close-up replay gets volume and detail without 260 draw calls.
//
// Local space: crown radius ~= 1, tree height = TREE_H. Instances scale x/z by
// the obstacle crown radius and y by height / TREE_H.

import * as THREE from 'three'

export const TREE_H = 3.2
const CROWN_BASE = 0.62
const CROWN_TOP = 3.16
const VARIANTS = 4
const SEEDS = [101, 233, 431, 617]
// per-variant crown silhouette: width multiplier, taper exponent, tier count
const SHAPES = [
  { width: 1.0, taper: 0.78, tiers: 15 },
  { width: 0.88, taper: 0.66, tiers: 14 },
  { width: 1.08, taper: 0.88, tiers: 16 },
  { width: 0.94, taper: 0.72, tiers: 15 },
]

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Shared clock for a very subtle wind sway in the conifer canopy. The whole
// crown moves a few tens of centimetres in the breeze; trunks stay planted.
export const windClock = { value: 0 }
export function setWindTime(seconds) {
  windClock.value = seconds
}

function addWindSway(mat, strength, key) {
  if (strength <= 0) return
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windClock
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 windTree = instanceMatrix[3].xyz;
        float windH = clamp(transformed.y / 3.2, 0.0, 1.0);
        float windPhase = uWindTime * 1.35 + windTree.x * 0.06 + windTree.z * 0.045;
        transformed.x += sin(windPhase) * ${strength.toFixed(4)} * windH * windH;
        transformed.z += cos(windPhase * 0.83 + 0.7) * ${(strength * 0.65).toFixed(4)} * windH * windH;
      #endif`,
    )
  }
  mat.customProgramCacheKey = () => 'conifer-wind-' + key
}

function rr(rng, a, b) {
  return a + (b - a) * rng()
}

function crownProfile(u, variant) {
  // widest in the lower third, tapering to a spire; per-variant shape + wobble
  const shape = SHAPES[variant]
  return shape.width * Math.pow(1 - u, shape.taper) * (0.88 + 0.15 * Math.sin(u * 8.5 + variant * 1.7)) + 0.045
}

function addCard(pos, uv, idx, { az, y, len, width, droop, roll }) {
  const dirX = Math.cos(az)
  const dirZ = Math.sin(az)
  const sideX = -Math.sin(az)
  const sideZ = Math.cos(az)
  const cr = Math.cos(roll)
  const sr = Math.sin(roll)
  // card width axis: tangential, tilted by roll around the branch axis
  const wx = sideX * cr
  const wy = sr
  const wz = sideZ * cr
  const segs = 2
  const base = pos.length / 3
  for (let i = 0; i <= segs; i++) {
    const u = i / segs
    const rad = u * len
    const cy = y - droop * Math.pow(u, 1.75)
    const cx = dirX * rad
    const cz = dirZ * rad
    const hw = width * 0.5 * (0.82 + 0.18 * Math.sin(u * Math.PI))
    pos.push(cx - wx * hw, cy - wy * hw, cz - wz * hw)
    pos.push(cx + wx * hw, cy + wy * hw, cz + wz * hw)
    uv.push(u, 0, u, 1)
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 2
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
}

function buildBoughGeometry(seed, variant) {
  const rng = mulberry32(seed)
  const pos = []
  const uv = []
  const idx = []

  const tiers = SHAPES[variant].tiers
  for (let t = 0; t < tiers; t++) {
    const tu = t / (tiers - 1)
    const y0 = CROWN_BASE + (CROWN_TOP - CROWN_BASE) * Math.pow(tu, 0.92)
    const prof = crownProfile(tu, variant)
    const n = Math.max(7, Math.round(12.2 - 5.4 * tu))
    const az0 = rng() * Math.PI * 2 + t * 0.63
    for (let b = 0; b < n; b++) {
      if (rng() < 0.04) continue
      const az = az0 + (b / n) * Math.PI * 2 + rr(rng, -0.14, 0.14)
      const len = prof * rr(rng, 0.86, 1.12)
      if (len < 0.06) continue
      const width = len * rr(rng, 0.48, 0.68)
      const droop = (0.08 + 0.24 * prof) * rr(rng, 0.8, 1.2)
      const y = y0 + rr(rng, -0.08, 0.08)
      const roll = rr(rng, 0.34, 0.64)
      // V-shaped pair: horizontal-ish + tilted, so the branch is visible from
      // both side and top; a third card now and then fills the gap.
      addCard(pos, uv, idx, { az, y, len, width, droop, roll })
      addCard(pos, uv, idx, { az, y: y - 0.02, len: len * 0.94, width: width * 0.92, droop: droop * 1.08, roll: -roll })
      if (rng() < 0.42) {
        addCard(pos, uv, idx, {
          az: az + rr(rng, -0.3, 0.3),
          y: y + rr(rng, -0.05, 0.05),
          len: len * 0.88,
          width: width * 0.82,
          droop: droop * 1.12,
          roll: rr(rng, -1.2, 1.2),
        })
      }
    }
  }

  // No artificial upward "antler" cards at the top: the last whorls and the
  // dark core taper naturally into a spire.

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

function buildCoreGeometry(seed, variant) {
  const rng = mulberry32(seed + 17)
  const rings = 12
  const rad = 9
  const pos = []
  const col = []
  const idx = []
  const dark = new THREE.Color(0x203828)
  const mid = new THREE.Color(0x345a39)

  for (let r = 0; r <= rings; r++) {
    const u = r / rings
    const y = CROWN_BASE + (CROWN_TOP - CROWN_BASE) * Math.pow(u, 0.96)
    const baseR = 0.46 * crownProfile(u, variant) + 0.012
    for (let a = 0; a <= rad; a++) {
      const ang = (a / rad) * Math.PI * 2
      const wobble = 0.82 + 0.18 * Math.sin(ang * 3 + r * 1.7 + variant)
      const rr2 = baseR * wobble * rr(rng, 0.9, 1.08)
      pos.push(Math.cos(ang) * rr2, y + rr(rng, -0.02, 0.02), Math.sin(ang) * rr2)
      const c = dark.clone().lerp(mid, rr(rng, 0.15, 0.8))
      col.push(c.r, c.g, c.b)
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let a = 0; a < rad; a++) {
      const i0 = r * (rad + 1) + a
      const i1 = i0 + 1
      const i2 = i0 + rad + 1
      const i3 = i2 + 1
      idx.push(i0, i2, i1, i1, i2, i3)
    }
  }
  // top cap
  const topBase = pos.length / 3
  pos.push(0, CROWN_TOP + 0.04, 0)
  col.push(dark.r, dark.g, dark.b)
  for (let a = 0; a < rad; a++) {
    const i0 = rings * (rad + 1) + a
    idx.push(i0, topBase, i0 + 1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

function buildTrunkGeometry() {
  const geo = new THREE.CylinderGeometry(0.016, 0.075, TREE_H, 9, 5, false)
  geo.translate(0, TREE_H / 2, 0)
  return geo
}

/**
 * @param {Array<[x, z, ground, radius, height]>} trees
 * @param {{ boughs: THREE.Texture[], bark: THREE.Texture }} assets
 * @returns {THREE.Group}
 */
export function buildConiferForest(trees, assets) {
  const group = new THREE.Group()
  if (!trees || !trees.length || !assets?.boughs?.length || !assets?.bark) return group

  const boughMats = assets.boughs.map(
    (tex, i) => {
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        alphaTest: 0.36,
        alphaToCoverage: true,
        transparent: false,
        side: THREE.DoubleSide,
      })
      addWindSway(mat, 0.06, `b${i}`)
      return mat
    },
  )
  const depthMats = assets.boughs.map(
    (tex, i) => {
      const mat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: tex,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
      })
      // Depth material stays un-swayed: shadows refresh at ~11 Hz and the
      // 0.3 m canopy motion is imperceptible in the cast shadow, while
      // skipping two extra trig ops per vertex in the shadow pass is a large
      // frame-time saving in dense forest shots.
      return mat
    },
  )
  const coreMat = new THREE.MeshLambertMaterial({ vertexColors: true })
  addWindSway(coreMat, 0.045, 'core')
  const barkMat = new THREE.MeshLambertMaterial({ map: assets.bark })
  const trunkGeo = buildTrunkGeometry()
  const dummy = new THREE.Object3D()

  // Trunk for every tree (shared geometry / material).
  const trunkInst = new THREE.InstancedMesh(trunkGeo, barkMat, trees.length)
  trunkInst.castShadow = true
  trunkInst.receiveShadow = true
  trunkInst.frustumCulled = false

  const buckets = Array.from({ length: VARIANTS }, () => [])
  trees.forEach((tree, i) => buckets[i % VARIANTS].push({ tree, i }))
  const boughInstances = []

  for (let v = 0; v < VARIANTS; v++) {
    const bucket = buckets[v]
    if (!bucket.length) continue
    const texIdx = [0, 1, 2, 1][v]
    const boughGeo = buildBoughGeometry(SEEDS[v], v)
    const coreGeo = buildCoreGeometry(SEEDS[v], v)
    const boughInst = new THREE.InstancedMesh(boughGeo, boughMats[texIdx], bucket.length)
    boughInst.castShadow = true
    boughInst.receiveShadow = false
    boughInst.frustumCulled = false
    boughInst.customDepthMaterial = depthMats[texIdx]
    const coreInst = new THREE.InstancedMesh(coreGeo, coreMat, bucket.length)
    coreInst.castShadow = true
    coreInst.receiveShadow = true
    coreInst.frustumCulled = false
    boughInstances.push(boughInst)

    const tint = new THREE.Color()
    bucket.forEach(({ tree, i }, k) => {
      const [x, z, ground, radius, height] = tree
      const rng = mulberry32((i + 1) * 9176 + 13)
      const ys = height / TREE_H
      dummy.position.set(x, ground, z)
      dummy.rotation.set(rr(rng, -0.035, 0.035), rng() * Math.PI * 2, rr(rng, -0.035, 0.035))
      dummy.scale.set(
        radius * rr(rng, 0.94, 1.08),
        ys,
        radius * rr(rng, 0.94, 1.08),
      )
      dummy.updateMatrix()
      boughInst.setMatrixAt(k, dummy.matrix)
      coreInst.setMatrixAt(k, dummy.matrix)
      trunkInst.setMatrixAt(i, dummy.matrix)

      // subtle per-tree green variation so the canopy is not one flat colour
      tint.setRGB(
        rr(rng, 0.86, 1.18),
        rr(rng, 0.9, 1.16),
        rr(rng, 0.78, 1.06),
      )
      boughInst.setColorAt(k, tint)
    })
    boughInst.instanceMatrix.needsUpdate = true
    if (boughInst.instanceColor) boughInst.instanceColor.needsUpdate = true
    coreInst.instanceMatrix.needsUpdate = true
    group.add(boughInst, coreInst)
  }
  trunkInst.instanceMatrix.needsUpdate = true
  group.add(trunkInst)
  return group
}