<script setup>
import { ref, reactive, onMounted, onBeforeUnmount, watch } from 'vue'

const COLS = 40
const ROWS = 26
const CELL = 22
const W = COLS * CELL
const H = ROWS * CELL

const canvasRef = ref(null)
const mode = ref('wall')
const playing = ref(false)
const showF = ref(true)
const speed = ref(18)

const stepIdx = ref(0)
const totalSteps = ref(0)
const hasRun = ref(false)
const statusText = ref('未运行')

const stats = reactive({ expanded: 0, open: 0, pathLen: '—', ms: '—' })

const walls = new Uint8Array(COLS * ROWS)
const cellIndex = (c, r) => r * COLS + c
let start = cellIndex(3, ROWS - 5)
let goal = cellIndex(COLS - 4, 4)

let ctx = null
let dpr = 1
let drawing = false
let search = null
let timer = 0
let autoDemo = false

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
]

class MinHeap {
  constructor() { this.items = [] }
  push(f, idx) {
    const a = this.items
    a.push([f, idx])
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p][0] <= a[i][0]) break
      const t = a[p]; a[p] = a[i]; a[i] = t
      i = p
    }
  }
  pop() {
    const a = this.items
    const top = a[0]
    const last = a.pop()
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1, r = l + 1
        let m = i
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === i) break
        const t = a[m]; a[m] = a[i]; a[i] = t
        i = m
      }
    }
    return top
  }
  get size() { return this.items.length }
}

function heuristic(a, b) {
  const dx = Math.abs((a % COLS) - (b % COLS))
  const dy = Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS))
  return Math.abs(dx - dy) + Math.SQRT2 * Math.min(dx, dy)
}

function runSearch(instant = false, animate = false) {
  stopPlay()
  const N = COLS * ROWS
  const t0 = performance.now()
  const g = new Float64Array(N).fill(Infinity)
  const f = new Float64Array(N).fill(Infinity)
  const parent = new Int32Array(N).fill(-1)
  const order = []
  const closedAt = new Int32Array(N).fill(-1)
  const open = new Map()
  const snaps = []
  const heap = new MinHeap()
  let peakOpen = 0

  const snap = () => {
    const arr = new Int32Array(open.size * 2)
    let p = 0
    for (const [k, v] of open) { arr[p++] = k; arr[p++] = Math.round(v * 10) }
    return arr
  }

  g[start] = 0
  f[start] = heuristic(start, goal)
  heap.push(f[start], start)
  open.set(start, f[start])
  peakOpen = open.size
  snaps.push(snap())

  let found = false
  while (heap.size) {
    const [fv, cur] = heap.pop()
    if (closedAt[cur] >= 0 || !open.has(cur)) continue
    if (fv > open.get(cur) + 1e-6) continue

    if (cur === goal) {
      order.push(cur)
      closedAt[cur] = order.length - 1
      found = true
      break
    }
    order.push(cur)
    closedAt[cur] = order.length - 1
    open.delete(cur)

    const cc = cur % COLS, cr = Math.floor(cur / COLS)
    for (const [dc, dr, cost] of DIRS) {
      const nc = cc + dc, nr = cr + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      const ni = cellIndex(nc, nr)
      if (walls[ni] || closedAt[ni] >= 0) continue
      if (dc !== 0 && dr !== 0) {
        if (walls[cellIndex(cc + dc, cr)] || walls[cellIndex(cc, cr + dr)]) continue
      }
      const ng = g[cur] + cost
      if (ng < g[ni]) {
        g[ni] = ng
        f[ni] = ng + heuristic(ni, goal)
        parent[ni] = cur
        open.set(ni, f[ni])
        heap.push(f[ni], ni)
      }
    }
    if (open.size > peakOpen) peakOpen = open.size
    snaps.push(snap())
  }

  while (snaps.length < order.length + 1) snaps.push(snap())

  let path = []
  if (found) {
    for (let cur = goal; cur !== -1; cur = parent[cur]) path.push(cur)
    path.reverse()
  }

  search = { order, closedAt, snaps, g, f, path, found }
  totalSteps.value = order.length
  stepIdx.value = instant ? order.length : 0
  hasRun.value = true
  stats.expanded = order.length
  stats.open = peakOpen
  stats.pathLen = found ? path.length - 1 : '—'
  stats.ms = (performance.now() - t0).toFixed(1)
  statusText.value = instant ? (found ? '找到路径' : '无解') : '搜索中…'
  draw()

  if (animate && order.length) playFrom(0)
}

function finishAnimation() {
  stopPlay()
  stepIdx.value = totalSteps.value
  statusText.value = search && search.found ? '找到路径' : '无解'
  draw()
}

function tick() {
  if (!search) return stopPlay()
  if (stepIdx.value < totalSteps.value) {
    stepIdx.value += 1
    draw()
  } else {
    finishAnimation()
  }
}

function playFrom(from) {
  stopPlay()
  if (!search) return
  if (from >= totalSteps.value) return finishAnimation()
  stepIdx.value = from
  playing.value = true
  statusText.value = '搜索中…'
  const delay = Math.max(2, Math.round(420 / Math.max(1, speed.value)))
  timer = window.setInterval(tick, delay)
}

function stopPlay() {
  if (timer) { clearInterval(timer); timer = 0 }
  playing.value = false
}

function togglePlay() {
  if (!hasRun.value || !search) return
  if (playing.value) return stopPlay()
  if (stepIdx.value >= totalSteps.value) return playFrom(0)
  playFrom(stepIdx.value)
}

function stepOnce() {
  if (!hasRun.value || !search) return
  stopPlay()
  if (stepIdx.value < totalSteps.value) {
    stepIdx.value += 1
    statusText.value = '搜索中…'
    draw()
  } else {
    statusText.value = search.found ? '找到路径' : '无解'
    draw()
  }
}

function resetSearch() {
  stopPlay()
  search = null
  stepIdx.value = 0
  totalSteps.value = 0
  hasRun.value = false
  statusText.value = '未运行'
  stats.expanded = 0
  stats.open = 0
  stats.pathLen = '—'
  stats.ms = '—'
}

function afterEdit() {
  resetSearch()
  draw()
}

function draw() {
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#f8fbfd'
  ctx.fillRect(0, 0, W, H)

  const s = search
  let openSet = null
  if (s) {
    const arr = s.snaps[Math.min(stepIdx.value, s.snaps.length - 1)]
    openSet = new Set()
    for (let i = 0; i < arr.length; i += 2) openSet.add(arr[i])
  }
  const latest = s && stepIdx.value > 0 ? s.order[stepIdx.value - 1] : -1
  const done = s && stepIdx.value >= totalSteps.value

  ctx.font = '9px ui-monospace, Consolas, monospace'
  ctx.textAlign = 'center'
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = cellIndex(c, r)
      const x = c * CELL, y = r * CELL
      let fill = '#ffffff'
      if (walls[i]) fill = '#4f6f8a'
      else if (s) {
        const closed = s.closedAt[i] >= 0 && s.closedAt[i] < stepIdx.value
        if (closed) fill = '#d6e6f0'
        else if (openSet.has(i)) fill = '#a9dce8'
      }
      ctx.fillStyle = fill
      ctx.fillRect(x, y, CELL, CELL)
      ctx.strokeStyle = '#e3ecf2'
      ctx.lineWidth = 1
      ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1)

      if (showF.value && s && !walls[i] && s.f[i] < Infinity) {
        const closed = s.closedAt[i] >= 0 && s.closedAt[i] < stepIdx.value
        if (closed || openSet.has(i)) {
          ctx.fillStyle = closed ? 'rgba(63, 92, 112, 0.62)' : '#0b6570'
          ctx.fillText(Math.round(s.f[i]), x + CELL / 2, y + CELL / 2 + 3)
        }
      }
    }
  }

  if (s && s.found && done) {
    ctx.beginPath()
    s.path.forEach((i, k) => {
      const x = (i % COLS) * CELL + CELL / 2
      const y = Math.floor(i / COLS) * CELL + CELL / 2
      if (k === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.strokeStyle = '#f0b42c'
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.fillStyle = '#f0b42c'
    s.path.forEach((i, k) => {
      if (k === 0 || k === s.path.length - 1) return
      ctx.beginPath()
      ctx.arc((i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2, 2, 0, Math.PI * 2)
      ctx.fill()
    })
  }

  if (latest >= 0) {
    const x = (latest % COLS) * CELL, y = Math.floor(latest / COLS) * CELL
    ctx.strokeStyle = '#0b9b93'
    ctx.lineWidth = 2
    ctx.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2)
  }

  const marker = (i, color) => {
    const x = (i % COLS) * CELL + CELL / 2
    const y = Math.floor(i / COLS) * CELL + CELL / 2
    ctx.beginPath()
    ctx.arc(x, y, CELL * 0.32, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.stroke()
  }
  marker(start, '#17966b')
  marker(goal, '#d94f4f')
}

function cellFromEvent(e) {
  const rect = canvasRef.value.getBoundingClientRect()
  const x = (e.clientX - rect.left) * (W / rect.width)
  const y = (e.clientY - rect.top) * (H / rect.height)
  const c = Math.floor(x / CELL)
  const r = Math.floor(y / CELL)
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1
  return cellIndex(c, r)
}

function onDown(e) {
  const i = cellFromEvent(e)
  if (i < 0) return
  if (mode.value === 'start') {
    if (!walls[i] && i !== goal) { start = i; afterEdit() }
    return
  }
  if (mode.value === 'goal') {
    if (!walls[i] && i !== start) { goal = i; afterEdit() }
    return
  }
  drawing = true
  applyCell(i)
}

function onMove(e) {
  if (!drawing) return
  applyCell(cellFromEvent(e))
}

function onUp() { drawing = false }

function applyCell(i) {
  if (i < 0 || i === start || i === goal) return
  if (mode.value === 'wall') walls[i] = 1
  else if (mode.value === 'erase') walls[i] = 0
  else return

  if (hasRun.value) resetSearch()
  draw()
}

function clearWalls() {
  walls.fill(0)
  resetSearch()
  draw()
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function preset(name) {
  walls.fill(0)
  if (name === 'empty') {
    start = cellIndex(3, ROWS - 5)
    goal = cellIndex(COLS - 4, 4)
  } else if (name === 'random') {
    start = cellIndex(3, ROWS - 5)
    goal = cellIndex(COLS - 4, 4)
    const rnd = mulberry32(20261210)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = cellIndex(c, r)
        if (i === start || i === goal) continue
        if (Math.abs(c - 3) + Math.abs(r - (ROWS - 5)) < 4) continue
        if (Math.abs(c - (COLS - 4)) + Math.abs(r - 4) < 4) continue
        if (rnd() < 0.18) walls[i] = 1
      }
    }
  } else if (name === 'u') {
    start = cellIndex(20, ROWS - 3)
    goal = cellIndex(20, 4)
    for (let r = 7; r <= 18; r++) {
      walls[cellIndex(14, r)] = 1
      walls[cellIndex(25, r)] = 1
    }
    for (let c = 14; c <= 25; c++) {
      walls[cellIndex(c, 18)] = 1
    }
  }
  resetSearch()
  draw()
}

watch(showF, () => draw())
watch(speed, () => {
  if (playing.value) playFrom(stepIdx.value)
})

onMounted(() => {
  const el = canvasRef.value
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  el.width = W * dpr
  el.height = H * dpr
  el.style.width = W + 'px'
  el.style.height = H + 'px'
  ctx = el.getContext('2d')
  preset('u')
  runSearch(true)
})

onBeforeUnmount(stopPlay)
</script>

<template>
  <div class="lab">
    <aside class="panel">
      <div class="head">
        <div class="head-row">
          <h2>2D A* 实验室</h2>
          <router-link class="backlink" to="/console">仿真控制台 →</router-link>
        </div>
        <p class="formula">A*：f = g + h　（g 已走代价 · h 到终点预估）</p>
      </div>

      <section class="group">
        <h3>地图</h3>
        <div class="row">
          <button @click="preset('empty')">空场</button>
          <button @click="preset('random')">随机障碍</button>
          <button @click="preset('u')">U 型陷阱</button>
        </div>
        <div class="row">
          <button @click="clearWalls">清空障碍</button>
        </div>
      </section>

      <section class="group">
        <h3>编辑</h3>
        <div class="row">
          <button :class="{ on: mode === 'wall' }" @click="mode = 'wall'">画障碍</button>
          <button :class="{ on: mode === 'erase' }" @click="mode = 'erase'">擦除</button>
          <button :class="{ on: mode === 'start' }" @click="mode = 'start'">设起点</button>
          <button :class="{ on: mode === 'goal' }" @click="mode = 'goal'">设终点</button>
        </div>
      </section>

      <section class="group">
        <h3>搜索</h3>
        <div class="row">
          <button class="primary" @click="runSearch(false, true)">运行 A*</button>
          <button @click="stepOnce" :disabled="!hasRun">单步</button>
        </div>
        <div class="row">
          <button @click="togglePlay" :disabled="!hasRun">{{ playing ? '暂停' : '播放' }}</button>
          <button @click="resetSearch">重置</button>
        </div>
        <label class="slider">
          <span>速度</span>
          <input v-model.number="speed" type="range" min="1" max="40" />
        </label>
        <label class="check">
          <input v-model="showF" type="checkbox" /> 显示 f 值
        </label>
      </section>

      <section class="stats">
        <div><span>状态</span><b>{{ statusText }}</b></div>
        <div><span>步数</span><b>{{ stepIdx }} / {{ totalSteps }}</b></div>
        <div><span>扩展节点</span><b>{{ stats.expanded }}</b></div>
        <div><span>开放集峰值</span><b>{{ stats.open }}</b></div>
        <div><span>路径长度</span><b>{{ stats.pathLen }}</b></div>
        <div><span>耗时</span><b>{{ stats.ms }} ms</b></div>
      </section>

      <section class="legend">
        <span><i class="c-open"></i>待扩展</span>
        <span><i class="c-closed"></i>已扩展</span>
        <span><i class="c-wall"></i>障碍</span>
        <span><i class="c-path"></i>路径</span>
        <span><i class="c-start"></i>起点</span>
        <span><i class="c-goal"></i>终点</span>
      </section>
    </aside>

    <div class="stage">
      <canvas
        ref="canvasRef"
        @mousedown="onDown"
        @mousemove="onMove"
        @mouseup="onUp"
        @mouseleave="onUp"
      ></canvas>
    </div>
  </div>
</template>

<style scoped>
.lab {
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: 20px;
  align-items: start;
}
.panel {
  background: #fff;
  border: 1px solid #dfe8ef;
  border-radius: 14px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
}
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.head h2 { font-size: 18px; color: #122a39; }
.backlink { font-size: 12px; color: #0b8d85; text-decoration: none; white-space: nowrap; font-weight: 600; }
.backlink:hover { text-decoration: underline; color: #08736d; }
.head .formula { margin-top: 7px; font-size: 11px; color: #7b8f9d; letter-spacing: 0; }
.group h3 {
  font-size: 11px;
  color: #6c8292;
  font-weight: 600;
  letter-spacing: 1px;
  margin-bottom: 8px;
}
.row { display: flex; gap: 8px; flex-wrap: wrap; }
button {
  background: #f7fafc;
  color: #31495a;
  border: 1px solid #d3dfe8;
  border-radius: 8px;
  padding: 7px 11px;
  font-size: 12px;
  cursor: pointer;
  transition: 0.12s;
}
button:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
button:disabled { opacity: 0.45; cursor: default; }
button.on { background: #e4f6f4; border-color: #7bd0c8; color: #08736d; font-weight: 600; }
button.primary {
  background: linear-gradient(90deg, #0b9b93, #25b6aa); border-color: transparent; color: #fff;
  font-weight: 600; box-shadow: 0 6px 14px rgba(11, 155, 147, 0.2);
}
button.primary:hover { color: #fff; filter: brightness(1.04); }
.slider { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #41596a; margin-top: 8px; }
.slider input { flex: 1; accent-color: #0b9b93; }
.check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #41596a; margin-top: 8px; }
.check input { accent-color: #0b9b93; }
.stats {
  background: #f7fafc;
  border: 1px solid #e2ebf1;
  border-radius: 10px;
  padding: 10px 12px;
  display: grid;
  gap: 7px;
}
.stats div { display: flex; justify-content: space-between; font-size: 12px; }
.stats span { color: #718796; }
.stats b { color: #18303f; font-family: Consolas, monospace; }
.legend { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; font-size: 11px; color: #5a7181; }
.legend span { display: flex; align-items: center; gap: 6px; }
.legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(20, 45, 60, 0.1); }
.c-open { background: #9ed9e5; }
.c-closed { background: #d6e6f0; }
.c-wall { background: #4f6f8a; }
.c-path { background: #f0b42c; }
.c-start { background: #17966b; }
.c-goal { background: #d94f4f; }
.stage { display: flex; flex-direction: column; align-items: center; gap: 12px; }
canvas {
  background: #f8fbfd;
  border: 1px solid #d5e1e9;
  border-radius: 12px;
  cursor: crosshair;
  touch-action: none;
  box-shadow: 0 12px 30px rgba(26, 55, 75, 0.08);
}
</style>