// Procedural cinematic quadrotor for the replay demo.
//
// Local frame: +Z is the nose / flight direction, +Y is up, +X is the right
// wing. The fuselage is a rounded carbon body with a battery pack, four
// tapered arms, motor bells, two-blade carbon propellers (plus spin-blur
// discs), carbon landing skids, an underslung gimbal camera, nav LEDs and a
// GPS puck. Everything is built from primitives so no external model is
// needed; the replay controller animates rotor spin, prop blur, LEDs and the
// gimbal stabilisation.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

function propBlurTexture() {
  const cv = document.createElement('canvas')
  cv.width = 128
  cv.height = 128
  const ctx = cv.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  g.addColorStop(0.0, 'rgba(210,225,232,0.00)')
  g.addColorStop(0.18, 'rgba(210,225,232,0.30)')
  g.addColorStop(0.55, 'rgba(205,220,228,0.46)')
  g.addColorStop(0.82, 'rgba(200,215,224,0.30)')
  g.addColorStop(1.0, 'rgba(200,215,224,0.00)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  // subtle two-blade smear arcs so the disc reads as a spinning propeller
  ctx.globalCompositeOperation = 'lighter'
  for (let k = 0; k < 2; k++) {
    const a0 = k * Math.PI
    ctx.strokeStyle = 'rgba(235,245,250,0.22)'
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.arc(64, 64, 44, a0, a0 + 0.9)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(64, 64, 44, a0 + Math.PI, a0 + Math.PI + 0.9)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function bladeGeometry() {
  // Tapered airfoil-like blade extending along +X, chord along Z, thickness Y.
  const shape = new THREE.Shape()
  shape.moveTo(0.055, -0.045)
  shape.lineTo(0.30, -0.072)
  shape.quadraticCurveTo(0.58, -0.085, 0.80, -0.030)
  shape.lineTo(0.80, 0.030)
  shape.quadraticCurveTo(0.58, 0.085, 0.30, 0.072)
  shape.lineTo(0.055, 0.045)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: false, curveSegments: 6 })
  geo.rotateX(-Math.PI / 2)
  geo.computeVertexNormals()
  return geo
}

function skidCurve(side) {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.40, -0.46, -0.62),
    new THREE.Vector3(side * 0.54, -0.74, -0.40),
    new THREE.Vector3(side * 0.54, -0.90, 0.0),
    new THREE.Vector3(side * 0.54, -0.74, 0.40),
    new THREE.Vector3(side * 0.40, -0.46, 0.62),
  ])
}

export function buildQuadrotor() {
  const group = new THREE.Group()
  group.name = 'uav'
  group.rotation.order = 'YXZ'

  const carbon = new THREE.MeshStandardMaterial({ color: 0x1c2227, roughness: 0.38, metalness: 0.58 })
  const shell = new THREE.MeshPhysicalMaterial({
    color: 0x2c353c, roughness: 0.3, metalness: 0.42, clearcoat: 0.65, clearcoatRoughness: 0.32,
  })
  const accent = new THREE.MeshStandardMaterial({
    color: 0x19b6ab, roughness: 0.34, metalness: 0.25, emissive: 0x073f3b, emissiveIntensity: 0.45,
  })
  const light = new THREE.MeshStandardMaterial({ color: 0xe4ebee, roughness: 0.5, metalness: 0.1 })
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.94, metalness: 0.0 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x08131c, roughness: 0.08, metalness: 0.7 })
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x161b1f, roughness: 0.4, metalness: 0.3 })
  const bladeTip = new THREE.MeshStandardMaterial({ color: 0xd8e4e8, roughness: 0.45, metalness: 0.2 })

  const add = (mesh, parent = group, cast = true) => {
    mesh.castShadow = cast
    mesh.receiveShadow = false
    parent.add(mesh)
    return mesh
  }
  const rounded = (w, h, d, r = 0.08, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))

  // ---- fuselage / electronics bay ---------------------------------------
  add(new THREE.Mesh(rounded(0.86, 0.34, 1.32, 0.13, 4), carbon)).position.set(0, 0.06, 0)
  add(new THREE.Mesh(rounded(0.66, 0.22, 0.92, 0.1, 3), shell)).position.set(0, 0.24, -0.06)
  // teal spine + side flashes
  add(new THREE.Mesh(rounded(0.14, 0.045, 0.74, 0.02, 2), accent), group, false).position.set(0, 0.36, -0.06)
  for (const sx of [-1, 1]) {
    add(new THREE.Mesh(rounded(0.035, 0.13, 0.72, 0.016, 2), accent), group, false).position.set(sx * 0.43, 0.13, 0.04)
  }
  // battery pack on the rear shoulder
  add(new THREE.Mesh(rounded(0.5, 0.2, 0.64, 0.06, 3), carbon)).position.set(0, 0.2, -0.48)
  add(new THREE.Mesh(rounded(0.42, 0.032, 0.12, 0.012, 2), accent), group, false).position.set(0, 0.305, -0.48)
  add(new THREE.Mesh(rounded(0.2, 0.035, 0.3, 0.01, 2), light), group, false).position.set(0.22, 0.302, -0.28)

  // nose shell + vision window + twin forward sensors
  add(new THREE.Mesh(rounded(0.44, 0.24, 0.34, 0.09, 3), carbon)).position.set(0, 0.04, 0.72)
  add(new THREE.Mesh(rounded(0.3, 0.11, 0.055, 0.02, 2), glass), group, false).position.set(0, 0.07, 0.895)
  for (const sx of [-0.11, 0.11]) {
    const eye = add(new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 12), glass), group, false)
    eye.rotation.x = Math.PI / 2
    eye.position.set(sx, 0.07, 0.925)
    const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.009, 6, 14), light), group, false)
    ring.position.set(sx, 0.07, 0.925)
  }
  // top GPS puck + stub antenna
  const puck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.06, 16), light))
  puck.position.set(0, 0.37, -0.36)
  const ant = add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.32, 6), carbon), group, false)
  ant.position.set(-0.26, 0.42, -0.6)
  ant.rotation.x = 0.32
  ant.rotation.z = 0.16
  add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), accent), group, false).position.set(-0.31, 0.58, -0.65)

  // ---- arms + motors + propellers ---------------------------------------
  const motors = [
    [1, 1, -1], [1, -1, 1], [-1, 1, 1], [-1, -1, -1],
  ]
  const propGeo = bladeGeometry()
  const blurTex = propBlurTexture()
  const blurMat = new THREE.MeshBasicMaterial({
    map: blurTex, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide,
  })
  const rotors = []
  const armGeoCache = []
  for (const [sx, sz, dir] of motors) {
    const from = new THREE.Vector3(sx * 0.34, 0.06, sz * 0.34)
    const to = new THREE.Vector3(sx * 0.98, 0.1, sz * 0.98)
    const len = from.distanceTo(to)
    const arm = add(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.078, len, 8), carbon))
    const mid = from.clone().add(to).multiplyScalar(0.5)
    arm.position.copy(mid)
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    // small fairing where the arm leaves the body
    const fair = add(new THREE.Mesh(rounded(0.15, 0.11, 0.15, 0.035, 2), carbon), group, false)
    fair.position.set(sx * 0.42, 0.1, sz * 0.42)
    armGeoCache.push(arm.geometry)

    // motor pod
    const pod = add(new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.17, 16), carbon))
    pod.position.set(sx * 0.98, 0.13, sz * 0.98)
    const collar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.13, 0.035, 16), accent), group, false)
    collar.position.set(sx * 0.98, 0.225, sz * 0.98)
    const bearing = add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 12), light), group, false)
    bearing.position.set(sx * 0.98, 0.295, sz * 0.98)

    const rotor = new THREE.Group()
    rotor.position.set(sx * 0.98, 0.34, sz * 0.98)
    const blur = new THREE.Mesh(new THREE.CircleGeometry(0.84, 32), blurMat)
    blur.rotation.x = -Math.PI / 2
    blur.renderOrder = 12
    rotor.add(blur)
    for (const b of [0, Math.PI]) {
      const pivot = new THREE.Group()
      pivot.rotation.y = b
      const blade = new THREE.Mesh(propGeo, bladeMat)
      blade.rotation.x = 0.13
      blade.castShadow = true
      pivot.add(blade)
      // bright tip stripe on each blade
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.019, 0.075), bladeTip)
      tip.position.set(0.735, -0.004, 0)
      tip.rotation.x = 0.13
      pivot.add(tip)
      rotor.add(pivot)
    }
    const hub = add(new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.07, 14), carbon), rotor, false)
    hub.position.y = 0.015
    const nut = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.035, 8), light), rotor, false)
    nut.position.y = 0.06
    group.add(rotor)
    rotors.push({ group: rotor, dir, blur })
  }

  // ---- landing skids ----------------------------------------------------
  for (const side of [-1, 1]) {
    const tube = new THREE.TubeGeometry(skidCurve(side), 22, 0.034, 6, false)
    add(new THREE.Mesh(tube, carbon))
    for (const z of [-0.34, 0.34]) {
      const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.42, 6), carbon), group, false)
      leg.position.set(side * 0.47, -0.36, z)
      leg.rotation.z = side * -0.16
    }
    for (const z of [-0.58, 0.58]) {
      const foot = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.06, 10), rubber), group, false)
      foot.position.set(side * 0.4, -0.48, z)
    }
  }

  // ---- underslung gimbal camera -----------------------------------------
  const gimbal = new THREE.Group()
  gimbal.position.set(0, -0.24, 0.5)
  const yoke = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 8), carbon), gimbal, false)
  yoke.position.y = 0.06
  const camBody = new THREE.Mesh(rounded(0.28, 0.22, 0.26, 0.07, 3), shell)
  camBody.position.set(0, -0.08, 0.06)
  camBody.castShadow = true
  gimbal.add(camBody)
  const lensBarrel = add(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.12, 18), carbon), gimbal, false)
  lensBarrel.rotation.x = Math.PI / 2
  lensBarrel.position.set(0, -0.09, 0.22)
  const lensGlass = add(new THREE.Mesh(new THREE.CircleGeometry(0.08, 18), glass), gimbal, false)
  lensGlass.position.set(0, -0.09, 0.283)
  const lensRing = add(new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.012, 8, 20), accent), gimbal, false)
  lensRing.position.set(0, -0.09, 0.278)
  const gimbalPitch = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 10), light), gimbal, false)
  gimbalPitch.rotation.z = Math.PI / 2
  gimbalPitch.position.set(0.17, -0.06, 0.05)
  group.add(gimbal)

  // ---- nav LEDs + belly beacon ------------------------------------------
  const ledGreen = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), new THREE.MeshBasicMaterial({ color: 0x46ff8b }))
  ledGreen.position.set(0.76, 0.05, 0.76)
  group.add(ledGreen)
  const ledRed = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5647 }))
  ledRed.position.set(-0.76, 0.05, -0.76)
  group.add(ledRed)
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd36a }))
  beacon.position.set(0, -0.16, -0.24)
  group.add(beacon)

  group.scale.setScalar(1.08)
  return {
    group,
    rotors,
    blurMat,
    blurTex,
    gimbal,
    leds: { green: ledGreen, red: ledRed, beacon },
    materials: { carbon, shell, accent, light, rubber, glass, bladeMat, bladeTip },
  }
}

/** Advance rotor spin, prop-disc blur, LED blink and gimbal stabilisation. */
export function animateQuadrotor(rig, dt, { playing = false, rpm = 1, pitch = 0, roll = 0, time = 0 } = {}) {
  if (!rig) return
  const spin = playing ? 52 * Math.max(0.18, Math.min(1.25, rpm)) : 0
  if (spin > 0) {
    for (const r of rig.rotors) r.group.rotation.y += dt * spin * r.dir
  }
  rig.blurMat.opacity = playing ? 0.1 + 0.26 * Math.min(1, rpm) : 0.16
  // Gimbal counter-rotates most of the airframe tilt so the camera stays
  // roughly level, like a real 3-axis gimbal.
  if (rig.gimbal) {
    rig.gimbal.rotation.x = -pitch * 0.72
    rig.gimbal.rotation.z = -roll * 0.78
  }
  const blink = Math.floor(time * 2.2) % 2 === 0
  if (rig.leds) {
    rig.leds.beacon.visible = playing ? blink : true
    rig.leds.green.visible = true
    rig.leds.red.visible = true
  }
}