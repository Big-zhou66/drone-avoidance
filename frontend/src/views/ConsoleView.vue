<template>
  <div class="console">
    <!-- ---------------- left: settings ---------------- -->
    <aside class="panel left">
      <h3>场景参数</h3>
      <label>
        <span>随机种子</span>
        <input v-model.number="form.seed" type="number" />
      </label>
      <label>
        <span>树木数量 <b>{{ form.trees }}</b></span>
        <input v-model.number="form.trees" type="range" min="0" max="200" step="5" />
      </label>
      <label>
        <span>安全距离 <b>{{ form.safety }} m</b></span>
        <input v-model.number="form.safety" type="range" min="3" max="12" step="0.5" />
      </label>
      <label>
        <span>飞行高度 <b>{{ form.agl }} m</b></span>
        <input v-model.number="form.agl" type="range" min="6" max="30" step="1" />
      </label>

      <h3>起点 / 终点</h3>
      <div class="pick-row">
        <button :class="{ active: pickMode === 'start' }" @click="pickMode = 'start'">
          <i class="dot green"></i> 设置起点
        </button>
        <button :class="{ active: pickMode === 'goal' }" @click="pickMode = 'goal'">
          <i class="dot red"></i> 设置终点
        </button>
      </div>
      <p class="hint" v-if="pickMode">点击地面选择{{ pickMode === 'start' ? '起点' : '终点' }}</p>
      <p class="hint" v-else>先选按钮，再在三维场景中点击地面</p>
      <div class="coords">
        <span>起点 {{ coords(start) }}</span>
        <span>终点 {{ coords(goal) }}</span>
      </div>

      <button class="run" :disabled="loading" @click="runPlan">
        {{ loading ? '规划中…' : '运行规划' }}
      </button>
      <p class="error" v-if="error">{{ error }}</p>
    </aside>

    <!-- ---------------- center: 3d ---------------- -->
    <div class="stage">
      <div class="stage-hint" v-if="pickMode">
        正在拾取{{ pickMode === 'start' ? '起点' : '终点' }}…
      </div>
      <div class="stage-badge" v-if="data">
        <span class="ok">● 规划完成</span>
        <span>{{ data.plan.expanded }} 节点</span>
        <span>{{ data.plan.elapsed_ms }} ms</span>
      </div>
      <div ref="stageRef" class="canvas-host"></div>
    </div>

    <!-- ---------------- right: metrics ---------------- -->
    <aside class="panel right">
      <h3>任务指标</h3>
      <div class="metrics" v-if="data">
        <div class="metric" :class="data.metrics.success ? 'pass' : 'fail'">
          <span>严格成功率</span>
          <b>{{ data.metrics.success ? '成功' : '失败' }}</b>
        </div>
        <div class="metric">
          <span>最小间距</span>
          <b>{{ data.metrics.min_clearance }} m</b>
        </div>
        <div class="metric">
          <span>碰撞次数</span>
          <b>{{ data.metrics.collision_count }}</b>
        </div>
        <div class="metric">
          <span>路径长度</span>
          <b>{{ data.metrics.path_length }} m</b>
        </div>
        <div class="metric">
          <span>飞行时间</span>
          <b>{{ data.metrics.flight_time }} s</b>
        </div>
        <div class="metric">
          <span>平滑度</span>
          <b>{{ data.metrics.smoothness }}</b>
        </div>
      </div>
      <p class="hint" v-else>点击「运行规划」查看指标</p>

      <h3>决策分段</h3>
      <div class="segments" v-if="segments.length">
        <div class="seg" v-for="(s, i) in segments" :key="i">
          <span class="seg-beh" :class="s[2].toLowerCase()">{{ s[2] }}</span>
          <span class="seg-time">{{ s[0].toFixed(1) }} → {{ s[1].toFixed(1) }} s</span>
        </div>
      </div>
      <p class="hint" v-else>暂无决策数据</p>
    </aside>

    <!-- ---------------- footer ---------------- -->
    <footer class="foot">
      <div class="legend">
        <span><i class="sw path"></i>规划航迹</span>
        <span><i class="sw search"></i>搜索扩展</span>
        <span><i class="sw tree"></i>障碍（树）</span>
        <span><i class="sw start"></i>起点</span>
        <span><i class="sw goal"></i>终点</span>
      </div>
      <div class="foot-info" v-if="data">
        种子 {{ data.seed }} · 树 {{ data.trees.length }} 棵 · 轨迹 {{ data.trajectory.length }} 点
      </div>
    </footer>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const stageRef = ref(null)
const pickMode = ref(null)
const loading = ref(false)
const error = ref('')
const data = ref(null)
const start = ref(null)
const goal = ref(null)

const form = reactive({ seed: 20261210, trees: 85, safety: 5, agl: 12 })

let scene, camera, renderer, controls, raycaster
let terrainMesh = null
let treeMesh = null
let pathGroup = null
let markerGroup = null
let searchGroup = null
let searchAnim = 0
let animId = 0
let observer = null

const segments = computed(() => data.value?.decision?.segments ?? [])

function coords(p) {
  if (!p) return '未设置'
  return `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`
}

function initScene() {
  const host = stageRef.value
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x081017)
  scene.fog = new THREE.Fog(0x081017, 380, 900)

  camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 1, 3000)
  camera.position.set(210, 190, 230)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  host.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 25, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  controls.maxPolarAngle = Math.PI * 0.49

  scene.add(new THREE.AmbientLight(0xbfd4e2, 0.9))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5)
  sun.position.set(-120, 240, 90)
  scene.add(sun)

  raycaster = new THREE.Raycaster()

  renderer.domElement.addEventListener('click', onCanvasClick)

  observer = new ResizeObserver(() => {
    if (!renderer) return
    const w = host.clientWidth, h = host.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  })
  observer.observe(host)

  const loop = () => {
    animId = requestAnimationFrame(loop)
    controls.update()
    renderer.render(scene, camera)
  }
  loop()
}

function disposeGroup(group) {
  if (!group) return
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose()
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
      else o.material.dispose()
    }
  })
  scene.remove(group)
}

function buildTerrain(grid) {
  if (terrainMesh) disposeGroup(terrainMesh)
  const N = grid.length
  const extent = 100
  const geo = new THREE.PlaneGeometry(extent * 2, extent * 2, N - 1, N - 1)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const gi = Math.min(N - 1, Math.max(0, Math.round(((x + extent) / (2 * extent)) * (N - 1))))
    const gj = Math.min(N - 1, Math.max(0, Math.round(((z + extent) / (2 * extent)) * (N - 1))))
    pos.setY(i, grid[gi][gj])
  }
  geo.computeVertexNormals()
  const mat = new THREE.MeshLambertMaterial({ color: 0x5f7a63, flatShading: true })
  terrainMesh = new THREE.Mesh(geo, mat)
  terrainMesh.name = 'terrain'
  scene.add(terrainMesh)
}

function buildTrees(trees) {
  if (treeMesh) disposeGroup(treeMesh)
  const geo = new THREE.ConeGeometry(1, 1, 6)
  const mat = new THREE.MeshLambertMaterial({ color: 0x2f4a2f })
  treeMesh = new THREE.InstancedMesh(geo, mat, trees.length)
  const dummy = new THREE.Object3D()
  trees.forEach((t, i) => {
    const [x, z, ground, radius, height] = t
    dummy.position.set(x, ground + height / 2, z)
    dummy.scale.set(radius, height, radius)
    dummy.updateMatrix()
    treeMesh.setMatrixAt(i, dummy.matrix)
  })
  treeMesh.instanceMatrix.needsUpdate = true
  scene.add(treeMesh)
}

function buildSearch(search) {
  if (searchGroup) {
    disposeGroup(searchGroup)
    searchGroup = null
  }
  if (searchAnim) {
    clearTimeout(searchAnim)
    searchAnim = 0
  }
  const order = search?.order ?? []
  if (!order.length) return

  const pos = new Float32Array(order.length * 3)
  order.forEach((p, i) => {
    pos[i * 3] = p[0]
    pos[i * 3 + 1] = heightAt(p[0], p[1]) + 1.5
    pos[i * 3 + 2] = p[1]
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setDrawRange(0, 0)

  const mat = new THREE.PointsMaterial({
    color: 0x2fbfb1,
    size: 2.0,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.8,
  })
  searchGroup = new THREE.Points(geo, mat)
  searchGroup.renderOrder = 6
  scene.add(searchGroup)

  const total = order.length
  let shown = 0
  const perFrame = Math.max(1, Math.ceil(total / 100))
  const tick = () => {
    shown = Math.min(total, shown + perFrame)
    geo.setDrawRange(0, shown)
    if (shown < total) searchAnim = setTimeout(tick, 16)
    else searchAnim = 0
  }
  tick()
}

function buildPath(path) {
  if (pathGroup) disposeGroup(pathGroup)
  pathGroup = new THREE.Group()
  if (path && path.length > 1) {
    const pts = path.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    const curve = new THREE.CatmullRomCurve3(pts)
    const geo = new THREE.TubeGeometry(curve, Math.max(40, pts.length * 2), 1.1, 8, false)
    const mat = new THREE.MeshBasicMaterial({ color: 0x38e2d0 })
    pathGroup.add(new THREE.Mesh(geo, mat))
  }
  scene.add(pathGroup)
}

function buildTrajectory(traj) {
  if (!traj || traj.length < 2) return
  const pts = traj.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
  const curve = new THREE.CatmullRomCurve3(pts)
  const geo = new THREE.TubeGeometry(curve, Math.max(60, pts.length), 0.6, 6, false)
  const mat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85 })
  const mesh = new THREE.Mesh(geo, mat)
  pathGroup.add(mesh)
}

function heightAt(x, z) {
  const grid = data.value?.terrain?.heights
  if (!grid) return 0
  const N = grid.length
  const extent = data.value.terrain.extent
  const gi = Math.min(N - 1, Math.max(0, Math.round(((x + extent) / (2 * extent)) * (N - 1))))
  const gj = Math.min(N - 1, Math.max(0, Math.round(((z + extent) / (2 * extent)) * (N - 1))))
  return grid[gi][gj] + 3
}

function buildMarkers() {
  if (markerGroup) disposeGroup(markerGroup)
  markerGroup = new THREE.Group()
  const make = (p, color, y) => {
    if (!p) return
    const geo = new THREE.SphereGeometry(3.4, 16, 16)
    const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false })
    const m = new THREE.Mesh(geo, mat)
    m.renderOrder = 20
    m.position.set(p[0], y ?? heightAt(p[0], p[1]), p[1])
    markerGroup.add(m)
  }
  const pathPts = data.value?.path ?? []
  const sy = pathPts.length ? pathPts[0][1] : undefined
  const gy = pathPts.length ? pathPts[pathPts.length - 1][1] : undefined
  make(start.value, 0x3ddc97, sy)
  make(goal.value, 0xff5d73, gy)
  scene.add(markerGroup)
}

function onCanvasClick(event) {
  if (!pickMode.value || !terrainMesh) return
  const rect = renderer.domElement.getBoundingClientRect()
  const mouse = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  )
  raycaster.setFromCamera(mouse, camera)
  const hits = raycaster.intersectObject(terrainMesh)
  if (!hits.length) return
  const p = hits[0].point
  if (pickMode.value === 'start') start.value = [p.x, p.z]
  else goal.value = [p.x, p.z]
  pickMode.value = null
  buildMarkers()
}

async function runPlan() {
  loading.value = true
  error.value = ''
  try {
    const res = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seed: form.seed,
        trees: form.trees,
        safety: form.safety,
        agl: form.agl,
        start: start.value,
        goal: goal.value,
      }),
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const json = await res.json()
    data.value = json
    start.value = json.start
    goal.value = json.goal
    buildTerrain(json.terrain.heights)
    buildTrees(json.trees)
    buildPath(json.path)
    buildTrajectory(json.trajectory)
    buildMarkers()
    buildSearch(json.search)

    // reveal the final path after the search animation
    if (pathGroup) {
      pathGroup.visible = false
      setTimeout(() => {
        if (pathGroup) pathGroup.visible = true
      }, 1500)
    }
  } catch (e) {
    error.value = '规划失败：' + e.message
  } finally {
    loading.value = false
  }
}

watch(pickMode, (v) => {
  if (v) error.value = ''
})

onMounted(() => {
  initScene()
  runPlan()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animId)
  if (searchAnim) clearTimeout(searchAnim)
  if (observer) observer.disconnect()
  renderer?.domElement.removeEventListener('click', onCanvasClick)
  renderer?.dispose()
})
</script>

<style scoped>
.console {
  display: grid;
  grid-template-columns: 260px 1fr 300px;
  grid-template-rows: 1fr 64px;
  gap: 12px;
  height: calc(100vh - 104px);
  min-height: 560px;
}
.panel {
  background: #0d141c;
  border: 1px solid #1e2d3a;
  border-radius: 12px;
  padding: 16px;
  overflow-y: auto;
}
.panel h3 {
  font-size: 12px;
  font-weight: 600;
  color: #6f8797;
  letter-spacing: 1px;
  margin: 4px 0 12px;
}
.panel h3 + label { margin-top: 0; }
label { display: block; margin-bottom: 14px; font-size: 13px; color: #b9cad6; }
label span { display: flex; justify-content: space-between; margin-bottom: 6px; }
label b { color: #38e2d0; font-weight: 600; }
input[type="number"] {
  width: 100%;
  background: #0a1118;
  border: 1px solid #22323f;
  color: #dbe7ee;
  padding: 8px;
  border-radius: 6px;
  font-size: 13px;
}
input[type="range"] { width: 100%; accent-color: #38e2d0; }

.pick-row { display: flex; gap: 8px; margin-bottom: 8px; }
.pick-row button {
  flex: 1;
  background: #0a1118;
  border: 1px solid #22323f;
  color: #a9bfcd;
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
}
.pick-row button.active { border-color: #38e2d0; color: #38e2d0; background: #0e1a22; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
.dot.green { background: #3ddc97; }
.dot.red { background: #ff5d73; }
.hint { font-size: 12px; color: #6f8797; margin: 6px 0; }
.coords { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #9fb6c3; margin: 8px 0; }

.run {
  width: 100%;
  padding: 11px;
  margin-top: 8px;
  background: linear-gradient(90deg, #16a89b, #38e2d0);
  border: none;
  border-radius: 8px;
  color: #04131a;
  font-weight: 700;
  font-size: 14px;
  cursor: pointer;
}
.run:disabled { opacity: 0.5; cursor: wait; }
.error { color: #ff8a7a; font-size: 12px; margin-top: 8px; }

.stage {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #1e2d3a;
  background: #081017;
}
.canvas-host { width: 100%; height: 100%; }
.stage-hint {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%);
  background: rgba(56, 226, 208, 0.14);
  border: 1px solid #2b6f6a;
  color: #7ff0e2;
  padding: 6px 14px; border-radius: 20px; font-size: 12px; z-index: 3;
}
.stage-badge {
  position: absolute; top: 14px; left: 14px; z-index: 3;
  display: flex; gap: 10px; font-size: 12px; color: #7f9dac;
  background: rgba(8, 16, 23, 0.78); padding: 6px 10px; border-radius: 8px;
}
.stage-badge .ok { color: #38e2d0; }

.metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 18px; }
.metric {
  background: #0a1118;
  border: 1px solid #1e2d3a;
  border-radius: 8px;
  padding: 10px;
}
.metric span { display: block; font-size: 11px; color: #6f8797; margin-bottom: 4px; }
.metric b { font-size: 16px; color: #dbe7ee; }
.metric.pass { border-color: #2b6f6a; }
.metric.pass b { color: #38e2d0; }
.metric.fail { border-color: #7a3333; }
.metric.fail b { color: #ff8a7a; }

.segments { display: flex; flex-direction: column; gap: 6px; }
.seg { display: flex; justify-content: space-between; align-items: center; background: #0a1118; padding: 8px 10px; border-radius: 6px; }
.seg-beh { font-size: 12px; font-weight: 700; }
.seg-beh.cruise { color: #38e2d0; }
.seg-beh.detour { color: #ffd166; }
.seg-beh.hover { color: #ff8a7a; }
.seg-time { font-size: 11px; color: #6f8797; }

.foot {
  grid-column: 1 / 4;
  display: flex; align-items: center; justify-content: space-between;
  background: #0d141c; border: 1px solid #1e2d3a; border-radius: 12px;
  padding: 0 18px; font-size: 12px; color: #7f9dac;
}
.legend { display: flex; gap: 18px; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
.sw.path { background: #38e2d0; }
.sw.search { background: #2fbfb1; opacity: 0.6; }
.sw.tree { background: #2f4a2f; }
.sw.start { background: #3ddc97; }
.sw.goal { background: #ff5d73; }
</style>