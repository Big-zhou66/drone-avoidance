<template>
  <div class="profile">
    <canvas ref="canvasRef"></canvas>
    <div class="cap" v-if="stats">最小净空 {{ stats.min.toFixed(1) }} m · 平均 {{ stats.avg.toFixed(1) }} m</div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'

const props = defineProps({
  trajectory: { type: Array, default: () => [] },
  terrain: { type: Object, default: null },
  start: { type: Array, default: null },
  goal: { type: Array, default: null },
})

const canvasRef = ref(null)
let observer = null

function terrainH(x, z) {
  const grid = props.terrain?.heights
  if (!grid) return 0
  const N = grid.length
  const ext = props.terrain.extent
  const gi = Math.min(N - 1, Math.max(0, Math.round(((x + ext) / (2 * ext)) * (N - 1))))
  const gj = Math.min(N - 1, Math.max(0, Math.round(((z + ext) / (2 * ext)) * (N - 1))))
  return grid[gi][gj]
}

const series = computed(() => {
  const pts = props.trajectory || []
  if (pts.length < 2) return []
  const out = []
  let dist = 0
  let prev = pts[0]
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    if (i > 0) dist += Math.hypot(p[0] - prev[0], p[2] - prev[2])
    out.push({ d: dist, y: p[1], ground: terrainH(p[0], p[2]) })
    prev = p
  }
  return out
})

const stats = computed(() => {
  const s = series.value
  if (!s.length) return null
  let min = Infinity
  let sum = 0
  for (const p of s) {
    const c = p.y - p.ground
    if (c < min) min = c
    sum += c
  }
  return { min, avg: sum / s.length }
})

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const parent = canvas.parentElement
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = parent.clientWidth
  const h = parent.clientHeight
  if (w < 10 || h < 10) return
  canvas.width = w * dpr
  canvas.height = h * dpr
  canvas.style.width = w + 'px'
  canvas.style.height = h + 'px'
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#081017'
  ctx.fillRect(0, 0, w, h)

  const s = series.value
  if (s.length < 2) return

  const padL = 52, padR = 18, padT = 18, padB = 34
  const pw = w - padL - padR
  const ph = h - padT - padB
  const total = s[s.length - 1].d
  let maxY = 0
  for (const p of s) maxY = Math.max(maxY, p.y, p.ground)
  maxY = Math.ceil(maxY / 10) * 10 + 10

  const X = (d) => padL + (d / total) * pw
  const Y = (y) => padT + ph - (y / maxY) * ph

  // grid
  ctx.strokeStyle = '#16232f'
  ctx.lineWidth = 1
  for (let k = 0; k <= 4; k++) {
    const yv = (maxY * k) / 4
    const y = Y(yv)
    ctx.beginPath()
    ctx.moveTo(padL, y)
    ctx.lineTo(padL + pw, y)
    ctx.stroke()
    ctx.fillStyle = '#5f7686'
    ctx.font = '11px Microsoft YaHei'
    ctx.fillText(`${yv.toFixed(0)} m`, 6, y + 4)
  }

  // terrain fill
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.ground)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.lineTo(X(total), Y(0))
  ctx.lineTo(X(0), Y(0))
  ctx.closePath()
  ctx.fillStyle = '#26382b'
  ctx.fill()

  // terrain line
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.ground)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#4f6b52'
  ctx.lineWidth = 1.5
  ctx.stroke()

  // clearance fill
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.y)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  for (let i = s.length - 1; i >= 0; i--) {
    ctx.lineTo(X(s[i].d), Y(s[i].ground))
  }
  ctx.closePath()
  ctx.fillStyle = 'rgba(56, 226, 208, 0.16)'
  ctx.fill()

  // flight line
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.y)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#38e2d0'
  ctx.lineWidth = 2.2
  ctx.stroke()

  // axis labels
  ctx.fillStyle = '#5f7686'
  ctx.font = '11px Microsoft YaHei'
  ctx.fillText('0', padL - 4, padT + ph + 18)
  ctx.fillText(`${total.toFixed(0)} m`, padL + pw - 32, padT + ph + 18)
  ctx.fillText('沿航迹累计距离', padL + pw / 2 - 40, padT + ph + 24)
}

onMounted(() => {
  draw()
  observer = new ResizeObserver(draw)
  observer.observe(canvasRef.value.parentElement)
})

watch(() => [props.trajectory, props.terrain], draw, { deep: true })

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.profile { position: relative; width: 100%; height: 100%; }
canvas { display: block; }
.cap {
  position: absolute; left: 14px; bottom: 12px;
  font-size: 12px; color: #3ddc97;
  background: rgba(8, 16, 23, 0.8); padding: 5px 10px; border-radius: 6px;
}
</style>