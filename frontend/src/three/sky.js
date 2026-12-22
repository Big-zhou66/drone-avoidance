// Equirectangular alpine sky for the 3D scene: vertical gradient, broken
// cumulus layer, warm sun glow. 1024x512 is enough for a background and much
// nicer than a 4-pixel gradient.

import * as THREE from 'three'

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

function vnoise(x, z) {
  const x0 = Math.floor(x)
  const z0 = Math.floor(z)
  const fx = x - x0
  const fz = z - z0
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = hash2(x0, z0)
  const b = hash2(x0 + 1, z0)
  const c = hash2(x0, z0 + 1)
  const d = hash2(x0 + 1, z0 + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}

function fbm(x, z, oct = 5) {
  let amp = 0.5
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * freq, z * freq)
    norm += amp
    amp *= 0.5
    freq *= 2.07
  }
  return sum / norm
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix = (a, b, t) => a + (b - a) * t

export function makeAlpineSky() {
  const W = 1024
  const H = 512
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')
  const img = ctx.createImageData(W, H)
  const data = img.data

  // sun direction matches the directional light (-120, 360, 90)
  const sl = Math.hypot(-120, 360, 90)
  const sx = -120 / sl
  const sy = 360 / sl
  const sz = 90 / sl

  const zenith = [14, 48, 98]
  const upper = [40, 104, 168]
  const mid = [80, 148, 204]
  const horizon = [150, 198, 232]
  const warm = [248, 224, 190]
  const cloudDark = [126, 148, 168]
  const cloudLight = [248, 251, 253]
  // below the horizon: distant blue-grey haze (close cameras are pitched down
// and see this band, so it must read as atmosphere, not a dark void)
  const below = [132, 162, 188]

  let o = 0
  for (let row = 0; row < H; row++) {
    const v = 1 - (row + 0.5) / H
    const elev = (v - 0.5) * Math.PI
    const dy = Math.sin(elev)
    const ce = Math.cos(elev)
    for (let col = 0; col < W; col++) {
      const u = (col + 0.5) / W
      const lam = (u - 0.5) * Math.PI * 2
      const dx = Math.cos(lam) * ce
      const dz = Math.sin(lam) * ce

      // elevation gradient
      let c
      if (dy >= 0.42) c = [...zenith]
      else if (dy >= 0.2) {
        const t = smoothstep(0.42, 0.2, dy)
        c = [mix(zenith[0], upper[0], t), mix(zenith[1], upper[1], t), mix(zenith[2], upper[2], t)]
      } else if (dy >= 0.06) {
        const t = smoothstep(0.2, 0.06, dy)
        c = [mix(upper[0], mid[0], t), mix(upper[1], mid[1], t), mix(upper[2], mid[2], t)]
      } else if (dy >= -0.02) {
        const t = smoothstep(0.06, -0.02, dy)
        c = [mix(mid[0], horizon[0], t), mix(mid[1], horizon[1], t), mix(mid[2], horizon[2], t)]
      } else {
        const t = smoothstep(-0.02, -0.2, dy)
        c = [mix(horizon[0], below[0], t), mix(horizon[1], below[1], t), mix(horizon[2], below[2], t)]
      }

      // subtle atmospheric mottling so low-angle / below-horizon background is
      // not a single flat fill
      const hazeVar = (fbm(dx * 2.4 + 9.2, dz * 2.4 - 4.6, 3) - 0.5) * 18
      c[0] += hazeVar
      c[1] += hazeVar
      c[2] += hazeVar * 0.85

      // warm glow near the sun
      const sunDot = dx * sx + dy * sy + dz * sz
      const glow = Math.pow(clamp01(sunDot), 14) * 0.55 + Math.pow(clamp01(sunDot), 120) * 0.9
      c[0] = mix(c[0], warm[0], clamp01(glow))
      c[1] = mix(c[1], warm[1], clamp01(glow))
      c[2] = mix(c[2], warm[2], clamp01(glow))

      // cloud deck: project direction onto a virtual plane, only above horizon
      if (dy > 0.015) {
        const k = 1.0 / (dy + 0.16)
        const px = dx * k
        const pz = dz * k
        const n = fbm(px * 1.45 + 3.1, pz * 1.45 - 2.3, 5)
        const n2 = fbm(px * 3.6 - 5.7, pz * 3.6 + 1.9, 4)
        const cover = smoothstep(0.58, 0.78, n + (n2 - 0.5) * 0.2)
        // keep the horizon band clear so low camera angles see blue sky
        const horizonFade = smoothstep(0.085, 0.24, dy)
        const cloud = cover * horizonFade
        if (cloud > 0.001) {
          const lit = clamp01(0.35 + (n2 - 0.45) * 1.4 + clamp01(sunDot) * 0.4)
          const cc = [
            mix(cloudDark[0], cloudLight[0], lit),
            mix(cloudDark[1], cloudLight[1], lit),
            mix(cloudDark[2], cloudLight[2], lit),
          ]
          const a = cloud * 0.78
          c[0] = mix(c[0], cc[0], a)
          c[1] = mix(c[1], cc[1], a)
          c[2] = mix(c[2], cc[2], a)
        }
      }

      // sun disc + inner halo
      const disc = smoothstep(0.99935, 0.99992, sunDot)
      c[0] = mix(c[0], 255, disc)
      c[1] = mix(c[1], 249, disc)
      c[2] = mix(c[2], 232, disc)

      // slight horizon haze band
      const haze = Math.exp(-Math.pow((dy - 0.02) / 0.09, 2)) * 0.1
      c[0] = mix(c[0], horizon[0], haze)
      c[1] = mix(c[1], horizon[1], haze)
      c[2] = mix(c[2], horizon[2], haze)

      data[o++] = Math.max(0, Math.min(255, Math.round(c[0])))
      data[o++] = Math.max(0, Math.min(255, Math.round(c[1])))
      data[o++] = Math.max(0, Math.min(255, Math.round(c[2])))
      data[o++] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  const tex = new THREE.CanvasTexture(cv)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  return tex
}