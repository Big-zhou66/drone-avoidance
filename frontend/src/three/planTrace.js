// Planning-process visualisation for the console: A* search tree, progressive
// expansion wave, a moving "current node" head, and the raw backtrace line.
//
// Input comes from the /api/plan `search` payload:
//   mode: "3d" | "2.5d"
//   order: [[x,y,z], ...] or [[x,z], ...]          (expansion order)
//   trace: [[x,y,z, parent_x,parent_y,parent_z], ...]  (sampled search tree)
//   expanded, open_peak
// plus `path` (raw plan path) for the goal -> start backtrace.

import * as THREE from 'three'

function makeGlowTexture() {
  const size = 64
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const ctx = cv.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.28, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.55, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function readSamples(search, terrainAt, agl) {
  const trace = Array.isArray(search?.trace) ? search.trace : []
  const order = Array.isArray(search?.order) ? search.order : []
  const mode = search?.mode || (order.length && order[0].length === 2 ? '2.5d' : '3d')
  if (trace.length) {
    return {
      mode,
      points: trace.map((r) => [Number(r[0]), Number(r[1]), Number(r[2])]),
      parents: trace.map((r) => [Number(r[3]), Number(r[4]), Number(r[5])]),
      hasTree: true,
    }
  }
  const pts = order.map((p) => {
    if (mode === '2.5d') {
      const x = Number(p[0])
      const z = Number(p[1])
      return [x, terrainAt(x, z) + agl, z]
    }
    return [Number(p[0]), Number(p[1]), Number(p[2])]
  })
  return { mode, points: pts, parents: null, hasTree: false }
}

function buildRawPath(rawPath) {
  const pts = (rawPath || [])
    .filter((p) => Array.isArray(p) && p.length >= 3)
    .map((p) => new THREE.Vector3(Number(p[0]), Number(p[1]), Number(p[2])))
  return pts.reverse() // goal -> start = A* backtrace order
}

/**
 * @param {object} opts
 * @param {object} opts.search  search payload
 * @param {Array} opts.rawPath  raw grid path (start -> goal)
 * @param {(x:number,z:number)=>number} opts.terrainAt
 * @param {number} opts.agl
 */
export function buildPlanShow({ search, rawPath, terrainAt, agl = 12 }) {
  const group = new THREE.Group()
  group.name = 'plan-show'
  const { mode, points, parents, hasTree } = readSamples(search, terrainAt, agl)
  const n = points.length

  const glow = makeGlowTexture()
  const nPts = n
  const pPos = new Float32Array(nPts * 3)
  const pCol = new Float32Array(nPts * 3)
  const col = new THREE.Color()
  for (let i = 0; i < nPts; i++) {
    pPos[i * 3] = points[i][0]
    pPos[i * 3 + 1] = points[i][1]
    pPos[i * 3 + 2] = points[i][2]
    const t = nPts > 1 ? i / (nPts - 1) : 0
    // cyan (early) -> green -> amber (late expansion)
    col.setHSL(0.52 - 0.36 * t, 0.95, 0.56 + 0.04 * Math.sin(t * Math.PI))
    pCol[i * 3] = col.r
    pCol[i * 3 + 1] = col.g
    pCol[i * 3 + 2] = col.b
  }
  const pGeo = new THREE.BufferGeometry()
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3))
  pGeo.setDrawRange(0, 0)
  const pMat = new THREE.PointsMaterial({
    size: 8,
    sizeAttenuation: true,
    map: glow,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NormalBlending,
    alphaTest: 0.02,
  })
  const pMesh = new THREE.Points(pGeo, pMat)
  pMesh.renderOrder = 22
  pMesh.frustumCulled = false
  group.add(pMesh)

  // search tree edges: child -> parent
  const edgePos = []
  if (hasTree && parents) {
    for (let i = 1; i < n; i++) {
      const p = parents[i]
      if (!p) continue
      edgePos.push(points[i][0], points[i][1], points[i][2], p[0], p[1], p[2])
    }
  }
  const eGeo = new THREE.BufferGeometry()
  eGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3))
  eGeo.setDrawRange(0, 0)
  const eMat = new THREE.LineBasicMaterial({
    color: 0x5ff0e2,
    transparent: true,
    opacity: 0.6,
    depthTest: false,
    depthWrite: false,
  })
  const eMesh = new THREE.LineSegments(eGeo, eMat)
  eMesh.renderOrder = 21
  eMesh.frustumCulled = false
  group.add(eMesh)
  const edgeTotal = edgePos.length / 6

  // raw path backtrace (goal -> start)
  const rawVerts = buildRawPath(rawPath)
  const rGeo = new THREE.BufferGeometry().setFromPoints(rawVerts)
  rGeo.setDrawRange(0, 0)
  const rMat = new THREE.LineBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  })
  const rMesh = new THREE.Line(rGeo, rMat)
  rMesh.renderOrder = 23
  rMesh.frustumCulled = false
  rMesh.visible = false
  group.add(rMesh)
  const rawTotal = rawVerts.length

  // moving current-node head: glowing sprite + flat ring
  const head = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color: 0xfff4c2,
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  head.scale.set(19, 19, 1)
  head.renderOrder = 24
  head.visible = false
  group.add(head)
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(6.5, 0.7, 8, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffe9a8,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  ring.rotation.x = Math.PI / 2
  ring.renderOrder = 23
  ring.visible = false
  group.add(ring)

  const state = { expand: 0, back: 0, smooth: 0, pulse: 0 }

  function update(patch) {
    Object.assign(state, patch)
    const shown = Math.max(0, Math.min(n, Math.round(state.expand * n)))
    pGeo.setDrawRange(0, shown)
    eGeo.setDrawRange(0, Math.max(0, Math.min(edgeTotal, shown - 1)) * 2)

    // head follows the newest expanded node
    if (shown > 0 && state.expand < 1) {
      const i = shown - 1
      const [x, y, z] = points[i]
      head.position.set(x, y, z)
      ring.position.set(x, y, z)
      head.visible = true
      ring.visible = true
      const pulse = 1 + 0.12 * Math.sin(state.pulse * 6.5)
      ring.scale.setScalar(pulse)
      head.scale.setScalar(19 * (0.9 + 0.18 * Math.sin(state.pulse * 6.5)))
    } else {
      head.visible = false
      ring.visible = false
    }

    // backtrace drawn from goal toward start
    const backShown = Math.max(0, Math.min(rawTotal, Math.round(state.back * rawTotal)))
    rGeo.setDrawRange(0, rawTotal ? Math.max(2, backShown) : 0)
    rMesh.visible = state.back > 0 && state.smooth < 1 && rawTotal > 1

    const dim = 1 - 0.68 * state.smooth
    pMat.opacity = 0.95 * dim
    eMat.opacity = 0.6 * dim
  }

  function dispose() {
    for (const o of [pMesh, eMesh, rMesh, ring]) {
      o.geometry?.dispose?.()
      if (o.material) {
        if (o.material.map && o.material.map !== glow) o.material.map.dispose()
        o.material.dispose()
      }
    }
    head.material.dispose()
    glow.dispose()
    group.removeFromParent()
  }

  return {
    group,
    totalSamples: n,
    edgeTotal,
    rawTotal,
    expanded: Number(search?.expanded || 0),
    openPeak: Number(search?.open_peak || 0),
    mode,
    hasTree,
    update,
    dispose,
  }
}