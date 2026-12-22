// Procedural terrain surface: smoother visual mesh + high-resolution alpine
// albedo texture (meadow / rock / snow) + a micro-detail bump map.
//
// The physics terrain stays a 200x200 grid of 2 m cells; only the rendered
// surface and its colours are enriched. Coordinates match the height grid:
// UV u = (x + extent) / 2/extent, v = (z + extent) / 2/extent; textures use
// flipY=false so row 0 maps to z = -extent.

import * as THREE from 'three'

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function mix3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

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
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz)
}

function fbm(x, z, oct = 4) {
  let amp = 0.5
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * freq, z * freq)
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / norm
}

function makeSampler(grid, extent) {
  const N = grid.length
  const span = 2 * extent
  return (x, z) => {
    const fx = clamp01((x + extent) / span) * (N - 1)
    const fz = clamp01((z + extent) / span) * (N - 1)
    const i0 = Math.min(N - 2, Math.floor(fx))
    const j0 = Math.min(N - 2, Math.floor(fz))
    const tx = fx - i0
    const tz = fz - j0
    const h00 = grid[i0][j0]
    const h10 = grid[i0 + 1][j0]
    const h01 = grid[i0][j0 + 1]
    const h11 = grid[i0 + 1][j0 + 1]
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz)
  }
}

function sampleSlope(heightAt, x, z) {
  const d = 2.0
  const gx = (heightAt(x + d, z) - heightAt(x - d, z)) / (2 * d)
  const gz = (heightAt(x, z + d) - heightAt(x, z - d)) / (2 * d)
  return Math.hypot(gx, gz)
}

export function buildTerrainGeometry(grid, extent, upsample = 2) {
  const N = grid.length
  const seg = Math.max(2, Math.round((N - 1) * upsample))
  const size = extent * 2
  const heightAt = makeSampler(grid, extent)
  const verts = (seg + 1) * (seg + 1)
  const pos = new Float32Array(verts * 3)
  const uv = new Float32Array(verts * 2)
  const idx = new Uint32Array(seg * seg * 6)

  let p = 0
  let t = 0
  for (let j = 0; j <= seg; j++) {
    const z = -extent + (size * j) / seg
    const v = j / seg
    for (let i = 0; i <= seg; i++) {
      const x = -extent + (size * i) / seg
      pos[p++] = x
      pos[p++] = heightAt(x, z)
      pos[p++] = z
      uv[t++] = i / seg
      uv[t++] = v
    }
  }
  let k = 0
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i
      const b = a + 1
      const c = a + seg + 1
      const d = c + 1
      // up-facing winding (x right, z down the grid)
      idx[k++] = a
      idx[k++] = c
      idx[k++] = b
      idx[k++] = b
      idx[k++] = c
      idx[k++] = d
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()
  return geo
}

/**
 * Alpine surface textures. Returns { map, bump } as DataTextures.
 * Albedo 1024² (~0.39 m/px), bump 512² tiled.
 */
export function makeTerrainTextures(grid, extent) {
  const heightAt = makeSampler(grid, extent)
  const N = grid.length
  let hmax = 0
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) hmax = Math.max(hmax, grid[i][j])
  hmax = hmax || 1

  const S = 1024
  const span = 2 * extent
  const mapData = new Uint8Array(S * S * 4)

  const grassDeep = [40, 78, 46]
  const grassMid = [90, 126, 66]
  const grassDry = [134, 138, 86]
  const rockDark = [96, 88, 78]
  const rockMid = [134, 122, 104]
  const rockLight = [170, 156, 134]
  const moss = [66, 92, 54]
  const snowShade = [214, 224, 230]
  const snowLight = [246, 249, 247]

  let o = 0
  for (let row = 0; row < S; row++) {
    const z = -extent + (span * (row + 0.5)) / S
    for (let col = 0; col < S; col++) {
      const x = -extent + (span * (col + 0.5)) / S
      const h = heightAt(x, z)
      const elev = h / hmax
      const slope = sampleSlope(heightAt, x, z)

      const nBig = fbm(x * 0.011 + 3.1, z * 0.011 - 1.7, 4)
      const nMid = fbm(x * 0.043 - 7.2, z * 0.043 + 2.4, 3)
      const nFine = fbm(x * 0.21 + 11.3, z * 0.21 - 5.8, 2)
      const nGrain = fbm(x * 0.72 - 3.4, z * 0.72 + 8.1, 2)

      // meadow: deeper in valleys, lighter/drier on open shelves
      let grass = mix3(grassDeep, grassMid, clamp01(0.25 + nMid * 0.9))
      grass = mix3(grass, grassDry, clamp01((nFine - 0.42) * 1.5) * 0.55)

      // This terrain is steep everywhere (mean slope ~1.5, so slope alone cannot
  // decide rock vs meadow). Rock is driven by elevation + large noise patches
  // with extra weight on the steepest walls; forested slopes stay green.
      let rockMask = clamp01((elev - 0.68) * 3.6 + (slope - 1.9) * 0.9 + (nBig - 0.5) * 1.7)
      rockMask = clamp01(rockMask + clamp01((nFine - 0.72) * 3.2) * 0.35)
      // exposed strata banding
      const band = clamp01(0.5 + 0.32 * Math.sin(h * 0.22 + nBig * 7.0) + (nMid - 0.5) * 0.7)
      let rock = mix3(rockDark, rockMid, band)
      rock = mix3(rock, rockLight, clamp01((nFine - 0.55) * 2.2) * 0.7)
      rock = mix3(rock, moss, clamp01((1.9 - slope) * 0.9) * clamp01(1.15 - elev) * 0.5)

      // snowline: noise-broken caps, thinner on steep faces
      let snowMask = clamp01((elev - 0.79 + (nBig - 0.5) * 0.18 + (nMid - 0.5) * 0.08) / 0.075)
      snowMask *= clamp01(1 - (slope - 1.7) * 0.8)
      snowMask = clamp01(snowMask)
      let snow = mix3(snowShade, snowLight, clamp01(0.35 + (nMid - 0.5) * 0.9 + (nFine - 0.5) * 0.5))

      let c = mix3(grass, rock, rockMask)
      c = mix3(c, snow, snowMask)
      const grain = (nGrain - 0.5) * 18
      const r = Math.max(0, Math.min(255, Math.round(c[0] + grain)))
      const g = Math.max(0, Math.min(255, Math.round(c[1] + grain)))
      const b = Math.max(0, Math.min(255, Math.round(c[2] + grain)))
      mapData[o++] = r
      mapData[o++] = g
      mapData[o++] = b
      mapData[o++] = 255
    }
  }
  const map = new THREE.DataTexture(mapData, S, S, THREE.RGBAFormat)
  map.colorSpace = THREE.SRGBColorSpace
  map.flipY = false
  map.wrapS = THREE.ClampToEdgeWrapping
  map.wrapT = THREE.ClampToEdgeWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true

  // micro-detail bump (tiled): rocky grain near slopes + grass clump noise
  const B = 512
  const bumpData = new Uint8Array(B * B * 4)
  o = 0
  for (let row = 0; row < B; row++) {
    const z = -extent + (span * (row + 0.5)) / B
    for (let col = 0; col < B; col++) {
      const x = -extent + (span * (col + 0.5)) / B
      const a = fbm(x * 0.75 + 4.2, z * 0.75 - 8.7, 3)
      const b = fbm(x * 2.3 - 1.1, z * 2.3 + 6.4, 2)
      const v = Math.max(0, Math.min(255, Math.round(128 + (a - 0.5) * 120 + (b - 0.5) * 70)))
      bumpData[o++] = v
      bumpData[o++] = v
      bumpData[o++] = v
      bumpData[o++] = 255
    }
  }
  const bump = new THREE.DataTexture(bumpData, B, B, THREE.RGBAFormat)
  bump.flipY = false
  bump.wrapS = THREE.RepeatWrapping
  bump.wrapT = THREE.RepeatWrapping
  bump.repeat.set(8, 8)
  bump.magFilter = THREE.LinearFilter
  bump.minFilter = THREE.LinearMipmapLinearFilter
  bump.generateMipmaps = true
  bump.needsUpdate = true

  return { map, bump }
}