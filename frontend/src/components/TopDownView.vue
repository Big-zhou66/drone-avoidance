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
  padding: { type: Number, default: 30 },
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
  const pad = Math.max(8, Number(props.padding) || 30)
  const size = Math.min(w, h) - pad * 2
  const cx = w / 2
  const cy = h / 2
  // Fit the view to the actual mission content (path + obstacles + birds) so
  // scenario levels clustered near one corner of the 400 m map are not tiny
  // specks in an almost-empty square. Falls back to the terrain extent alone.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  const addPt = (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  for (const p of props.path || []) addPt(p[0], p[2])
  for (const t of props.trees || []) addPt(t[0], t[1])
  for (const b of props.buildings || []) addPt(b[0], b[1])
  for (const n of props.nfz || []) { addPt(n[0] - n[2], n[1] - n[2]); addPt(n[0] + n[2], n[1] + n[2]) }
  if (props.start) addPt(props.start[0], props.start[1])
  if (props.goal) addPt(props.goal[0], props.goal[1])
  if (props.current) addPt(props.current.x, props.current.z)
  for (const b of props.birdsCurrent || []) addPt(b.x, b.z)
  let centerX = 0
  let centerZ = 0
  let viewExtent = extent
  if (Number.isFinite(minX)) {
    const margin = 14
    minX -= margin; maxX += margin; minZ -= margin; maxZ += margin
    centerX = (minX + maxX) / 2
    centerZ = (minZ + maxZ) / 2
    viewExtent = Math.max(12, (maxX - minX) / 2, (maxZ - minZ) / 2)
  }
  const scale = size / (viewExtent * 2)
  const toPx = (x, z) => [cx + (x - centerX) * scale, cy + (z - centerZ) * scale]

  // frame
  ctx.strokeStyle = '#d3dfe8'
  ctx.lineWidth = 1
  ctx.strokeRect(cx - viewExtent * scale, cy - viewExtent * scale, viewExtent * 2 * scale, viewExtent * 2 * scale)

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

  // live birds (drawn on top of the UAV marker so a 7-9 m hover pass is not
  // hidden under the UAV halo); a dashed tether + distance shows the conflict.
  const bR = Math.max(3.4, size * 0.0046)
  const cur = props.current
  for (const b of props.birdsCurrent || []) {
    const [px, pz] = toPx(b.x, b.z)
    let dist = null
    if (cur) {
      const [cx2, cz2] = toPx(cur.x, cur.z)
      dist = Math.hypot(cur.x - b.x, cur.z - b.z)
      if (dist < 22) {
        ctx.save()
        ctx.setLineDash([4, 3])
        ctx.strokeStyle = 'rgba(190, 64, 80, 0.75)'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(cx2, cz2)
        ctx.lineTo(px, pz)
        ctx.stroke()
        ctx.restore()
      }
    }
    const vx = Number(b.vx) || 0
    const vz = Number(b.vz) || 0
    const vn = Math.hypot(vx, vz)
    ctx.save()
    ctx.beginPath()
    ctx.arc(px, pz, bR + 2.2, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.fill()
    ctx.beginPath()
    if (vn > 0.3) {
      // small bird chevron pointing along its velocity
      const ux = vx / vn
      const uz = vz / vn
      const sx = -uz
      const sz = ux
      ctx.moveTo(px + ux * bR * 1.8, pz + uz * bR * 1.8)
      ctx.lineTo(px - ux * bR * 1.1 + sx * bR * 1.15, pz - uz * bR * 1.1 + sz * bR * 1.15)
      ctx.lineTo(px - ux * bR * 0.45, pz - uz * bR * 0.45)
      ctx.lineTo(px - ux * bR * 1.1 - sx * bR * 1.15, pz - uz * bR * 1.1 - sz * bR * 1.15)
      ctx.closePath()
    } else {
      ctx.arc(px, pz, bR, 0, Math.PI * 2)
    }
    ctx.fillStyle = '#b83a48'
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.2
    ctx.stroke()
    if (dist !== null && dist < 22) {
      ctx.font = '600 11px ui-monospace, Consolas, monospace'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const label = `${dist.toFixed(1)} m`
      const tx = px + 10
      const ty = pz - 10
      const tw = ctx.measureText(label).width
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
      ctx.beginPath()
      ctx.roundRect(tx - 4, ty - 8, tw + 8, 16, 4)
      ctx.fill()
      ctx.fillStyle = '#a32f40'
      ctx.fillText(label, tx, ty)
    }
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