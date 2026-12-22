// Lightweight animated bird silhouette: dark body, coral wings that flap, tail
// and beak.  Direction still follows the engine's constant-velocity vector;
// replay rotates the group and flaps the wings.

import * as THREE from 'three'

function wingGeometry() {
  // flat swept wing for the right side (+X); root at x=0
  const pts = [
    [0.0, 0.0, 0.55],
    [0.9, 0.06, 0.72],
    [2.65, 0.22, 0.12],
    [2.0, 0.16, -0.7],
    [0.55, 0.02, -0.9],
    [0.0, 0.0, -0.5],
  ]
  const pos = []
  const faces = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 4],
    [0, 4, 5],
  ]
  for (const f of faces) for (const i of f) pos.push(...pts[i])
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  return geo
}

export function makeBird() {
  const group = new THREE.Group()
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2e353b, roughness: 0.62, metalness: 0.08 })
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xff6b73,
    emissive: 0x5a1418,
    emissiveIntensity: 0.6,
    roughness: 0.66,
    side: THREE.DoubleSide,
  })
  const beakMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.5, metalness: 0.2 })

  // body: elongated ellipsoid along +Z (flight direction)
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), bodyMat)
  body.scale.set(0.72, 0.66, 1.75)
  body.castShadow = true
  group.add(body)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), bodyMat)
  head.position.set(0, 0.12, 1.85)
  head.castShadow = true
  group.add(head)

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.8, 7), beakMat)
  beak.rotation.x = Math.PI / 2
  beak.position.set(0, 0.08, 2.55)
  group.add(beak)

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.1, 5), bodyMat)
  tail.rotation.x = -Math.PI / 2
  tail.scale.set(1.35, 1, 0.35)
  tail.position.set(0, 0.05, -2.1)
  group.add(tail)

  const wingGeo = wingGeometry()
  const wingL = new THREE.Group()
  const wingR = new THREE.Group()
  wingL.position.set(-0.5, 0.24, 0.25)
  wingR.position.set(0.5, 0.24, 0.25)
  const mL = new THREE.Mesh(wingGeo, wingMat)
  mL.scale.x = -1
  mL.castShadow = true
  const mR = new THREE.Mesh(wingGeo, wingMat)
  mR.castShadow = true
  wingL.add(mL)
  wingR.add(mR)
  // resting dihedral
  wingL.rotation.z = -0.16
  wingR.rotation.z = 0.16
  group.add(wingL, wingR)

  return { group, wingL, wingR }
}