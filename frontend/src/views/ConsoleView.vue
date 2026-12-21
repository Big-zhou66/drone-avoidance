<template>
  <div class="console">
    <!-- ---------------- left: settings ---------------- -->
    <aside class="panel left">
      <h3>场景</h3>
      <div class="preset-row">
        <button v-for="p in presets" :key="p.id" @click="applyPreset(p.id)" :title="p.title">{{ p.name }}</button>
      </div>
      <label>
        <span>随机种子</span>
        <div class="seed-row">
          <input v-model.number="form.seed" type="number" />
          <button class="mini" @click="randomSeed">随机</button>
        </div>
      </label>
      <label>
        <span>规划器</span>
        <select v-model="form.planner">
          <option value="3d">3D A*（密林推荐）</option>
          <option value="2.5d">2.5D A* + APF（对照组）</option>
        </select>
      </label>
      <p class="hint">{{ plannerHint }}</p>
      <label>
        <span>树木数量 <b>{{ form.trees }}</b></span>
        <input v-model.number="form.trees" type="range" min="0" max="500" step="10" />
      </label>
      <label>
        <span>安全距离 <b>{{ form.safety }} m</b></span>
        <input v-model.number="form.safety" type="range" min="3" max="12" step="0.5" />
      </label>
      <p class="hint">判定阈值 = 安全距离 + 机体半径 0.5 m → <b>{{ safetyThreshold }} m</b>（指标里的最小间距按“中心→障碍表面”计）</p>
      <label>
        <span>基准风速 <b>{{ form.wind }} m/s</b></span>
        <input v-model.number="form.wind" type="range" min="0" max="10" step="0.5" />
      </label>
      <label>
        <span>风向（吹向方位角） <b>{{ form.windDir }}°</b></span>
        <input v-model.number="form.windDir" type="range" min="0" max="355" step="5" />
      </label>
      <p class="hint">风速/风向是 10 m 高度基准；实际风场会受地形坡度、迎风上升/背风下沉影响。</p>
      <label>
        <span>初始电量 <b>{{ form.battery }}%</b></span>
        <input v-model.number="form.battery" type="range" min="20" max="100" step="5" />
      </label>
      <p class="hint">100% = 可用电量（{{ batteryInfo }}）；到达后剩余低于返航余量会触发中止返航。</p>
      <label>
        <span>感知半径 <b>{{ form.perception === 0 ? "全知" : form.perception + " m" }}</b></span>
        <input v-model.number="form.perception" type="range" min="0" max="150" step="5" />
      </label>
      <p class="hint" :class="{ warn: form.perception > 0 && form.perception < sensorMin }">{{ perceptionHint }}</p>
      <label>
        <span>巡航高度 <b>{{ form.agl }} m</b></span>
        <input v-model.number="form.agl" type="range" min="6" max="30" step="1" />
      </label>

      <details class="adv">
        <summary>高级场景（建筑 / 飞鸟 / 禁飞区）</summary>
        <label>
          <span>建筑数量 <b>{{ form.buildings }}</b></span>
          <input v-model.number="form.buildings" type="range" min="0" max="40" step="1" />
        </label>
        <label>
          <span>飞鸟数量 <b>{{ form.birds }}</b></span>
          <input v-model.number="form.birds" type="range" min="0" max="20" step="1" />
        </label>
        <label class="check-line"><input v-model="form.nfzOn" type="checkbox" /> 启用禁飞区</label>
        <div class="nfz-edit" v-if="form.nfzOn">
          <div class="nfz-row" v-for="(z, i) in form.nfz" :key="i">
            <span>NFZ{{ i + 1 }}</span>
            <input v-model.number="z.x" type="number" step="5" title="中心 x" />
            <input v-model.number="z.z" type="number" step="5" title="中心 z" />
            <input v-model.number="z.r" type="number" min="1" step="1" title="半径" />
          </div>
          <p class="hint">顺序为 x / z / 半径（单位 m），超出地图的禁飞区会失效。</p>
        </div>
      </details>

      <h3>起点 / 终点</h3>
      <div class="pick-row">
        <button :class="{ active: pickMode === 'start' }" @click="pickMode = 'start'">
          <i class="dot green"></i> 设置起点 / Home
        </button>
        <button :class="{ active: pickMode === 'goal' }" @click="pickMode = 'goal'">
          <i class="dot red"></i> 设置终点
        </button>
      </div>
      <p class="hint" v-if="pickMode">点击地面选择{{ pickMode === 'start' ? '起点' : '终点' }}</p>
      <p class="hint" v-else>在三维场景点击地面选点；起点同时是 Home/返航点；选定坐标会吸附到 4 m 规划网格。</p>
      <div class="coords">
        <span>起点 / Home {{ coords(start) }}</span>
        <span>终点 {{ coords(goal) }}</span>
      </div>

      <div class="runbar">
        <button class="run" :disabled="loading" @click="runPlan">
          {{ loading ? '规划中…' : '运行规划' }}
        </button>
        <button class="ghost" @click="resetParams" :disabled="loading">恢复默认</button>
      </div>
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
        {{ data.trees.length }} 棵树 · {{ data.buildings?.length || 0 }} 栋建筑 · {{ data.bird_count ?? 0 }} 只飞鸟 · {{ data.nfz?.length || 0 }} 个禁飞区 → {{ data.plan?.success ? '自动规划一条安全航线' : '规划失败（原因见右侧）' }}
      </div>
      <div class="stage-hint" v-if="pickMode">
        正在拾取{{ pickMode === 'start' ? '起点' : '终点' }}…
      </div>
      <div class="stage-badge" v-if="data">
        <span :class="data.plan?.success ? 'ok' : 'bad'">● {{ data.plan?.success ? '规划完成' : '规划失败' }}</span>
        <span v-if="data.plan?.success">{{ data.plan.expanded }} 节点</span>
        <span v-if="data.plan?.success">{{ data.plan.elapsed_ms }} ms</span>
        <span v-else>原因见右侧</span>
      </div>
      <div ref="stageRef" class="canvas-host" v-show="viewMode === 'global'"></div>
      <TopDownView
        v-if="viewMode === 'top'"
        :trees="data?.trees"
        :buildings="data?.buildings"
        :nfz="data?.nfz"
        :path="data?.path"
        :start="start"
        :goal="goal"
        :safety="form.safety"
        :extent="data?.terrain?.extent || 100"
        :min-clearance="data?.metrics?.min_clearance"
      />
      <ProfileView
        v-if="viewMode === 'profile'"
        :trajectory="data?.trajectory"
        :terrain="data?.terrain"
      />
    </div>

    <!-- ---------------- right: metrics ---------------- -->
    <aside class="panel right">
      <div class="verdict" v-if="data" :class="verdict?.cls">
        <span>任务结论</span>
        <b>{{ verdict?.text }}</b>
        <em>{{ verdict?.note }}</em>
      </div>
      <div class="fail-banner" v-if="data && data.outcome && data.outcome !== 'COMPLETE'">
        <b>{{ failureTitle }}</b>
        <span>{{ data.failure_reason || data.outcome_reason }}</span>
      </div>
      <div class="metrics" v-if="data">
        <div class="metric" :class="data.metrics.success ? 'pass' : 'fail'">
          <span>避障结果</span>
          <b>{{ data.metrics.success ? '成功' : '失败' }}</b>
          <em>到达且全程净空达标</em>
        </div>
        <div class="metric" :class="data.metrics.feasible ? 'pass' : 'fail'">
          <span>综合可行</span>
          <b>{{ data.metrics.feasible ? '可行' : '不可行' }}</b>
          <em>避障 + 动力学 + 电量 + 风场</em>
        </div>
        <div class="metric">
          <span>最小间距</span>
          <b>{{ fmt(data.metrics.min_clearance, 'm') }}</b>
          <em>中心→障碍表面；判定阈值 {{ fmt(data.safety?.effective, 'm') }}</em>
        </div>
        <div class="metric">
          <span>机体净空</span>
          <b>{{ fmt(data.metrics.hull_clearance, 'm') }}</b>
          <em>= 最小间距 − 机体半径 0.5 m</em>
        </div>
        <div class="metric">
          <span>碰撞次数</span>
          <b>{{ fmt(data.metrics.collision_count) }}</b>
          <em>要求 0 次</em>
        </div>
        <div class="metric">
          <span>路径长度</span>
          <b>{{ fmt(data.metrics.path_length, 'm') }}</b>
          <em>直飞 {{ directDist?.toFixed(0) }} m</em>
        </div>
        <div class="metric">
          <span>飞行时间</span>
          <b>{{ fmt(data.metrics.flight_time, 's') }}</b>
        </div>
        <div class="metric">
          <span>能耗 / 剩余电量</span>
          <b>{{ fmt(data.metrics.energy, 'Wh') }} / {{ fmt(data.metrics.battery_pct, '%') }}</b>
          <em>100% = 可用电量；返航预留 {{ data.vehicle?.reserve_wh ?? 22.2 }} Wh</em>
        </div>
      </div>
      <p class="hint" v-else>点击「运行规划」查看指标</p>
      <p class="hint delta" v-if="lastDelta">相比上一轮：{{ lastDelta }}</p>

      <h3>决策分段</h3>
      <p class="hint" v-if="segments.length">CRUISE 巡航 · DETOUR 绕行 · HOVER 悬停 · RETURN 返航/中止；依据为逐点 TTC 与净空</p>
      <div class="segments" v-if="segments.length">
        <div class="seg" v-for="(s, i) in segments" :key="i">
          <div class="seg-main">
            <span class="seg-beh" :class="s[2].toLowerCase()">{{ behaviorCn(s[2]) }} <small>{{ s[2] }}</small></span>
            <span class="seg-why">{{ reasonCn(s[3]) }}</span>
          </div>
          <span class="seg-time">{{ segTime(s) }}</span>
        </div>
      </div>
      <p class="hint" v-else>暂无决策数据</p>

      <h3>动态障碍</h3>
      <div class="dynamic" v-if="data?.dynamic">
        <div class="dyn-row"><span>飞鸟</span><b>{{ data.bird_count ?? 0 }} 只</b></div>
        <div class="dyn-row"><span>最小距离</span><b>{{ fmt(data.dynamic.min_distance, 'm') }}</b></div>
        <div class="dyn-row"><span>悬停避让</span><b>{{ data.dynamic.hover_log?.length || 0 }} 次</b></div>
        <div class="dyn-row"><span>状态</span><b :class="data.dynamic.resolved ? 'ok' : 'bad'">{{ data.dynamic.resolved ? '已避让' : '仍有冲突' }}</b></div>
        <div class="dyn-sub" v-if="data.dynamic.birds?.length">
          <div class="dyn-row" v-for="b in data.dynamic.birds" :key="b.bird_id">
            <span>鸟 #{{ b.bird_id }} 最近距离</span>
            <b>{{ fmt(b.min_distance, 'm') }} @ {{ fmt(b.t, 's') }}</b>
          </div>
        </div>
        <div class="dyn-sub" v-if="data.dynamic.hover_log?.length">
          <div class="dyn-row" v-for="(h, i) in data.dynamic.hover_log" :key="'h' + i">
            <span>悬停：鸟 #{{ h.bird_id }}</span>
            <b>{{ fmt(h.t_hover, 's') }} 起 · {{ fmt(h.duration, 's') }}</b>
          </div>
        </div>
      </div>
      <p class="hint" v-else-if="data">动态障碍未评估（规划失败或任务未起飞）。</p>

      <h3>现实约束</h3>
      <div class="dynamic" v-if="data?.metrics">
        <div class="dyn-row"><span>感知半径（实际）</span><b>{{ data.realism?.perception_range ? data.realism.perception_range + ' m' : '全知' }}</b></div>
        <div class="dyn-row"><span>最大空速</span><b>{{ fmt(data.metrics.max_speed, 'm/s') }}</b></div>
        <div class="dyn-row"><span>最大侧向加速度</span><b>{{ fmt(data.metrics.max_lat_accel, 'm/s²') }}</b></div>
        <div class="dyn-row"><span>最大爬升 / 下降</span><b>{{ fmt(data.metrics.max_climb, 'm/s') }} / {{ fmt(data.metrics.max_descent, 'm/s') }}</b></div>
        <div class="dyn-row"><span>动态可行</span><b :class="data.metrics.dynamic_ok ? 'ok' : 'bad'">{{ fmtBool(data.metrics.dynamic_ok) }}</b></div>
        <div class="dyn-row"><span>平滑度</span><b>{{ fmt(data.metrics.smoothness) }} rad/m</b></div>
        <div class="dyn-row"><span>电池余量</span><b :class="data.metrics.battery_ok ? 'ok' : 'bad'">{{ data.metrics.battery_ok ? '充足' : '不足' }}</b></div>
        <div class="dyn-row"><span>基准风 / 风向</span><b>{{ data.wind?.speed ?? 0 }} m/s · {{ data.wind?.direction_deg ?? 315 }}°</b></div>
        <div class="dyn-row"><span>最大风速（含地形）</span><b>{{ fmt(data.metrics.wind_max, 'm/s') }}</b></div>
        <div class="dyn-row"><span>风约束</span><b :class="!data.metrics.wind_infeasible ? 'ok' : 'bad'">{{ data.metrics.wind_infeasible ? '不可行' : '可行' }}</b></div>
      </div>
      <p class="hint">RTH 为决策级保护（中止任务并返航），当前不模拟空中返航轨迹。</p>

      <h3>导出 / 历史</h3>
      <div class="btn-row">
        <button class="ghost" @click="exportJson" :disabled="!data">导出 JSON</button>
        <button class="ghost" @click="exportCsv" :disabled="!data">导出 CSV</button>
      </div>
      <details class="hist" v-if="history.length">
        <summary>最近运行 {{ history.length }} 次（点击重跑）</summary>
        <div class="hist-row" v-for="(h, i) in history" :key="i">
          <div class="hist-main">
            <b :class="h.outcome === 'COMPLETE' ? 'ok' : 'bad'">{{ h.outcomeLabel || h.outcome }}</b>
            <span>seed {{ h.seed }} · {{ h.planner }}</span>
          </div>
          <div class="hist-meta">净空 {{ fmt(h.clearance, 'm') }} · 路径 {{ fmt(h.path, 'm') }} · 时间 {{ fmt(h.time, 's') }} · 能耗 {{ fmt(h.energy, 'Wh') }} · 电量 {{ fmt(h.battery, '%') }}</div>
          <button class="mini" @click="rerunHistory(h)">重跑</button>
        </div>
      </details>
      <p class="hint" v-else>还没有历史记录。</p>
    </aside>

    <!-- ---------------- footer ---------------- -->
    <footer class="foot">
      <div class="legend">
        <span><i class="sw path"></i>规划航迹（安全）</span>
        <span><i class="sw direct"></i>直飞参考</span>
        <span><i class="sw search"></i>搜索扩展</span>
        <span><i class="sw tree"></i>障碍（树）</span>
        <span><i class="sw building"></i>建筑</span>
        <span><i class="sw bird"></i>飞鸟</span>
        <span><i class="sw nfz"></i>禁飞区</span>
        <span><i class="sw start"></i>起点 / Home</span>
        <span><i class="sw goal"></i>终点</span>
      </div>
      <div class="foot-info" v-if="data">
        种子 {{ data.seed }} · 树 {{ data.trees.length }} · 建筑 {{ data.building_count ?? data.buildings?.length ?? 0 }} · 飞鸟 {{ data.bird_count ?? 0 }} · 轨迹 {{ data.plan?.success ? data.trajectory.length + ' 点' : '未生成' }}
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

const history = ref([])
const HISTORY_KEY = 'uav.console.history.v2'
const LAST_KEY = 'uav.console.last.v2'

const DEFAULTS = {
  seed: 20261210, trees: 260, buildings: 8, birds: 4, safety: 5, agl: 12,
  planner: '3d', wind: 3, windDir: 315, battery: 100, perception: 0, nfzOn: true,
}
const DEFAULT_NFZ = () => [{ x: 0, z: 40, r: 30 }, { x: 60, z: -70, r: 26 }]
const form = reactive({ ...DEFAULTS, nfz: DEFAULT_NFZ() })

const presets = [
  { id: 'default', name: '默认密林', title: 'v4：260 树 / 8 建筑 / 4 鸟 / 2 禁飞区', patch: { ...DEFAULTS } },
  { id: 'open', name: '开阔', title: '60 树 / 4 建筑 / 2 鸟', patch: { trees: 60, buildings: 4, birds: 2 } },
  { id: 'strongwind', name: '强风', title: '8 m/s 基准风（山脊处更强）', patch: { wind: 8, windDir: 315 } },
  { id: 'lowbattery', name: '低电量', title: '20% 初始电量，验证中止返航保护', patch: { battery: 20 } },
  { id: 'perception', name: '感知受限', title: '感知半径 60 m，滚动重规划', patch: { perception: 60 } },
  { id: 'nonfz', name: '无禁飞区', title: '关闭两个禁飞区', patch: { nfzOn: false } },
  { id: 'planner25d', name: '2.5D 对照', title: '2.5D A* + APF（对照组）', patch: { planner: '2.5d' } },
]

const plannerHint = computed(() => (
  form.planner === '3d'
    ? '3D A*：4 m × 6 m 体素、26 邻域、加权启发；AGL 8–60 m，密林推荐。'
    : '2.5D A* + APF：2D 栅格 A* 给全局引导，人工势场局部避障；对照组，密林下易绕圈并超出电量。'
))
const safetyThreshold = computed(() => (Number(form.safety) + 0.5).toFixed(1))
const sensorMin = computed(() => data.value?.safety?.sensor_min ?? 22)
const batteryInfo = computed(() => {
  const v = data.value?.vehicle
  return `可用 ${v?.usable_wh ?? 88.8} Wh（容量 111 Wh 的 80%），返航余量 ${v?.reserve_wh ?? 22.2} Wh（占可用电量的 25%）`
})
const perceptionHint = computed(() => {
  if (!form.perception) return '0 = 全知地图（不限制感知）；低于当前场景建议值会失败。'
  if (form.perception < sensorMin.value) {
    return `低于当前场景建议值 ${sensorMin.value} m：未知障碍可能发现过晚，导致规划失败。`
  }
  return `当前场景建议 ≥ ${sensorMin.value} m（最大障碍半径 + 安全阈值 + 规划余量）。`
})

function randomSeed() {
  form.seed = Math.floor(100000 + Math.random() * 900000)
}

function loadPreset(id) {
  const p = presets.find((x) => x.id === id)
  if (!p) return false
  Object.assign(form, p.patch)
  if (id === 'default') {
    form.nfz = DEFAULT_NFZ()
    form.nfzOn = true
    start.value = null
    goal.value = null
  }
  return true
}

function applyPreset(id) {
  if (loadPreset(id)) runPlan()
}

function resetParams() {
  Object.assign(form, DEFAULTS)
  form.nfz = DEFAULT_NFZ()
  start.value = null
  goal.value = null
  runPlan()
}

function applyQueryOverrides(qp) {
  const fields = ['seed', 'trees', 'buildings', 'birds', 'safety', 'agl', 'wind', 'windDir', 'battery', 'perception']
  for (const f of fields) {
    if (qp.has(f)) {
      const v = Number(qp.get(f))
      if (!Number.isNaN(v)) form[f] = v
    }
  }
  if (qp.has('planner') && ['3d', '2.5d'].includes(qp.get('planner'))) form.planner = qp.get('planner')
  if (qp.has('nfzOn')) form.nfzOn = !['0', 'false', 'off'].includes(qp.get('nfzOn'))
}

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

const verdict = computed(() => {
  const d = data.value
  if (!d) return null
  if (d.outcome === 'COMPLETE') {
    return { text: d.outcome_label || '任务成功', cls: 'ok', note: '安全到达；避障、动力学、电量、风场均达标' }
  }
  if (d.outcome === 'RETURN') {
    return { text: d.outcome_label || '中止任务并返航', cls: 'bad', note: `保护动作：${d.action_label || '返航保护'}；原因见下方红框` }
  }
  if (d.outcome === 'HOVER') {
    return { text: d.outcome_label || '悬停等待', cls: 'warn', note: `保护动作：${d.action_label || '悬停等待'}；原因见下方红框` }
  }
  return { text: d.outcome_label || '任务失败', cls: 'bad', note: `保护动作：${d.action_label || '中止任务'}；原因见下方红框` }
})

const lastDelta = computed(() => {
  const cur = data.value?.metrics
  const prev = history.value[1]
  if (!cur || !prev) return null
  const parts = []
  const add = (label, c, p, unit, digits = 1) => {
    if (c === null || c === undefined || p === null || p === undefined) return
    const d = Number(c) - Number(p)
    if (!Number.isFinite(d)) return
    parts.push(`${label} ${d >= 0 ? '+' : ''}${d.toFixed(digits)} ${unit}`)
  }
  add('净空', cur.min_clearance, prev.clearance, 'm', 2)
  add('路径', cur.path_length, prev.path, 'm', 1)
  add('时间', cur.flight_time, prev.time, 's', 1)
  add('能耗', cur.energy, prev.energy, 'Wh', 2)
  add('电量', cur.battery_pct, prev.battery, '%', 1)
  return parts.length ? parts.join(' · ') : null
})

const BEHAVIOR_CN = { CRUISE: '巡航', DETOUR: '绕行', CLIMB: '爬升', HOVER: '悬停', RETURN: '返航 / 中止' }
const REASON_CN = {
  'clearance below safety distance': '净空低于安全距离',
  'danger-level risk': '危险级风险（TTC 或净空超限）',
  'warning-level risk': '警告级风险（接近安全阈值）',
  'clearance ok': '净空充足',
  'no safe plan': '无可行航路',
}

function fmt(v, unit = '') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return unit ? `${v} ${unit}` : String(v)
}

function fmtBool(v) {
  if (v === null || v === undefined) return '—'
  return v ? '是' : '否'
}

function behaviorCn(b) {
  return BEHAVIOR_CN[b] || b
}

function reasonCn(r) {
  return REASON_CN[r] || r || ''
}

function segTime(s) {
  if (!s || s[0] === s[1]) return '未执行'
  return `${s[0].toFixed(1)} → ${s[1].toFixed(1)} s`
}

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
      const inst = new THREE.InstancedMesh(geo, mat, idxs.length * 3)
      inst.castShadow = true
      inst.receiveShadow = false
      inst.frustumCulled = false

      idxs.forEach((treeIndex, k) => {
        const [x, z, ground, radius, height] = trees[treeIndex]
        dummy.position.set(x, ground + height / 2, z)
        dummy.scale.set(radius * 2, height, 1)
        ;[0, Math.PI / 3, (2 * Math.PI) / 3].forEach((rot, r) => {
          dummy.rotation.set(0, rot, 0)
          dummy.updateMatrix()
          inst.setMatrixAt(k * 3 + r, dummy.matrix)
        })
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

  const is3d = search?.mode === '3d'
  const pos = new Float32Array(order.length * 3)
  order.forEach((p, i) => {
    if (is3d) {
      pos[i * 3] = p[0]
      pos[i * 3 + 1] = p[1]
      pos[i * 3 + 2] = p[2]
    } else {
      pos[i * 3] = p[0]
      pos[i * 3 + 1] = heightAt(p[0], p[1]) + 1.5
      pos[i * 3 + 2] = p[1]
    }
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setDrawRange(0, 0)

  const mat = new THREE.PointsMaterial({
    color: 0x2fbfb1,
    size: is3d ? 2.2 : 2.0,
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
    const geo = new THREE.SphereGeometry(2.2, 12, 12)
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false, depthWrite: false })
    const m = new THREE.Mesh(geo, mat)
    m.position.set(b.x0, b.y0, b.z0)
    m.renderOrder = 15
    birdGroup.add(m)

    const lb = makeLabel(`鸟 #${b.id}`, b.x0, b.y0 + 10, b.z0, '#ff9baa')
    lb.scale.set(13, 3.2, 1)
    birdGroup.add(lb)

    // direction line
    const dir = new THREE.Vector3(b.vx, b.vy || 0, b.vz).normalize().multiplyScalar(24)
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
      new THREE.CylinderGeometry(r, r, 100, 40, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
    )
    cyl.position.set(x, y + 50, z)
    nfzGroup.add(cyl)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(1, r - 1.2), r, 56),
      new THREE.MeshBasicMaterial({ color: 0xff6b6b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, y + 1.2, z)
    nfzGroup.add(ring)
    const lb = makeLabel('禁飞区', x, y + 106, z, '#ff9b8d')
    lb.scale.set(16, 4, 1)
    nfzGroup.add(lb)
  }
  scene.add(nfzGroup)
}

function hitsStaticObstacle(x, y, z) {
  for (const t of data.value?.trees || []) {
    const [ox, oz, ground, radius, height] = t
    if (Math.hypot(x - ox, z - oz) < radius && y > ground && y < ground + height) return true
  }
  for (const b of data.value?.buildings || []) {
    const [ox, oz, ground, radius, height] = b
    if (Math.hypot(x - ox, z - oz) < radius && y > ground && y < ground + height) return true
  }
  for (const n of data.value?.nfz || []) {
    if (Math.hypot(x - n[0], z - n[1]) < n[2]) return true
  }
  return false
}

function buildDirect() {
  if (directGroup) disposeGroup(directGroup)
  directGroup = new THREE.Group()
  const s = start.value
  const g = goal.value
  if (!s || !g) return

  const sy = terrainAt(s[0], s[1]) + form.agl
  const gy = terrainAt(g[0], g[1]) + form.agl

  // sample the straight line for terrain / tree / building / NFZ collisions
  let hit = null
  for (let i = 0; i <= 300; i++) {
    const t = i / 300
    const x = s[0] + (g[0] - s[0]) * t
    const z = s[1] + (g[1] - s[1]) * t
    const y = sy + (gy - sy) * t
    if (y < terrainAt(x, z) || hitsStaticObstacle(x, y, z)) {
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
  if (start.value) markerGroup.add(makeLabel('起点/Home', start.value[0] - 8, (sy ?? heightAt(...start.value)) + 14, start.value[1], '#3ddc97'))
  if (goal.value) markerGroup.add(makeLabel('终点', goal.value[0] + 8, (gy ?? heightAt(...goal.value)) + 14, goal.value[1], '#ff8a7a'))

  const traj = data.value?.trajectory ?? []
  if (traj.length) {
    let top = traj[0]
    for (const p of traj) if (p[1] > top[1]) top = p
    markerGroup.add(makeLabel(`最高 ${top[1].toFixed(0)} m`, top[0] + 18, top[1] + 20, top[2], '#ffd166'))
  }
  scene.add(markerGroup)
}

function hazardAt(x, z) {
  for (const t of data.value?.trees || []) {
    if (Math.hypot(x - t[0], z - t[1]) < t[3] + 1) return '树冠'
  }
  for (const b of data.value?.buildings || []) {
    if (Math.hypot(x - b[0], z - b[1]) < b[3] + 1) return '建筑'
  }
  for (const n of data.value?.nfz || []) {
    if (Math.hypot(x - n[0], z - n[1]) < n[2]) return '禁飞区'
  }
  return ''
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
  const hazard = hazardAt(p.x, p.z)
  if (hazard) {
    error.value = `所选点位于${hazard}内，请换一个位置（起点同时是 Home/返航点）。`
    return
  }
  error.value = ''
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

function renderResult(json) {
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
}

function snapshotForm() {
  return JSON.parse(JSON.stringify({
    seed: form.seed, trees: form.trees, buildings: form.buildings, birds: form.birds,
    safety: form.safety, agl: form.agl, planner: form.planner, wind: form.wind,
    windDir: form.windDir, battery: form.battery, perception: form.perception,
    nfzOn: form.nfzOn, nfz: form.nfz,
  }))
}

function applyParams(params) {
  if (!params) return
  Object.assign(form, params)
  if (!Array.isArray(form.nfz)) form.nfz = DEFAULT_NFZ()
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (raw) history.value = JSON.parse(raw)
  } catch {
    history.value = []
  }
}

function pushHistory(json, params, s, g) {
  const m = json.metrics || {}
  history.value.unshift({
    time: new Date().toLocaleString('zh-CN', { hour12: false }),
    seed: json.seed,
    planner: json.planner === '3d' ? '3D A*' : '2.5D+APF',
    outcome: json.outcome,
    outcomeLabel: json.outcome_label || json.outcome,
    clearance: m.min_clearance,
    path: m.path_length,
    time: m.flight_time,
    energy: m.energy,
    battery: m.battery_pct,
    params,
    start: s,
    goal: g,
  })
  history.value = history.value.slice(0, 8)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value))
  } catch {}
}

function saveLast(json) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({
      form: snapshotForm(), start: start.value, goal: goal.value, result: json,
    }))
  } catch {}
}

function restoreLast() {
  try {
    const raw = localStorage.getItem(LAST_KEY)
    if (!raw) return false
    const saved = JSON.parse(raw)
    if (!saved?.result) return false
    applyParams(saved.form)
    start.value = saved.start
    goal.value = saved.goal
    data.value = saved.result
    renderResult(saved.result)
    return true
  } catch {
    return false
  }
}

async function runPlan() {
  loading.value = true
  error.value = ''
  try {
    const payload = {
      seed: form.seed,
      trees: form.trees,
      buildings: form.buildings,
      birds: form.birds,
      planner: form.planner,
      safety: form.safety,
      agl: form.agl,
      wind_speed: form.wind,
      wind_dir: form.windDir,
      battery_soc: form.battery / 100,
      perception_range: form.perception,
      nfz: form.nfzOn ? form.nfz.map((z) => [z.x, z.z, z.r]) : [],
      start: start.value,
      goal: goal.value,
    }
    const params = snapshotForm()
    const res = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      let msg = 'HTTP ' + res.status
      try {
        const body = await res.json()
        if (body?.detail) msg = body.detail
      } catch {}
      throw new Error(msg)
    }
    const json = await res.json()
    data.value = json
    start.value = json.start
    goal.value = json.goal
    renderResult(json)
    pushHistory(json, params, json.start, json.goal)
    saveLast(json)
  } catch (e) {
    error.value = '规划失败：' + e.message
  } finally {
    loading.value = false
  }
}

function rerunHistory(h) {
  applyParams(h.params)
  start.value = h.start ? [...h.start] : null
  goal.value = h.goal ? [...h.goal] : null
  runPlan()
}

function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function exportJson() {
  if (!data.value) return
  downloadText(`uav_plan_${data.value.seed}.json`, JSON.stringify({
    params: snapshotForm(), start: start.value, goal: goal.value, result: data.value,
  }, null, 2))
}

function exportCsv() {
  if (!data.value) return
  const m = data.value.metrics || {}
  const head = ['seed', 'planner', 'outcome', 'success', 'feasible', 'min_clearance_m', 'hull_clearance_m', 'path_length_m', 'flight_time_s', 'energy_wh', 'battery_pct', 'wind_max_ms', 'max_speed_ms']
  const row = [data.value.seed, data.value.planner, data.value.outcome, m.success, m.feasible, m.min_clearance, m.hull_clearance, m.path_length, m.flight_time, m.energy, m.battery_pct, m.wind_max, m.max_speed]
  const csv = '\uFEFF' + head.join(',') + '\n' + row.map((v) => (v === null || v === undefined ? '—' : v)).join(',') + '\n'
  downloadText(`uav_metrics_${data.value.seed}.csv`, csv, 'text/csv;charset=utf-8')
}

watch(pickMode, (v) => {
  if (v) error.value = ''
})

onMounted(() => {
  initScene()
  loadHistory()
  const qp = new URLSearchParams(location.search)
  const hasOverride = ['preset', 'seed', 'trees', 'buildings', 'birds', 'safety', 'agl', 'planner', 'wind', 'windDir', 'battery', 'perception', 'nfzOn']
    .some((k) => qp.has(k))
  if (hasOverride) {
    if (qp.get('preset')) loadPreset(qp.get('preset'))
    applyQueryOverrides(qp)
    runPlan()
  } else if (!restoreLast()) {
    runPlan()
  }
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
.hint.delta {
  background: #0a1118; border: 1px solid #1e2d3a; border-radius: 6px;
  padding: 6px 8px; color: #9fb6c3;
}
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
.sw.nfz { background: #ff6b6b; opacity: 0.75; }

/* ---- ergonomics: presets, hints, sticky run bar -------------------------- */
.preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.preset-row button {
  background: #0a1118; border: 1px solid #22323f; color: #9fb6c3;
  border-radius: 12px; padding: 4px 8px; font-size: 11px; cursor: pointer;
}
.preset-row button:hover { border-color: #38e2d0; color: #38e2d0; }
.seed-row { display: flex; gap: 6px; }
.seed-row input { flex: 1; }
.mini {
  background: #0a1118; border: 1px solid #22323f; color: #9fb6c3;
  border-radius: 6px; padding: 0 8px; font-size: 11px; cursor: pointer; white-space: nowrap;
}
.mini:hover { border-color: #38e2d0; color: #38e2d0; }
.ghost {
  background: #0a1118; border: 1px solid #22323f; color: #a9bfcd;
  border-radius: 8px; padding: 8px 10px; font-size: 12px; cursor: pointer;
}
.ghost:hover { border-color: #38e2d0; color: #38e2d0; }
.ghost:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-row { display: flex; gap: 8px; margin: 8px 0; }
.btn-row .ghost { flex: 1; }

.runbar {
  position: sticky; bottom: -16px; z-index: 5;
  display: flex; gap: 8px; align-items: stretch;
  margin: 10px -16px -16px; padding: 12px 16px 16px;
  background: linear-gradient(180deg, rgba(13, 20, 28, 0), #0d141c 35%);
}
.runbar .run { flex: 1; margin-top: 0; }
.runbar .ghost { padding: 0 10px; font-size: 11px; }

.adv {
  border: 1px solid #1e2d3a; border-radius: 8px; padding: 8px 10px;
  margin: 10px 0 6px; background: #0a1118;
}
.adv summary { cursor: pointer; font-size: 12px; color: #9fb6c3; }
.adv label { margin: 10px 0 6px; font-size: 12px; }
.adv .hint { margin-bottom: 2px; }
.nfz-edit { margin-top: 8px; }
.nfz-row {
  display: grid; grid-template-columns: 34px 1fr 1fr 1fr; gap: 4px;
  align-items: center; margin-bottom: 4px;
}
.nfz-row span { font-size: 10px; color: #7f9dac; }
.nfz-row input { padding: 4px 2px; font-size: 11px; min-width: 0; }
.check-line { display: flex; align-items: center; gap: 6px; }
.check-line input { width: auto; }
.hint.warn { color: #ffb048; }

.verdict {
  background: #0a1118; border: 1px solid #1e2d3a; border-radius: 10px;
  padding: 10px 12px; margin-bottom: 10px;
}
.verdict span { display: block; font-size: 11px; color: #6f8797; letter-spacing: 1px; margin-bottom: 4px; }
.verdict b { font-size: 18px; color: #dbe7ee; }
.verdict em { display: block; font-size: 11px; font-style: normal; color: #7f9dac; margin-top: 5px; line-height: 1.5; }
.verdict.ok { border-color: #2b6f6a; }
.verdict.ok b { color: #38e2d0; }
.verdict.bad { border-color: #7a3333; }
.verdict.bad b { color: #ff8a7a; }
.verdict.warn { border-color: #806326; }
.verdict.warn b { color: #ffd166; }

.dyn-sub { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.dyn-sub .dyn-row { background: #081017; font-size: 11px; padding: 6px 10px; }

.seg-main { display: flex; flex-direction: column; gap: 2px; }
.seg-beh small { font-size: 10px; font-weight: 400; color: #6f8797; margin-left: 4px; }
.seg-why { font-size: 10px; color: #6f8797; }
.seg-beh.return { color: #ff8a7a; }
.seg-beh.climb { color: #5aa9e6; }

.hist {
  margin-top: 8px; border: 1px solid #1e2d3a; border-radius: 8px;
  padding: 8px 10px; background: #0a1118;
}
.hist summary { cursor: pointer; font-size: 12px; color: #9fb6c3; }
.hist-row {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 8px 0; border-top: 1px solid #14212b;
}
.hist-main { flex: 1 1 100%; display: flex; gap: 8px; align-items: center; font-size: 11px; color: #7f9dac; }
.hist-main b { font-size: 12px; }
.hist-main b.ok { color: #38e2d0; }
.hist-main b.bad { color: #ff8a7a; }
.hist-meta { flex: 1; font-size: 10px; color: #6f8797; }
.legend { gap: 14px; }
</style>