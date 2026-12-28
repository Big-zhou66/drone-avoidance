<template>
  <div class="xray-panel">
    <div class="xp-head">
      <div>
        <b>算法复盘</b>
        <span class="xp-sub">X-RAY</span>
      </div>
      <button class="mini" type="button" @click="$emit('start-tour')">30 s 导览</button>
    </div>

    <div class="xp-tabs" role="tablist" aria-label="复盘信息">
      <button type="button" role="tab" :aria-selected="tab === 'why'" :class="{ active: tab === 'why' }" @click="tab = 'why'">为什么</button>
      <button type="button" role="tab" :aria-selected="tab === 'events'" :class="{ active: tab === 'events' }" @click="tab = 'events'">事件 <em>{{ events.length }}</em></button>
      <button type="button" role="tab" :aria-selected="tab === 'layers'" :class="{ active: tab === 'layers' }" @click="tab = 'layers'">图层</button>
    </div>

    <!-- ---------------- why ---------------- -->
    <template v-if="tab === 'why'">
      <div class="why" v-if="why">
        <div class="why-head">
          <b>{{ why.title }}</b>
          <span class="why-badge" v-if="why.badge">{{ why.badge }}</span>
        </div>
        <div class="why-rows">
          <div class="why-row" v-for="(r, i) in visibleRows" :key="i">
            <span>{{ r.label }}</span>
            <b>{{ r.value }}</b>
          </div>
        </div>
        <button class="link-btn" v-if="(why.rows?.length || 0) > 3" type="button" @click="whyOpen = !whyOpen">
          {{ whyOpen ? '收起' : `展开其余 ${why.rows.length - 3} 项` }}
        </button>
        <p class="why-note" v-if="why.note && whyOpen">{{ why.note }}</p>
        <p class="why-note clamp" v-else-if="why.note">{{ why.note }}</p>
      </div>
      <p class="xp-hint" v-else>点击下方决策段、事件或“关键发现”，查看这段为什么这样飞。</p>

      <div class="xp-block" v-if="findings.length">
        <h4>关键发现 <small>{{ findings.length }}</small></h4>
        <button
          class="finding"
          v-for="f in visibleFindings"
          :key="f.id"
          type="button"
          :class="{ active: selectedFinding && selectedFinding.id === f.id }"
          @click="$emit('select-finding', f)"
        >
          <i class="fd-dot" :class="f.kind"></i>
          <span><b>{{ f.title }}</b><em>{{ f.detail }}</em></span>
        </button>
        <button class="link-btn" v-if="findings.length > 3" type="button" @click="allFindings = !allFindings">
          {{ allFindings ? '收起' : `展开全部 ${findings.length} 条` }}
        </button>
      </div>
    </template>

    <!-- ---------------- events ---------------- -->
    <template v-else-if="tab === 'events'">
      <p class="xp-hint" v-if="!events.length">当前结果没有可列出的事件。</p>
      <div class="event-list" v-else>
        <button
          v-for="ev in events"
          :key="ev.id"
          type="button"
          class="ev-row"
          :class="[ev.importance || 'mid', { active: activeEventId === ev.id }]"
          @click="$emit('select-event', ev)"
        >
          <span class="ev-t">{{ fmtTime(ev.t) }}</span>
          <span class="ev-body"><b>{{ ev.title || ev.short }}</b><em>{{ ev.short || '' }}</em></span>
        </button>
      </div>
    </template>

    <!-- ---------------- layers ---------------- -->
    <template v-else>
      <div class="xp-block">
        <h4>图层预设</h4>
        <div class="preset-btns">
          <button type="button" :class="{ active: activePreset === 'simple' }" @click="$emit('layer-preset', 'simple')">简洁</button>
          <button type="button" :class="{ active: activePreset === 'algo' }" @click="$emit('layer-preset', 'algo')">算法</button>
          <button type="button" :class="{ active: activePreset === 'env' }" @click="$emit('layer-preset', 'env')">环境</button>
        </div>
        <p class="layer-note">简洁：障碍圈 + 安全走廊 + 净空标注 + 直飞/航迹；算法：再加搜索采样与净空场；环境：再加等高线与关卡标注。</p>
      </div>
      <div class="xp-block">
        <h4>细调图层</h4>
        <div class="layers">
          <label v-for="l in layerDefs" :key="l.key" :class="{ dim: replayActive && l.overviewOnly }">
            <input
              type="checkbox"
              :checked="!!layers[l.key]"
              :disabled="replayActive && l.overviewOnly"
              @change="$emit('toggle-layer', l.key)"
            />
            <span>{{ l.label }}</span>
          </label>
        </div>
        <p class="layer-note" v-if="replayActive">近景回放自动隐藏安全走廊/净空场/标注/搜索/鸟预测/地标（避免包住镜头与遮挡画面）；退出回放或切回静态全景可看全部。</p>
        <p class="layer-note" v-else>净空场按巡航高度估算；安全走廊半径 = 判定阈值；青色圈为近航迹障碍的安全圈。</p>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  explain: { type: Object, default: null },
  selectedSegment: { type: Number, default: null },
  selectedFinding: { type: Object, default: null },
  activeEventId: { type: String, default: null },
  layers: { type: Object, default: () => ({}) },
  replayActive: { type: Boolean, default: false },
})
defineEmits(['start-tour', 'select-finding', 'select-event', 'toggle-layer', 'layer-preset'])

const tab = ref('why')
const whyOpen = ref(false)
const allFindings = ref(false)

const PRESETS = {
  simple: { contours: false, landmarks: true, rings: true, field: false, corridor: true, pins: true, search: false, birds: true },
  algo: { contours: false, landmarks: true, rings: true, field: true, corridor: true, pins: true, search: true, birds: true },
  env: { contours: true, landmarks: true, rings: true, field: false, corridor: true, pins: true, search: false, birds: false },
}

const layerDefs = [
  { key: 'contours', label: '等高线' },
  { key: 'landmarks', label: '关卡标注' },
  { key: 'rings', label: '障碍轮廓/安全圈' },
  { key: 'field', label: '净空场', overviewOnly: true },
  { key: 'corridor', label: '安全走廊', overviewOnly: true },
  { key: 'pins', label: '净空标注', overviewOnly: true },
  { key: 'search', label: '搜索采样', overviewOnly: true },
  { key: 'birds', label: '鸟预测航迹', overviewOnly: true },
]

const findings = computed(() => props.explain?.findings || [])
const events = computed(() => props.explain?.events || [])
const visibleFindings = computed(() => (allFindings.value ? findings.value : findings.value.slice(0, 3)))
const activePreset = computed(() => {
  for (const [name, preset] of Object.entries(PRESETS)) {
    if (Object.keys(preset).every((k) => !!props.layers[k] === preset[k])) return name
  }
  return ''
})

const why = computed(() => {
  const ex = props.explain
  if (!ex) return null
  if (props.selectedSegment != null) {
    const s = ex.segments?.[props.selectedSegment]
    if (s) {
      const hovered = s.effectiveBehavior === 'HOVER' && s.behavior !== 'HOVER'
      const span = `${fmtTime(s.t0)}–${fmtTime(s.t1)}`
      return {
        title: `${s.title || s.why?.headline || s.behaviorLabel || s.behavior} · ${span}`,
        badge: hovered ? '悬停' : s.badge || '',
        rows: s.why?.rows || [],
        note: s.why?.note || s.trigger?.text || '',
      }
    }
  }
  if (props.selectedFinding) {
    const f = props.selectedFinding
    return {
      title: f.title || '关键发现',
      badge: f.kind || '',
      rows: [{ label: '说明', value: f.detail || '' }],
      note: f.anchor && Number.isFinite(f.anchor.t) ? `发生在 ${fmtTime(f.anchor.t)}` : '',
    }
  }
  const f = (ex.findings || []).find((x) => x.strength === 'high') || (ex.findings || [])[0]
  if (f) {
    return {
      title: f.title || '关键发现',
      badge: f.kind || '',
      rows: [{ label: '说明', value: f.detail || '' }],
      note: '点击决策段、关键发现或事件可切换解释。',
    }
  }
  if (ex.direct) {
    return {
      title: '直飞参考线',
      badge: ex.direct.blocked ? '不可行' : '可行',
      rows: [
        { label: '直飞最小净空', value: `${Number(ex.direct.minClearance).toFixed(2)} m（阈值 ${Number(ex.threshold).toFixed(1)} m）` },
        { label: '结论', value: ex.direct.explanation || '' },
      ],
      note: '点击决策段可查看绕行/爬升的具体原因。',
    }
  }
  return null
})

const visibleRows = computed(() => {
  const rows = why.value?.rows || []
  return whyOpen.value ? rows : rows.slice(0, 3)
})

watch(
  () => [props.selectedSegment, props.selectedFinding],
  () => {
    whyOpen.value = false
  },
)

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
</script>

<style scoped>
.xray-panel { margin-top: 10px; }
.xp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px; }
.xp-head b { font-size: 13px; color: #162b39; }
.xp-sub { margin-left: 6px; font-size: 10px; letter-spacing: 1.2px; color: #0b9b93; font-weight: 700; }
.xp-tabs {
  display: flex; gap: 2px; padding: 3px; margin-bottom: 9px;
  background: #eef5f7; border-radius: 9px;
}
.xp-tabs button {
  flex: 1; border: none; background: transparent; color: #5b7282; font-size: 11px;
  padding: 5px 4px; border-radius: 7px; cursor: pointer; transition: 0.14s;
}
.xp-tabs button em { font-style: normal; font-size: 9px; opacity: 0.7; margin-left: 2px; }
.xp-tabs button:hover { color: #08736d; }
.xp-tabs button.active { background: #fff; color: #08736d; font-weight: 600; box-shadow: 0 2px 7px rgba(20, 50, 70, 0.1); }
.why {
  border: 1px solid #cfe7e4; background: linear-gradient(180deg, #f7fdfc, #f2faf8);
  border-radius: 10px; padding: 9px 10px 8px;
}
.why-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; }
.why-head b { font-size: 12px; color: #123c3a; line-height: 1.35; }
.why-badge {
  flex: none; font-size: 10px; padding: 1px 6px; border-radius: 999px;
  background: #fff; border: 1px solid #b9ded9; color: #08736d;
}
.why-rows { display: grid; gap: 5px; }
.why-row { display: flex; flex-direction: column; gap: 1px; font-size: 11px; line-height: 1.45; }
.why-row span { color: #728795; font-size: 10px; }
.why-row b { color: #243c4c; font-weight: 600; word-break: break-word; font-size: 11px; }
.why-note { margin: 6px 0 0; font-size: 10px; color: #758b99; line-height: 1.5; }
.why-note.clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.link-btn {
  margin-top: 4px; border: none; background: transparent; color: #0b8079; font-size: 10px;
  padding: 2px 0; cursor: pointer; font-weight: 600;
}
.link-btn:hover { text-decoration: underline; }
.xp-hint { font-size: 11px; color: #7b8f9d; line-height: 1.5; margin: 4px 0 8px; }
.xp-block { margin-top: 11px; }
.xp-block h4 {
  margin: 0 0 6px; font-size: 11px; font-weight: 600; color: #5f7787; letter-spacing: 0.4px;
  display: flex; align-items: center; justify-content: space-between;
}
.xp-block h4 small { font-weight: 400; font-size: 10px; color: #93a5b1; }
.finding {
  display: flex; gap: 6px; align-items: flex-start; width: 100%; text-align: left;
  padding: 6px 7px; margin-bottom: 4px; border-radius: 8px;
  border: 1px solid #e1eaf0; background: #fbfdfe; cursor: pointer; transition: 0.14s;
}
.finding:hover { border-color: #b9d8d5; background: #f6fcfb; }
.finding.active { border-color: #0b9b93; background: #f0faf9; }
.finding span { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.finding b { font-size: 11px; color: #20394a; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 235px; }
.finding em { font-style: normal; font-size: 10px; color: #6e8493; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.fd-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; margin-top: 4px; background: #0b9b93; }
.fd-dot.direct, .fd-dot.nfz { background: #d65f5f; }
.fd-dot.clearance { background: #e0a23a; }
.fd-dot.hover { background: #c2475a; }
.fd-dot.terrain, .fd-dot.failure { background: #8a6d3b; }
.event-list { display: flex; flex-direction: column; gap: 4px; max-height: 330px; overflow-y: auto; padding-right: 2px; }
.ev-row {
  display: flex; gap: 7px; align-items: flex-start; width: 100%; text-align: left;
  padding: 6px 7px; border-radius: 7px; border: 1px solid #e5edf2; background: #fbfdfe; cursor: pointer;
}
.ev-row:hover { border-color: #b9d8d5; }
.ev-row.high { border-left: 2px solid #0b9b93; }
.ev-row.active { border-color: #0b9b93; background: #eefaf8; }
.ev-t { flex: none; font-family: ui-monospace, Consolas, monospace; font-size: 9px; color: #8396a4; margin-top: 2px; }
.ev-body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ev-body b { font-size: 11px; color: #264050; font-weight: 600; }
.ev-body em { font-style: normal; font-size: 10px; color: #748a98; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.preset-btns { display: flex; gap: 5px; margin-bottom: 6px; }
.preset-btns button {
  flex: 1; padding: 5px 6px; border-radius: 7px; border: 1px solid #d5e1e9; background: #fbfdfe;
  color: #496171; font-size: 11px; cursor: pointer; transition: 0.14s;
}
.preset-btns button:hover { border-color: #9bcfca; color: #08736d; }
.preset-btns button.active { background: #0b9b93; border-color: #0b9b93; color: #fff; font-weight: 600; }
.layers { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 8px; }
.layers label { display: flex; align-items: center; gap: 5px; font-size: 11px; color: #496171; cursor: pointer; }
.layers label.dim { color: #a5b3bd; cursor: default; }
.layers input { accent-color: #0b9b93; }
.layer-note { margin: 6px 0 0; font-size: 10px; color: #8c9da9; line-height: 1.5; }
@media (max-width: 420px) {
  .finding b { max-width: 180px; }
}
</style>