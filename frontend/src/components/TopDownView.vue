<template>
  <div class="topview">
    <canvas ref="canvasRef"></canvas>
    <div class="cap" v-if="showCaption && minClearance != null">
      三维最小间距 {{ minClearance.toFixed(1) }} m
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'

const props = defineProps({
  trees: { type: Array, default: () => [] },
  buildings: { type: Array, default: () => [] },
  nfz: { type: Array, default: () => [] },
  path: { type: Array, default: () => [] },
  start: { type: Array, default: null },
  goal: { type: Array, default: null },
  safety: { type: Number, default: 5 },
  extent: { type: Number, default: 100 },
  minClearance: { type: Number, default: null },
  current: { type: Object, default: null },
  birdsCurrent: { type: Array, default: () => [] },
  showCaption: { type: Boolean, default: true },
})

const canvasRef = ref(null)
let observer = null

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

  const extent = props.extent || 100
  const pad = 30
  const size = Math.min(w, h) - pad * 2
  const scale = size / (extent * 2)
  const cx = w / 2
  const cy = h / 2
  const toPx = (x, z) => [cx + x * scale, cy + z * scale]

  // frame
  ctx.strokeStyle = '#d3dfe8'
  ctx.lineWidth = 1
  ctx.strokeRect(cx - extent * scale, cy - extent * scale, extent * 2 * scale, extent * 2 * scale)

  // no-fly zones
  for (const n of props.nfz || []) {
    const [px, pz] = toPx(n[0], n[1])
    ctx.beginPath()
    ctx.arc(px, pz, n[2] * scale, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(214, 79, 79, 0.09)'
    ctx.fill()
    ctx.save()
    ctx.setLineDash([5, 4])
    ctx.strokeStyle = 'rgba(196, 70, 70, 0.8)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.restore()
  }

  // buildings
  ctx.fillStyle = '#8b9aa8'
  for (const b of props.buildings || []) {
    const [px, pz] = toPx(b[0], b[1])
    ctx.beginPath()
    ctx.arc(px, pz, b[3] * scale, 0, Math.PI * 2)
    ctx.fill()
  }

  // trees
  ctx.fillStyle = '#6a9d6e'
  for (const t of props.trees || []) {
    const [px, pz] = toPx(t[0], t[1])
    ctx.beginPath()
    ctx.arc(px, pz, t[3] * scale, 0, Math.PI * 2)
    ctx.fill()
  }

  // inflated safety circles
  ctx.save()
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(196, 88, 74, 0.48)'
  ctx.lineWidth = 1
  for (const t of props.trees || []) {
    const [px, pz] = toPx(t[0], t[1])
    ctx.beginPath()
    ctx.arc(px, pz, (t[3] + props.safety) * scale, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  // path
  if (props.path?.length > 1) {
    ctx.beginPath()
    props.path.forEach((p, i) => {
      const [px, pz] = toPx(p[0], p[2])
      if (i === 0) ctx.moveTo(px, pz)
      else ctx.lineTo(px, pz)
    })
    ctx.strokeStyle = '#0b9b93'
    ctx.lineWidth = 2.5
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  // live birds
  const bR = Math.max(2.6, size * 0.004)
  for (const b of props.birdsCurrent || []) {
    const [px, pz] = toPx(b.x, b.z)
    ctx.beginPath()
    ctx.arc(px, pz, bR, 0, Math.PI * 2)
    ctx.fillStyle = '#d94a5c'
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // start / goal
  const mark = (p, color) => {
    if (!p) return
    const [px, pz] = toPx(p[0], p[1])
    ctx.beginPath()
    ctx.arc(px, pz, 6, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.stroke()
  }
  mark(props.start, '#17966b')
  mark(props.goal, '#d94f4f')

  // live UAV marker (arrow = heading)
  if (props.current) {
    const [px, pz] = toPx(props.current.x, props.current.z)
    const r = Math.max(7, size * 0.011)
    const h = props.current.heading || { x: 0, z: 1 }
    const n = Math.hypot(h.x, h.z) || 1
    const ux = h.x / n
    const uz = h.z / n
    ctx.save()
    ctx.beginPath()
    ctx.arc(px, pz, r * 1.9, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(11, 155, 147, 0.16)'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(px, pz, r * 1.25, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(11, 155, 147, 0.85)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(px + ux * r * 2.7, pz + uz * r * 2.7)
    ctx.lineTo(px - ux * r * 1.1 - uz * r * 0.85, pz - uz * r * 1.1 + ux * r * 0.85)
    ctx.lineTo(px - ux * r * 1.1 + uz * r * 0.85, pz - uz * r * 1.1 - ux * r * 0.85)
    ctx.closePath()
    ctx.fillStyle = '#0a7f78'
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(px, pz, r * 0.42, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.restore()
  }
}

onMounted(() => {
  draw()
  observer = new ResizeObserver(draw)
  observer.observe(canvasRef.value.parentElement)
})

watch(
  () => [props.trees, props.buildings, props.nfz, props.path, props.start, props.goal, props.safety, props.current, props.birdsCurrent],
  draw,
  { deep: true }
)

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.topview {
  position: relative;
  width: 100%;
  height: 100%;
}
canvas {
  display: block;
}
.cap {
  position: absolute;
  left: 14px;
  bottom: 12px;
  font-size: 12px;
  color: #0a7a58;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #d8e4eb;
  padding: 5px 10px;
  border-radius: 7px;
  box-shadow: 0 4px 12px rgba(20, 45, 65, 0.08);
}
</style>