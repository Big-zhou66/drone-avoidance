// Lightweight rotor-wash dust / grass-debris particles for take-off and
// landing. A small CPU particle pool is drawn as one Points draw call.

import * as THREE from 'three'

const MAX = 90

function dustTexture() {
  const cv = document.createElement('canvas')
  cv.width = 64
  cv.height = 64
  const ctx = cv.getContext('2d')
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30)
  g.addColorStop(0.0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.5)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createDustSystem() {
  const pos = new Float32Array(MAX * 3)
  const alpha = new Float32Array(MAX)
  const size = new Float32Array(MAX)
  const state = Array.from({ length: MAX }, () => ({
    life: 0, max: 0, x: 0, y: -9999, z: 0, vx: 0, vy: 0, vz: 0, s0: 1,
  }))
  let next = 0
  let emitAcc = 0.0
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: dustTexture() } },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      varying float vA;
      void main() {
        vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (260.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      varying float vA;
      void main() {
        vec4 t = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(0.82, 0.78, 0.68, t.a * vA);
      }`,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.visible = false
  points.renderOrder = 8

  function spawn(x, y, z, strength) {
    let idx = -1
    for (let k = 0; k < MAX; k++) {
      const i = (next + k) % MAX
      if (state[i].life <= 0) { idx = i; break }
    }
    if (idx < 0) idx = next % MAX
    next = (idx + 1) % MAX
    const a = Math.random() * Math.PI * 2
    const sp = (1.6 + Math.random() * 3.6) * strength
    const p = state[idx]
    p.life = 0.7 + Math.random() * 1.3
    p.max = p.life
    p.x = x + Math.cos(a) * (0.4 + Math.random() * 1.4)
    p.y = y + 0.12 + Math.random() * 0.35
    p.z = z + Math.sin(a) * (0.4 + Math.random() * 1.4)
    p.vx = Math.cos(a) * sp
    p.vz = Math.sin(a) * sp
    p.vy = 0.35 + Math.random() * 0.75
    p.s0 = 3.2 + Math.random() * 3.4
  }

  function update(dt, info) {
    const { active = false, playing = false, x = 0, y = 0, z = 0, agl = 99, verticalSpeed = 0, phase = '' } = info || {}
    const ground = agl < 8.5
    if (active && playing && ground) {
      // Stronger wash during take-off/landing; a light haze when skimming low.
      const strength = phase === 'TAKEOFF' ? 1.0 : phase === 'LANDING' ? 0.75 : 0.35
      const rate = (phase === 'TAKEOFF' || phase === 'LANDING' ? 46 : 12) * Math.max(0, 1 - agl / 9)
      emitAcc += dt * rate
      while (emitAcc >= 1) {
        emitAcc -= 1
        spawn(x, y, z, strength * Math.max(0.35, Math.min(1, 1 - agl / 12)))
      }
    } else {
      emitAcc = 0
    }
    let any = false
    for (let i = 0; i < MAX; i++) {
      const p = state[i]
      if (p.life > 0) {
        any = true
        p.life -= dt
        // buoyant, rapidly decelerating dust
        const drag = Math.exp(-dt * 2.1)
        p.vx *= drag
        p.vz *= drag
        p.vy = p.vy * Math.exp(-dt * 1.3) + 0.22 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.z += p.vz * dt
        const u = Math.max(0, p.life / p.max)
        pos[i * 3] = p.x
        pos[i * 3 + 1] = p.y
        pos[i * 3 + 2] = p.z
        alpha[i] = Math.min(1, u * 1.8) * (0.16 + 0.36 * (1 - u)) * 1.4
        size[i] = p.s0 * (1.4 - u * 0.55)
      } else {
        alpha[i] = 0
        size[i] = 0
        pos[i * 3 + 1] = -9999
      }
    }
    geo.attributes.position.needsUpdate = true
    geo.attributes.aAlpha.needsUpdate = true
    geo.attributes.aSize.needsUpdate = true
    points.visible = any
  }

  function reset() {
    emitAcc = 0
    for (let i = 0; i < MAX; i++) {
      state[i].life = 0
      alpha[i] = 0
      size[i] = 0
      pos[i * 3 + 1] = -9999
    }
    geo.attributes.position.needsUpdate = true
    geo.attributes.aAlpha.needsUpdate = true
    geo.attributes.aSize.needsUpdate = true
    points.visible = false
  }

  return { points, update, reset, material: mat }
}