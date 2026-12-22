<template>
  <div class="profile">
    <canvas ref="canvasRef"></canvas>
    <div class="cap" v-if="showCaption && stats">最小离地高度 {{ stats.min.toFixed(1) }} m · 平均 {{ stats.avg.toFixed(1) }} m</div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'

const props = defineProps({
  trajectory: { type: Array, default: () => [] },
  terrain: { type: Object, default: null },
  start: { type: Array, default: null },
  goal: { type: Array, default: null },
  current: { type: Object, default: null },
  showCaption: { type: Boolean, default: true },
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
    out.push({ d: dist, y: p[1], ground: terrainH(p[0], p[2]), x: p[0], z: p[2] })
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
  ctx.fillStyle = '#f8fbfd'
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
  ctx.strokeStyle = '#e2ebf1'
  ctx.lineWidth = 1
  for (let k = 0; k <= 4; k++) {
    const yv = (maxY * k) / 4
    const y = Y(yv)
    ctx.beginPath()
    ctx.moveTo(padL, y)
    ctx.lineTo(padL + pw, y)
    ctx.stroke()
    ctx.fillStyle = '#6d8291'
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
  ctx.fillStyle = '#d7e6d2'
  ctx.fill()

  // terrain line
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.ground)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#7da57f'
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
  ctx.fillStyle = 'rgba(11, 155, 147, 0.14)'
  ctx.fill()

  // flight line
  ctx.beginPath()
  s.forEach((p, i) => {
    const x = X(p.d)
    const y = Y(p.y)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#0b9b93'
  ctx.lineWidth = 2.2
  ctx.stroke()

  // current UAV marker
  if (props.current) {
    const cur = props.current
    let bestI = 0
    let bestD = Infinity
    s.forEach((p, i) => {
      const dd = Math.hypot(p.x - cur.x, p.z - cur.z)
      if (dd < bestD) {
        bestD = dd
        bestI = i
      }
    })
    const cp = s[bestI]
    const cx = X(cp.d)
    const cy = Y(cur.y)
    ctx.save()
    ctx.setLineDash([4, 4])
    ctx.strokeStyle = 'rgba(20, 60, 80, 0.42)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx, padT)
    ctx.lineTo(cx, padT + ph)
    ctx.stroke()
    ctx.restore()
    ctx.beginPath()
    ctx.arc(cx, cy, 6, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = '#0a5f5a'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2)
    ctx.fillStyle = '#0b9b93'
    ctx.fill()
  }

  // axis labels
  ctx.fillStyle = '#6d8291'
  ctx.font = '11px Microsoft YaHei'
  ctx.fillText('0', padL - 4, padT + ph + 18)
  ctx.fillText(`${total.toFixed(0)} m`, padL + pw - 32, padT + ph + 18)
}

onMounted(() => {
  draw()
  observer = new ResizeObserver(draw)
  observer.observe(canvasRef.value.parentElement)
})

watch(() => [props.trajectory, props.terrain, props.current], draw, { deep: true })

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.profile { position: relative; width: 100%; height: 100%; }
canvas { display: block; }
.cap {
  position: absolute; left: 14px; bottom: 12px;
  font-size: 12px; color: #0a7a58;
  background: rgba(255, 255, 255, 0.92); border: 1px solid #d8e4eb;
  padding: 5px 10px; border-radius: 7px;
  box-shadow: 0 4px 12px rgba(20, 45, 65, 0.08);
}
</style>