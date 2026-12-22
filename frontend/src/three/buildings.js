// Detailed village buildings for the mountain scene: timber alpine houses,
// stone watchtowers and barns.  The simulation footprint stays the engine's
// cylinder (radius, height); every visual part is kept inside that envelope.

import * as THREE from 'three'

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.02, ...opts })
}

function makeMaterials() {
  return {
    stone: mat(0x8a857a, { roughness: 0.96 }),
    stoneDark: mat(0x6f6b62, { roughness: 0.97 }),
    plaster: mat(0xd8d1c3, { roughness: 0.92 }),
    plasterWarm: mat(0xcdbfa8, { roughness: 0.92 }),
    timber: mat(0x5b4330, { roughness: 0.9 }),
    timberDark: mat(0x413024, { roughness: 0.92 }),
    roofSlate: mat(0x3f4852, { roughness: 0.82 }),
    roofRed: mat(0x8b4b3c, { roughness: 0.85 }),
    snow: mat(0xeef2f4, { roughness: 0.8 }),
    door: mat(0x3a2a1e, { roughness: 0.85 }),
    metal: mat(0x55606a, { roughness: 0.45, metalness: 0.65 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xffc478,
      emissive: 0xffb45c,
      emissiveIntensity: 2.2,
      roughness: 0.4,
      metalness: 0.1,
    }),
    beacon: new THREE.MeshBasicMaterial({ color: 0xff5d5d }),
  }
}

function addMesh(group, geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  group.add(m)
  return m
}

function gableRoof(halfW, halfD, roofH, material) {
  // triangular prism: ridge along local X, gable ends facing +/-X
  const shape = new THREE.Shape()
  shape.moveTo(-halfD, 0)
  shape.lineTo(halfD, 0)
  shape.lineTo(0, roofH)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, { depth: halfW * 2, bevelEnabled: false, steps: 1 })
  geo.rotateY(Math.PI / 2)
  geo.translate(-halfW, 0, 0)
  return new THREE.Mesh(geo, material)
}

function addWindow(group, mats, x, y, z, w, h, facing = 'z') {
  if (facing === 'z') {
    addMesh(group, new THREE.BoxGeometry(w + 0.18, h + 0.18, 0.05), mats.timberDark, x, y, z)
    addMesh(group, new THREE.BoxGeometry(w, h, 0.09), mats.glass, x, y, z + Math.sign(z || 1) * 0.03)
  } else {
    addMesh(group, new THREE.BoxGeometry(0.05, h + 0.18, w + 0.18), mats.timberDark, x, y, z)
    addMesh(group, new THREE.BoxGeometry(0.09, h, w), mats.glass, x + Math.sign(x || 1) * 0.03, y, z)
  }
}

function makeHouse(item, mats, snowy) {
  const [, , , radius, height] = item
  const g = new THREE.Group()
  const halfW = radius * 0.68
  const halfD = radius * 0.5
  const baseH = height * 0.16
  const wallH = height * 0.36
  const roofH = height * 0.4

  addMesh(g, new THREE.BoxGeometry(halfW * 2.08, baseH, halfD * 2.08), mats.stone, 0, baseH / 2, 0)
  addMesh(g, new THREE.BoxGeometry(halfW * 2, wallH, halfD * 2), mats.plaster, 0, baseH + wallH / 2, 0)
  // timber framing: corner posts + horizontal beam under the roof
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addMesh(g, new THREE.BoxGeometry(0.26, wallH, 0.26), mats.timber, sx * (halfW - 0.1), baseH + wallH / 2, sz * (halfD - 0.08))
    }
  }
  addMesh(g, new THREE.BoxGeometry(halfW * 2.04, 0.22, halfD * 2.04), mats.timber, 0, baseH + wallH - 0.12, 0)
  // gable roof with modest overhang
  const roof = gableRoof(halfW * 1.08, halfD * 1.1, roofH, mats.roofSlate)
  roof.position.y = baseH + wallH
  roof.castShadow = true
  roof.receiveShadow = true
  g.add(roof)
  if (snowy) {
    const cap = gableRoof(halfW * 1.02, halfD * 1.03, roofH * 0.94, mats.snow)
    cap.position.y = baseH + wallH + roofH * 0.04
    cap.castShadow = true
    g.add(cap)
  }
  // chimney (within the collision height)
  const chim = addMesh(g, new THREE.BoxGeometry(0.62, roofH * 0.9, 0.62), mats.stoneDark, halfW * 0.42, baseH + wallH + roofH * 0.62, halfD * 0.28)
  addMesh(g, new THREE.BoxGeometry(0.8, 0.14, 0.8), mats.stone, chim.position.x, height - 0.08, chim.position.z)

  // windows & door on the long faces
  const wy = baseH + wallH * 0.55
  const ww = radius * 0.26
  const wh = height * 0.13
  for (const sx of [-0.46, 0.46]) {
    addWindow(g, mats, sx * halfW, wy, halfD + 0.01, ww, wh, 'z')
    addWindow(g, mats, sx * halfW, wy, -halfD - 0.01, ww, wh, 'z')
  }
  addWindow(g, mats, halfW + 0.01, wy, 0, ww, wh, 'x')
  addWindow(g, mats, -halfW - 0.01, wy, 0, ww, wh, 'x')
  // door (front +z)
  addMesh(g, new THREE.BoxGeometry(radius * 0.26, height * 0.24, 0.14), mats.timberDark, 0, baseH + height * 0.12, halfD + 0.03)
  addMesh(g, new THREE.BoxGeometry(radius * 0.3, 0.14, 0.2), mats.timber, 0, baseH + height * 0.25, halfD + 0.03)
  return g
}

function makeTower(item, mats, snowy) {
  const [, , , radius, height] = item
  const g = new THREE.Group()
  const rBase = radius * 0.7
  const stoneH = height * 0.38
  const timberH = height * 0.32
  const roofH = height * 0.3

  addMesh(g, new THREE.CylinderGeometry(rBase * 0.94, rBase, stoneH, 14, 3), mats.stone, 0, stoneH / 2, 0)
  addMesh(g, new THREE.CylinderGeometry(rBase * 0.82, rBase * 0.9, timberH, 14, 2), mats.timber, 0, stoneH + timberH / 2, 0)
  // balcony ring
  addMesh(g, new THREE.CylinderGeometry(rBase * 1.04, rBase * 1.04, 0.26, 16), mats.timberDark, 0, stoneH + 0.2, 0)
  // conical slate roof
  const roof = addMesh(g, new THREE.ConeGeometry(rBase * 1.08, roofH, 16), mats.roofSlate, 0, stoneH + timberH + roofH / 2, 0)
  roof.rotation.y = 0.3
  if (snowy) {
    const cap = addMesh(g, new THREE.ConeGeometry(rBase * 1.03, roofH * 0.9, 16), mats.snow, 0, stoneH + timberH + roofH * 0.55, 0)
    cap.rotation.y = 0.3
  }
  // flag pole / beacon at the top (keep within height)
  addMesh(g, new THREE.CylinderGeometry(0.07, 0.1, height * 0.12, 6), mats.metal, 0, height * 0.93, 0)
  addMesh(g, new THREE.SphereGeometry(0.32, 10, 10), mats.beacon, 0, height * 0.99, 0)
  // narrow lit windows around the tower
  const wy = stoneH * 0.62
  const wy2 = stoneH + timberH * 0.55
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.35
    const rr = rBase * 0.93
    const wm = addMesh(g, new THREE.BoxGeometry(radius * 0.18, height * 0.11, 0.12), mats.glass, Math.sin(a) * rr, wy, Math.cos(a) * rr)
    wm.rotation.y = a
    const wm2 = addMesh(g, new THREE.BoxGeometry(radius * 0.14, height * 0.1, 0.12), mats.glass, Math.sin(a + 0.5) * rBase * 0.84, wy2, Math.cos(a + 0.5) * rBase * 0.84)
    wm2.rotation.y = a + 0.5
  }
  addMesh(g, new THREE.BoxGeometry(radius * 0.25, height * 0.18, 0.14), mats.timberDark, 0, height * 0.1, rBase + 0.02)
  return g
}

function makeBarn(item, mats, snowy) {
  const [, , , radius, height] = item
  const g = new THREE.Group()
  const halfW = radius * 0.74
  const halfD = radius * 0.46
  const baseH = height * 0.14
  const wallH = height * 0.36
  const roofH = height * 0.5

  addMesh(g, new THREE.BoxGeometry(halfW * 2.04, baseH, halfD * 2.04), mats.stoneDark, 0, baseH / 2, 0)
  addMesh(g, new THREE.BoxGeometry(halfW * 2, wallH, halfD * 2), mats.timber, 0, baseH + wallH / 2, 0)
  // vertical plank strips
  for (let i = -3; i <= 3; i++) {
    addMesh(g, new THREE.BoxGeometry(0.16, wallH * 0.94, 0.08), mats.timberDark, (i / 3.6) * halfW, baseH + wallH / 2, halfD + 0.04)
    addMesh(g, new THREE.BoxGeometry(0.16, wallH * 0.94, 0.08), mats.timberDark, (i / 3.6) * halfW, baseH + wallH / 2, -halfD - 0.04)
  }
  const roof = gableRoof(halfW * 1.08, halfD * 1.12, roofH, mats.roofRed)
  roof.position.y = baseH + wallH
  roof.castShadow = true
  roof.receiveShadow = true
  g.add(roof)
  if (snowy) {
    const cap = gableRoof(halfW * 1.02, halfD * 1.04, roofH * 0.94, mats.snow)
    cap.position.y = baseH + wallH + roofH * 0.04
    cap.castShadow = true
    g.add(cap)
  }
  // big sliding doors on the gable/front side (local +X)
  addMesh(g, new THREE.BoxGeometry(0.16, wallH * 0.86, halfD * 1.5), mats.timberDark, halfW + 0.02, baseH + wallH * 0.48, 0)
  addMesh(g, new THREE.BoxGeometry(0.2, wallH * 0.9, halfD * 0.08), mats.timber, halfW + 0.04, baseH + wallH * 0.48, 0)
  // side windows
  addWindow(g, mats, halfW - radius * 0.22, baseH + wallH * 0.6, halfD + 0.01, radius * 0.2, height * 0.11, 'z')
  addWindow(g, mats, -(halfW - radius * 0.22), baseH + wallH * 0.6, halfD + 0.01, radius * 0.2, height * 0.11, 'z')
  return g
}

/**
 * @param {Array<[x,z,ground,radius,height]>} buildings
 * @returns {THREE.Group}
 */
export function buildVillage(buildings) {
  const group = new THREE.Group()
  group.name = 'village'
  if (!buildings || !buildings.length) return group
  const mats = makeMaterials()
  const kinds = [0, 1, 2, 0, 1, 0, 2, 1] // houses / towers / barns
  buildings.forEach((b, i) => {
    const [x, z, ground, , height] = b
    const snowy = ground > 130
    const kind = kinds[i % kinds.length]
    const g = kind === 0 ? makeHouse(b, mats, snowy) : kind === 1 ? makeTower(b, mats, snowy) : makeBarn(b, mats, snowy)
    g.position.set(x, ground, z)
    g.rotation.y = ((i * 67 + 23) % 360) * (Math.PI / 180)
    group.add(g)
  })
  return group
}