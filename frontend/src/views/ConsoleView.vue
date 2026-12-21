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
        <span>规划器</span>
        <select v-model="form.planner">
          <option value="3d">3D A*（密林推荐）</option>
          <option value="2.5d">2.5D A* + APF</option>
        </select>
      </label>
      <label>
        <span>树木数量 <b>{{ form.trees }}</b></span>
        <input v-model.number="form.trees" type="range" min="0" max="500" step="10" />
      </label>
      <label>
        <span>安全距离 <b>{{ form.safety }} m</b></span>
        <input v-model.number="form.safety" type="range" min="3" max="12" step="0.5" />
      </label>
      <label>
        <span>风速 <b>{{ form.wind }} m/s</b></span>
        <input v-model.number="form.wind" type="range" min="0" max="10" step="0.5" />
      </label>
      <label>
        <span>初始电量 <b>{{ form.battery }}%</b></span>
        <input v-model.number="form.battery" type="range" min="30" max="100" step="5" />
      </label>
      <label>
        <span>感知半径 <b>{{ form.perception === 0 ? "全知" : form.perception + " m" }}</b></span>
        <input v-model.number="form.perception" type="range" min="0" max="150" step="10" />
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
      <div class="view-tabs">
        <button :class="{ active: viewMode === 'global' }" @click="viewMode = 'global'">全局 3D</button>
        <button :class="{ active: viewMode === 'top' }" @click="viewMode = 'top'">俯视</button>
        <button :class="{ active: viewMode === 'profile' }" @click="viewMode = 'profile'">剖面</button>
      </div>
      <div class="cam-tabs" v-show="viewMode === 'global'">
        <button @click="setCamera('iso')">等距</button>
        <button @click="setCamera('top')">俯视</button>
        <button @click="setCamera('side')">侧视</button>
      </div>
      <div class="stage-story" v-if="data && viewMode === 'global'">
        {{ data.trees.length }} 棵树 · {{ data.buildings?.length || 0 }} 栋建筑 · {{ data.birds?.length || 0 }} 只飞鸟 → 自动规划一条安全航线
      </div>
      <div class="stage-hint" v-if="pickMode">
        正在拾取{{ pickMode === 'start' ? '起点' : '终点' }}…
      </div>
      <div class="stage-badge" v-if="data">
        <span :class="data.plan?.success ? 'ok' : 'bad'">● {{ data.plan?.success ? '规划完成' : '规划失败' }}</span>
        <span>{{ data.plan.expanded }} 节点</span>
        <span>{{ data.plan.elapsed_ms }} ms</span>
      </div>
      <div ref="stageRef" class="canvas-host" v-show="viewMode === 'global'"></div>
      <TopDownView
        v-if="viewMode === 'top'"
        :trees="data?.trees"
        :buildings="data?.buildings"
        :path="data?.path"
        :start="start"
        :goal="goal"
        :safety="form.safety"
        :extent="data?.terrain?.extent || 100"
      />
      <ProfileView
        v-if="viewMode === 'profile'"
        :trajectory="data?.trajectory"
        :terrain="data?.terrain"
      />
    </div>

    <!-- ---------------- right: metrics ---------------- -->
    <aside class="panel right">
      <h3>任务指标</h3>
      <div class="fail-banner" v-if="data && data.outcome && data.outcome !== 'COMPLETE'">
        <b>{{ failureTitle }}</b>
        <span>{{ data.failure_reason || data.outcome_reason }}</span>
      </div>
      <div class="metrics" v-if="data">
        <div class="metric" :class="data.metrics.success ? 'pass' : 'fail'">
          <span>避障结果</span>
          <b>{{ data.metrics.success ? '成功' : '失败' }}</b>
          <em>成功率要求 ≥90%</em>
        </div>
        <div class="metric">
          <span>最小间距</span>
          <b>{{ data.metrics.min_clearance }} m</b>
          <em>要求 ≥{{ data.safety?.effective ?? form.safety }} m（含机体）</em>
        </div>
        <div class="metric">
          <span>机体净空</span>
          <b>{{ data.metrics.hull_clearance }} m</b>
          <em>= 最小间距 − 机体半径</em>
        </div>
        <div class="metric">
          <span>碰撞次数</span>
          <b>{{ data.metrics.collision_count }}</b>
          <em>要求 0 次</em>
        </div>
        <div class="metric">
          <span>路径长度</span>
          <b>{{ data.metrics.path_length }} m</b>
          <em>直飞 {{ directDist?.toFixed(0) }} m</em>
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

      <h3>动态障碍</h3>
      <div class="dynamic" v-if="data?.dynamic">
        <div class="dyn-row"><span>飞鸟</span><b>{{ data.birds?.length || 0 }} 只</b></div>
        <div class="dyn-row"><span>最小距离</span><b>{{ data.dynamic.min_distance ?? '—' }} m</b></div>
        <div class="dyn-row"><span>悬停避让</span><b>{{ data.dynamic.hover_log?.length || 0 }} 次</b></div>
        <div class="dyn-row">
          <span>状态</span>
          <b :class="data.plan?.success === false ? 'bad' : (data.dynamic.resolved ? 'ok' : 'bad')">{{ data.plan?.success === false ? '未执行' : (data.dynamic.resolved ? '已避让' : '仍有冲突') }}</b>
        </div>
      </div>

      <h3>现实约束</h3>
      <div class="dynamic" v-if="data?.metrics && data.metrics.max_speed !== undefined">
        <div class="dyn-row"><span>感知半径</span><b>{{ data.realism?.perception_range ?? 0 }} m</b></div>
        <div class="dyn-row"><span>任务结果</span><b :class="data.outcome === 'COMPLETE' ? 'ok' : 'bad'">{{ data.outcome || '—' }}</b></div>
        <div class="dyn-row"><span>执行动作</span><b>{{ data.action || '—' }}</b></div>
        <div class="dyn-row"><span>最大空速</span><b>{{ data.metrics.max_speed }} m/s</b></div>
        <div class="dyn-row"><span>最大侧向加速度</span><b>{{ data.metrics.max_lat_accel }} m/s²</b></div>
        <div class="dyn-row"><span>最大爬升 / 下降</span><b>{{ data.metrics.max_climb }} / {{ data.metrics.max_descent }} m/s</b></div>
        <div class="dyn-row"><span>动态可行</span><b :class="data.metrics.dynamic_ok ? 'ok' : 'bad'">{{ data.metrics.dynamic_ok ? '是' : '否' }}</b></div>
        <div class="dyn-row"><span>能耗 / 电量</span><b>{{ data.metrics.energy }} Wh / {{ data.metrics.battery_pct }}%</b></div>
        <div class="dyn-row"><span>电池余量</span><b :class="data.metrics.battery_ok ? 'ok' : 'bad'">{{ data.metrics.battery_ok ? '充足' : '不足' }}</b></div>
        <div class="dyn-row"><span>风场 / 最大风速</span><b>{{ data.wind?.speed ?? 0 }} / {{ data.metrics.wind_max }} m/s</b></div>
        <div class="dyn-row"><span>风约束</span><b :class="!data.metrics.wind_infeasible ? 'ok' : 'bad'">{{ data.metrics.wind_infeasible ? '不可行' : '可行' }}</b></div>
        <div class="dyn-row"><span>综合可行</span><b :class="data.metrics.feasible ? 'ok' : 'bad'">{{ data.metrics.feasible ? '可行' : '不可行' }}</b></div>
      </div>
    </aside>

    <!-- ---------------- footer ---------------- -->
    <footer class="foot">
      <div class="legend">
        <span><i class="sw path"></i>规划航迹（安全）</span>
        <span><i class="sw direct"></i>直飞（会撞）</span>
        <span><i class="sw search"></i>搜索扩展</span>
        <span><i class="sw tree"></i>障碍（树）</span>
        <span><i class="sw building"></i>建筑</span>
        <span><i class="sw bird"></i>飞鸟</span>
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
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import TopDownView from '../components/TopDownView.vue'
import ProfileView from '../components/ProfileView.vue'

const stageRef = ref(null)
const viewMode = ref(new URLSearchParams(location.search).get('view') || 'global')
const pickMode = ref(null)
const loading = ref(false)
const error = ref('')
const data = ref(null)
const start = ref(null)
const goal = ref(null)

const form = reactive({ seed: 20261210, trees: 260, safety: 5, agl: 12, planner: '3d', wind: 3, battery: 100, perception: 0 })

let scene, camera, renderer, controls, raycaster
let terrainMesh = null
let treeMesh = null
let buildingMesh = null
let birdGroup = null
let directGroup = null
let rockProto = null
let rockGroup = null
let nfzGroup = null
let treeProto = null
let pathGroup = null
let markerGroup = null
let searchGroup = null
let searchAnim = 0
let animId = 0
let observer = null

const segments = computed(() => data.value?.decision?.segments ?? [])

const directDist = computed(() => {
  if (!start.value || !goal.value) return null
  return Math.hypot(goal.value[0] - start.value[0], goal.value[1] - start.value[1])
})

const failureTitle = computed(() => {
  const map = {
    BATTERY: '电量不足',
    WIND: '风场超出机体能力',
    DYNAMIC: '飞鸟冲突未消解（悬停等待）',
    CLEARANCE: '安全净空不足',
    DYNAMICS: '动力学超限',
    NO_SOLUTION: '无可用航路（返航）',
    PERCEPTION: '感知受限规划失败（返航）',
  }
  return map[data.value?.failure_code] || (data.value?.metrics?.success ? '任务不可行' : '任务失败')
})

function coords(p) {
  if (!p) return '未设置'
  return `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`
}

function makeLabel(text, x, y, z, color = '#dbe7ee') {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgba(8, 16, 23, 0.72)'
  ctx.fillRect(0, 0, 256, 64)
  ctx.fillStyle = color
  ctx.font = 'bold 32px Microsoft YaHei'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 34)
  const tex = new THREE.CanvasTexture(canvas)
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  const sp = new THREE.Sprite(mat)
  sp.position.set(x, y, z)
  sp.scale.set(20, 5, 1)
  sp.renderOrder = 40
  return sp
}

function makeSkyTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#0d1e31')
  g.addColorStop(0.55, '#1d3d59')
  g.addColorStop(1, '#3e6074')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 4, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function initScene() {
  const host = stageRef.value
  scene = new THREE.Scene()
  scene.background = makeSkyTexture()
  scene.fog = new THREE.Fog(0x24435e, 650, 1700)

  camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 1, 3000)
  camera.position.set(430, 390, 470)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(host.clientWidth, host.clientHeight)
  host.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 60, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  controls.maxPolarAngle = Math.PI * 0.49

  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x3d4a38, 1.15))
  const sun = new THREE.DirectionalLight(0xfff3df, 2.6)
  sun.position.set(-120, 360, 90)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -280
  sun.shadow.camera.right = 280
  sun.shadow.camera.top = 280
  sun.shadow.camera.bottom = -280
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 900
  scene.add(sun)

  raycaster = new THREE.Raycaster()

  // 20 m scale bar on the ground plane (true 3-D length, not a HUD overlay)
  const barGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-86, 8, -86),
    new THREE.Vector3(-66, 8, -86),
  ])
  const bar = new THREE.Line(barGeo, new THREE.LineBasicMaterial({ color: 0xc8d8e2, depthTest: false }))
  bar.renderOrder = 35
  scene.add(bar)
  scene.add(makeLabel('20 m', -76, 18, -86, '#c8d8e2'))

  renderer.domElement.addEventListener('click', onCanvasClick)

  // CC0 rock model (Poly Haven boulder_01)
  new GLTFLoader().load('/models/boulder_01/boulder_01.gltf', (gltf) => {
    rockProto = gltf.scene
    rockProto.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    scatterRocks()
  })

  // CC0 tree model (Poly Haven tree_small_02, simplified)
  loadTreeModel()

  // reference grid (50 m cells) + axis triad
  const gridHelper = new THREE.GridHelper(400, 8, 0x2a3a48, 0x18242e)
  gridHelper.position.y = 0.6
  scene.add(gridHelper)
  const axes = new THREE.AxesHelper(60)
  axes.position.set(-200, 1, 200)
  scene.add(axes)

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
  const extent = data.value?.terrain?.extent || 200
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

  // height-banded vertex colours: readable relief instead of a flat mud colour
  const colors = new Float32Array(pos.count * 3)
  const cLow = new THREE.Color(0x37623d)
  const cMid = new THREE.Color(0x6e8c62)
  const cRock = new THREE.Color(0x8f8b7c)
  const cSnow = new THREE.Color(0xf2f5f0)
  let hmax = 0
  for (let i = 0; i < pos.count; i++) hmax = Math.max(hmax, pos.getY(i))
  for (let i = 0; i < pos.count; i++) {
    const t = hmax > 0 ? pos.getY(i) / hmax : 0
    let c
    if (t < 0.45) c = cLow.clone().lerp(cMid, t / 0.45)
    else if (t < 0.72) c = cMid.clone().lerp(cRock, (t - 0.45) / 0.27)
    else c = cRock.clone().lerp(cSnow, Math.min(1, (t - 0.72) / 0.22))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 })
  terrainMesh = new THREE.Mesh(geo, mat)
  terrainMesh.name = 'terrain'
  terrainMesh.receiveShadow = true
  terrainMesh.castShadow = true
  scene.add(terrainMesh)
}

function buildTrees(trees) {
  if (treeMesh) {
    disposeGroup(treeMesh)
    treeMesh = null
  }
  if (!trees || !trees.length) return

  const dummy = new THREE.Object3D()

  // CC0 tree impostors: cross-plane billboards from Poly Haven fir_tree_01 cards
  if (treeProto && treeProto.cards) {
    treeMesh = new THREE.Group()
    const cards = treeProto.cards
    const nv = cards.length
    const geo = new THREE.PlaneGeometry(1, 1)

    for (let vi = 0; vi < nv; vi++) {
      const idxs = []
      for (let i = vi; i < trees.length; i += nv) idxs.push(i)
      if (!idxs.length) continue

      const mat = new THREE.MeshBasicMaterial({
        map: cards[vi],
        alphaTest: 0.4,
        transparent: false,
        side: THREE.DoubleSide,
      })
      mat.color.setScalar(1.8)
      const inst = new THREE.InstancedMesh(geo, mat, idxs.length * 2)
      inst.castShadow = true
      inst.receiveShadow = false
      inst.frustumCulled = false

      idxs.forEach((treeIndex, k) => {
        const [x, z, ground, radius, height] = trees[treeIndex]
        dummy.position.set(x, ground + height / 2, z)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(radius * 2, height, 1)
        dummy.updateMatrix()
        inst.setMatrixAt(k * 2, dummy.matrix)

        dummy.rotation.set(0, Math.PI / 2, 0)
        dummy.updateMatrix()
        inst.setMatrixAt(k * 2 + 1, dummy.matrix)
      })
      inst.instanceMatrix.needsUpdate = true
      treeMesh.add(inst)
    }

    scene.add(treeMesh)
    return
  }

  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 1, 5)
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a3a28 })
  const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length)
  trunk.castShadow = true

  const crown1 = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshLambertMaterial({ color: 0x3d5f3c }),
    trees.length
  )
  const crown2 = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshLambertMaterial({ color: 0x4d7449 }),
    trees.length
  )
  crown1.castShadow = true
  crown2.castShadow = true

  trees.forEach((t, i) => {
    const [x, z, ground, radius, height] = t

    // trunk
    dummy.position.set(x, ground + height * 0.15, z)
    dummy.scale.set(radius * 0.16, height * 0.3, radius * 0.16)
    dummy.updateMatrix()
    trunk.setMatrixAt(i, dummy.matrix)

    // lower crown
    dummy.position.set(x, ground + height * 0.42, z)
    dummy.scale.set(radius, height * 0.55, radius)
    dummy.updateMatrix()
    crown1.setMatrixAt(i, dummy.matrix)

    // upper crown
    dummy.position.set(x, ground + height * 0.78, z)
    dummy.scale.set(radius * 0.68, height * 0.46, radius * 0.68)
    dummy.updateMatrix()
    crown2.setMatrixAt(i, dummy.matrix)
  })

  trunk.instanceMatrix.needsUpdate = true
  crown1.instanceMatrix.needsUpdate = true
  crown2.instanceMatrix.needsUpdate = true

  treeMesh = new THREE.Group()
  treeMesh.add(trunk, crown1, crown2)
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

function buildBuildings(buildings) {
  if (buildingMesh) {
    disposeGroup(buildingMesh)
    buildingMesh = null
  }
  if (!buildings || !buildings.length) return

  const dummy = new THREE.Object3D()
  const body = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 10),
    new THREE.MeshLambertMaterial({ color: 0xa9b8c4 }),
    buildings.length
  )
  const roof = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 10),
    new THREE.MeshLambertMaterial({ color: 0x8a3a3a }),
    buildings.length
  )
  body.castShadow = true
  roof.castShadow = true

  buildings.forEach((b, i) => {
    const [x, z, ground, radius, height] = b
    dummy.position.set(x, ground + height * 0.42, z)
    dummy.scale.set(radius, height * 0.85, radius)
    dummy.updateMatrix()
    body.setMatrixAt(i, dummy.matrix)

    dummy.position.set(x, ground + height * 0.92, z)
    dummy.scale.set(radius * 1.05, height * 0.16, radius * 1.05)
    dummy.updateMatrix()
    roof.setMatrixAt(i, dummy.matrix)
  })

  body.instanceMatrix.needsUpdate = true
  roof.instanceMatrix.needsUpdate = true

  buildingMesh = new THREE.Group()
  buildingMesh.add(body, roof)
  scene.add(buildingMesh)
}

function buildBirds(birds) {
  if (birdGroup) disposeGroup(birdGroup)
  birdGroup = new THREE.Group()
  if (!birds || !birds.length) {
    scene.add(birdGroup)
    return
  }
  birds.forEach((b) => {
    const geo = new THREE.SphereGeometry(1.4, 10, 10)
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false, depthWrite: false })
    const m = new THREE.Mesh(geo, mat)
    m.position.set(b.x0, b.y0, b.z0)
    m.renderOrder = 15
    birdGroup.add(m)

    // direction line
    const dir = new THREE.Vector3(b.vx, b.vy || 0, b.vz).normalize().multiplyScalar(18)
    const geoLine = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(b.x0, b.y0, b.z0),
      new THREE.Vector3(b.x0 + dir.x, b.y0 + dir.y, b.z0 + dir.z),
    ])
    const lineMat = new THREE.LineBasicMaterial({ color: 0xff5d73, transparent: true, opacity: 0.5 })
    birdGroup.add(new THREE.Line(geoLine, lineMat))
  })
  scene.add(birdGroup)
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

const BEHAVIOR_COLORS = {
  CRUISE: 0x38e2d0,
  DETOUR: 0xffd166,
  HOVER: 0xff5d73,
  CLIMB: 0x5aa9e6,
  RETURN: 0xff8a7a,
}

function behaviorAt(t, segments) {
  for (const s of segments || []) {
    if (t >= s[0] && t <= s[1]) return s[2]
  }
  return 'CRUISE'
}

function buildTrajectory(timeline, segments) {
  if (!timeline || timeline.length < 2) return
  const positions = []
  const colors = []
  const tmp = new THREE.Color()
  for (let i = 0; i < timeline.length - 1; i++) {
    const a = timeline[i]
    const b = timeline[i + 1]
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2])
    tmp.setHex(BEHAVIOR_COLORS[behaviorAt(a[3], segments)] ?? 0x38e2d0)
    colors.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })
  pathGroup.add(new THREE.LineSegments(geo, mat))
}

function terrainAt(x, z) {
  const grid = data.value?.terrain?.heights
  if (!grid) return 0
  const N = grid.length
  const extent = data.value.terrain.extent
  const gi = Math.min(N - 1, Math.max(0, Math.round(((x + extent) / (2 * extent)) * (N - 1))))
  const gj = Math.min(N - 1, Math.max(0, Math.round(((z + extent) / (2 * extent)) * (N - 1))))
  return grid[gi][gj]
}

function heightAt(x, z) {
  return terrainAt(x, z) + 3
}

function loadTreeModel() {
  const loader = new THREE.TextureLoader()
  const urls = [
    '/models/tree_cards/fir_card_0.png',
    '/models/tree_cards/fir_card_1.png',
    '/models/tree_cards/fir_card_2.png',
  ]
  Promise.all(urls.map((u) => loader.loadAsync(u))).then((texs) => {
    texs.forEach((t) => {
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 4
    })
    treeProto = { cards: texs }
    if (data.value && data.value.trees) buildTrees(data.value.trees)
  })
}

function scatterRocks() {
  if (!rockProto || !data.value) return
  if (rockGroup) disposeGroup(rockGroup)
  rockGroup = new THREE.Group()

  for (let i = 0; i < 28; i++) {
    const x = ((i * 73) % 380) - 190
    const z = ((i * 137) % 380) - 190
    const y = terrainAt(x, z)
    if (y < 18) continue
    const rock = rockProto.clone(true)
    const s = 2.6 + (i % 5) * 1.1
    rock.position.set(x, y + 0.6, z)
    rock.scale.set(s, s, s)
    rock.rotation.y = i * 1.31
    rock.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    rockGroup.add(rock)
  }
  scene.add(rockGroup)
}

function buildNFZ(zones) {
  if (nfzGroup) {
    disposeGroup(nfzGroup)
    nfzGroup = null
  }
  if (!zones || !zones.length || !scene) return
  nfzGroup = new THREE.Group()
  for (const [x, z, r] of zones) {
    const y = terrainAt(x, z)
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 160, 40, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
    )
    cyl.position.set(x, y + 80, z)
    nfzGroup.add(cyl)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(1, r - 1.2), r, 56),
      new THREE.MeshBasicMaterial({ color: 0xff6b6b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, y + 1.2, z)
    nfzGroup.add(ring)
  }
  scene.add(nfzGroup)
}

function buildDirect() {
  if (directGroup) disposeGroup(directGroup)
  directGroup = new THREE.Group()
  const s = start.value
  const g = goal.value
  if (!s || !g) return

  const sy = terrainAt(s[0], s[1]) + form.agl
  const gy = terrainAt(g[0], g[1]) + form.agl

  // sample the straight line for a terrain collision
  let hit = null
  for (let i = 0; i <= 200; i++) {
    const t = i / 200
    const x = s[0] + (g[0] - s[0]) * t
    const z = s[1] + (g[1] - s[1]) * t
    const y = sy + (gy - sy) * t
    if (y < terrainAt(x, z)) {
      hit = [x, y, z]
      break
    }
  }

  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(s[0], sy, s[1]),
    new THREE.Vector3(g[0], gy, g[1]),
  ])
  const mat = new THREE.LineDashedMaterial({
    color: 0xff5d73, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.85, depthTest: false,
  })
  const line = new THREE.Line(geo, mat)
  line.computeLineDistances()
  line.renderOrder = 12
  directGroup.add(line)

  if (hit) {
    const hgeo = new THREE.SphereGeometry(2.4, 12, 12)
    const hmat = new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false })
    const hm = new THREE.Mesh(hgeo, hmat)
    hm.position.set(hit[0], hit[1], hit[2])
    hm.renderOrder = 16
    directGroup.add(hm)
    const label = makeLabel('直飞会撞', hit[0], hit[1] + 9, hit[2], '#ff8a7a')
    label.scale.set(26, 6.5, 1)
    directGroup.add(label)
  }

  scene.add(directGroup)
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
  if (start.value) markerGroup.add(makeLabel('起点', start.value[0] - 8, (sy ?? heightAt(...start.value)) + 14, start.value[1], '#3ddc97'))
  if (goal.value) markerGroup.add(makeLabel('终点', goal.value[0] + 8, (gy ?? heightAt(...goal.value)) + 14, goal.value[1], '#ff8a7a'))

  const traj = data.value?.trajectory ?? []
  if (traj.length) {
    let top = traj[0]
    for (const p of traj) if (p[1] > top[1]) top = p
    markerGroup.add(makeLabel(`最高 ${top[1].toFixed(0)} m`, top[0] + 18, top[1] + 20, top[2], '#ffd166'))
  }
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

function setCamera(kind) {
  if (!camera || !controls) return
  if (kind === 'top') camera.position.set(0, 700, 0.01)
  else if (kind === 'side') camera.position.set(700, 150, 0.01)
  else camera.position.set(430, 390, 470)
  camera.lookAt(0, 60, 0)
  controls.target.set(0, 60, 0)
  controls.update()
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
        planner: form.planner,
        safety: form.safety,
        agl: form.agl,
        wind_speed: form.wind,
        battery_soc: form.battery / 100,
        perception_range: form.perception,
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
    buildBuildings(json.buildings)
    buildNFZ(json.nfz)
    buildBirds(json.birds)
    buildPath(json.path)
    buildTrajectory(json.timeline, json.decision?.segments)
    buildMarkers()
    buildSearch(json.search)
    buildDirect()
    if (rockProto) scatterRocks()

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
select {
  width: 100%;
  background: #0a1118;
  border: 1px solid #22323f;
  color: #dbe7ee;
  padding: 8px;
  border-radius: 6px;
  font-size: 13px;
}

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
.view-tabs {
  position: absolute; top: 12px; right: 14px; z-index: 4;
  display: flex; gap: 6px;
  background: rgba(8, 16, 23, 0.8); padding: 4px; border-radius: 8px;
}
.view-tabs button {
  background: transparent; border: none; color: #7f9dac;
  font-size: 12px; padding: 5px 10px; border-radius: 6px; cursor: pointer;
}
.view-tabs button.active { background: #16323a; color: #38e2d0; }

.cam-tabs {
  position: absolute; top: 50px; right: 14px; z-index: 4;
  display: flex; gap: 6px;
  background: rgba(8, 16, 23, 0.8); padding: 4px; border-radius: 8px;
}
.cam-tabs button {
  background: transparent; border: none; color: #7f9dac;
  font-size: 12px; padding: 5px 10px; border-radius: 6px; cursor: pointer;
}
.cam-tabs button:hover { color: #38e2d0; }

.stage-story {
  position: absolute; top: 96px; left: 50%; transform: translateX(-50%);
  z-index: 3; font-size: 13px; color: #a9bfcd;
  background: rgba(8, 16, 23, 0.78); padding: 6px 14px; border-radius: 16px;
  pointer-events: none; white-space: nowrap;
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
.stage-badge .bad { color: #ff8a7a; }

.fail-banner {
  background: rgba(255, 90, 90, 0.1);
  border: 1px solid #7a3333;
  border-left: 3px solid #ff6b6b;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.fail-banner b { display: block; font-size: 13px; color: #ff9b8d; margin-bottom: 4px; }
.fail-banner span { font-size: 11px; line-height: 1.55; color: #d7a8a3; }

.metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 18px; }
.metric {
  background: #0a1118;
  border: 1px solid #1e2d3a;
  border-radius: 8px;
  padding: 10px;
}
.metric span { display: block; font-size: 11px; color: #6f8797; margin-bottom: 4px; }
.metric b { font-size: 16px; color: #dbe7ee; }
.metric em { display: block; font-size: 10px; color: #6f8797; font-style: normal; margin-top: 4px; }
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

.dynamic { display: flex; flex-direction: column; gap: 6px; }
.dyn-row {
  display: flex; justify-content: space-between; align-items: center;
  background: #0a1118; padding: 8px 10px; border-radius: 6px; font-size: 12px;
}
.dyn-row span { color: #7f9dac; }
.dyn-row b { color: #dbe7ee; font-weight: 600; }
.dyn-row b.ok { color: #3ddc97; }
.dyn-row b.bad { color: #ff8a7a; }

.foot {
  grid-column: 1 / 4;
  display: flex; align-items: center; justify-content: space-between;
  background: #0d141c; border: 1px solid #1e2d3a; border-radius: 12px;
  padding: 0 18px; font-size: 12px; color: #7f9dac;
}
.legend { display: flex; gap: 18px; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
.sw.path { background: #38e2d0; }
.sw.direct { background: #ff5d73; }
.sw.search { background: #2fbfb1; opacity: 0.6; }
.sw.tree { background: #2f4a2f; }
.sw.building { background: #93a3b1; }
.sw.bird { background: #ff5d73; }
.sw.start { background: #3ddc97; }
.sw.goal { background: #ff5d73; }
</style>