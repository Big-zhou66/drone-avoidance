<template>
  <div class="compare-panel">
    <div class="cp-head">
      <div>
        <b>对比实验</b>
        <span class="cp-sub">同一场景 · 多方案叠加</span>
      </div>
      <div class="cp-actions">
        <button class="mini" type="button" :disabled="loading" @click="$emit('run')">
          {{ loading ? '对比中…' : '重新对比' }}
        </button>
        <button class="mini" type="button" @click="collapsed = !collapsed">{{ collapsed ? '展开' : '收起' }}</button>
      </div>
    </div>
    <p class="cp-err" v-if="error">{{ error }}</p>
    <div v-show="!collapsed">
    <div class="cp-factors">
      <span class="cp-fl">消融对照</span>
      <label v-for="f in factors" :key="f.key">
        <input type="checkbox" :checked="activeFactors.includes(f.key)" @change="$emit('toggle-factor', f.key)" />
        {{ f.label }}
      </label>
    </div>
    <div class="cp-legend">
      <span v-for="r in plannerRows" :key="r.key">
        <i :style="{ background: hex(r.color) }"></i>{{ r.label }}
      </span>
      <span class="cp-tip" v-if="ablationRows.length">灰色虚线 = 3D A* 对照</span>
    </div>

    <div class="cp-table-wrap" v-if="rows.length">
      <table>
        <thead>
          <tr>
            <th>方案</th><th>结果</th><th>净空</th><th>路径</th><th>时间</th><th>能耗</th><th>扩展/规划</th><th>悬停</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.key" :class="{ base: r.key === '3d', fail: r.error }">
            <td class="cp-name">
              <i class="lg" :style="{ background: hex(r.color) }"></i>
              <span>{{ r.label }}</span>
            </td>
            <td class="cp-out">
              <span class="badge" :class="badgeClass(r)">{{ badgeText(r) }}</span>
              <em v-if="r.failureReason && !r.success" class="reason" :title="r.failureReason">{{ r.failureReason }}</em>
            </td>
            <td>{{ r.minClearance != null ? r.minClearance.toFixed(2) + ' m' : '—' }}</td>
            <td>
              {{ r.pathLength != null ? r.pathLength.toFixed(1) + ' m' : '—' }}
              <small v-if="r.arrived === false && r.pathLength != null" class="partial">部分</small>
            </td>
            <td>{{ r.flightTime != null ? r.flightTime.toFixed(1) + ' s' : '—' }}</td>
            <td>{{ r.energy != null ? r.energy.toFixed(1) + ' Wh' : '—' }}</td>
            <td>{{ r.expanded != null ? r.expanded : '—' }}<small v-if="r.elapsedMs != null"> / {{ r.elapsedMs.toFixed(0) }} ms</small></td>
            <td>{{ r.hoverCount || 0 }}</td>
          </tr>
        </tbody>
      </table>
      <p class="cp-note" v-for="(n, i) in summary?.notes || []" :key="i">{{ n }}</p>
      <p class="cp-note cp-note-dim" v-if="loading">正在同一场景上运行 3D A* / 2.5D+APF / 纯 APF 与对照开关…</p>
    </div>
    <p class="cp-empty" v-else-if="!loading">选择“对比实验”后将自动在同一场景运行 3D A*、2.5D+APF、纯 APF；勾选消融项可追加对照行。</p>
    <p class="cp-note cp-note-dim">说明：纯 APF 仅给航迹/指标，不参与回放；2.5D 可能悬停/失败，这本身就是对比结论。</p>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { COMPARE_FACTORS } from '../replay/compare.js'

const collapsed = ref(false)

const props = defineProps({
  rows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  activeFactors: { type: Array, default: () => [] },
  summary: { type: Object, default: null },
})
defineEmits(['run', 'toggle-factor'])
const factors = COMPARE_FACTORS
const plannerRows = computed(() => props.rows.filter((r) => r.kind === 'planner'))
const ablationRows = computed(() => props.rows.filter((r) => r.kind === 'ablation'))

function hex(c) {
  return '#' + Number(c || 0x0b9b93).toString(16).padStart(6, '0')
}
function badgeClass(r) {
  if (r.error) return 'err'
  if (r.success) return 'ok'
  if (r.outcome === 'HOVER') return 'warn'
  if (r.arrived === false && r.pathLength != null) return 'warn'
  return 'bad'
}
function badgeText(r) {
  if (r.error) return '请求失败'
  if (r.success) return '成功'
  if (r.outcome === 'HOVER') return '悬停等待'
  if (r.arrived === false && r.pathLength != null) return '未到达'
  return r.outcomeLabel || r.outcome || '—'
}
</script>

<style scoped>
.compare-panel {
  position: absolute; top: 52px; left: 14px; z-index: 14;
  width: min(690px, calc(100% - 28px)); max-height: calc(100% - 66px); overflow: auto;
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(20, 50, 70, 0.12);
  border-radius: 12px; padding: 11px 12px 9px;
  box-shadow: 0 10px 28px rgba(20, 50, 70, 0.16); backdrop-filter: blur(10px);
}
.cp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; gap: 6px; }
.cp-actions { display: flex; gap: 4px; flex: none; }
.cp-head b { font-size: 13px; color: #162b39; }
.cp-sub { margin-left: 7px; font-size: 10px; color: #7d92a1; }
.cp-err { margin: 4px 0; font-size: 11px; color: #b23c3c; }
.cp-factors { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 10px; margin: 5px 0 6px; font-size: 11px; color: #496171; }
.cp-fl { color: #7d92a1; font-size: 10px; }
.cp-factors label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.cp-factors input { accent-color: #0b9b93; }
.cp-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 10px; color: #5d7382; margin-bottom: 6px; }
.cp-legend span { display: inline-flex; align-items: center; gap: 4px; }
.cp-legend i { width: 16px; height: 0; border-top: 3px solid #0b9b93; border-radius: 2px; display: inline-block; }
.cp-tip { color: #97a7b2; }
.cp-table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 11px; color: #263e4d; }
th { text-align: left; font-weight: 500; color: #8396a4; font-size: 10px; padding: 4px 6px; border-bottom: 1px solid #e5edf2; white-space: nowrap; }
td { padding: 5px 6px; border-bottom: 1px solid #eef3f6; white-space: nowrap; font-variant-numeric: tabular-nums; }
tr.base td { background: #f3fbfa; }
tr.fail td { color: #9b6b6b; }
.cp-name { display: flex; align-items: center; gap: 5px; font-weight: 600; }
.lg { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; }
.partial { font-size: 9px; color: #9a6a16; margin-left: 2px; }
.cp-out { max-width: 220px; white-space: normal; }
.badge { display: inline-block; padding: 0 5px; border-radius: 4px; font-size: 10px; font-weight: 600; }
.badge.ok { background: #e7f7f2; color: #087b62; }
.badge.warn { background: #fff5e2; color: #9a6a16; }
.badge.bad { background: #fdeeee; color: #b04242; }
.badge.err { background: #fdeeee; color: #b04242; }
.reason {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  font-style: normal; font-size: 9px; color: #8f9ea8; line-height: 1.35; margin-top: 2px;
  max-width: 220px; white-space: normal;
}
.cp-note { margin: 5px 0 0; font-size: 10px; color: #5d7382; line-height: 1.45; }
.cp-note-dim { color: #8c9da9; }
.cp-empty { font-size: 11px; color: #7b8f9d; line-height: 1.5; margin: 8px 0; }
@media (max-width: 1279px) {
  .compare-panel { top: 54px; left: 8px; right: 8px; width: auto; max-height: calc(100% - 64px); }
}
@media (max-width: 700px) {
  .compare-panel { top: 52px; max-height: calc(100% - 60px); padding: 9px 9px 7px; }
  th, td { padding: 4px 5px; }
  .cp-out { max-width: 150px; }
}
@media (max-width: 480px) {
  .compare-panel { top: 88px; left: 6px; right: 6px; max-height: calc(100% - 96px); }
  .cp-head b { font-size: 12px; }
  .cp-sub { display: none; }
  .cp-factors { font-size: 10px; }
}
</style>