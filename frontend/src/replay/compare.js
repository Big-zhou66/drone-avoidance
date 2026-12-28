// Comparison-mode helpers: build the request matrix (3D A* vs 2.5D+APF vs
// pure APF, plus optional "remove factor" ablations) and normalise the
// responses into table rows.

export const COMPARE_PLANNERS = [
  { key: '3d', label: '3D A*', color: 0x0b9b93, short: '3D', dashed: false },
  { key: '2.5d', label: '2.5D+APF', color: 0xe0a23a, short: '2.5D', dashed: true },
  { key: 'apf', label: '纯 APF', color: 0xd95f6b, short: 'APF', dashed: true },
]

export const COMPARE_FACTORS = [
  { key: 'noBirds', label: '去飞鸟', patch: { birds: 0 } },
  { key: 'noNfz', label: '去禁飞区', patch: { use_nfz: false, nfz: [] } },
  { key: 'noWind', label: '去风场', patch: { use_wind: false, wind_speed: 0 } },
  { key: 'noTakeoff', label: '无起降段', patch: { use_takeoff: false } },
]

/**
 * @param {object} base  request body for the baseline scene (already includes
 *                       scenario id, or the free-scene seed/trees/start/goal...)
 * @param {string[]} activeFactors  factor keys from COMPARE_FACTORS
 */
export function buildCompareTasks(base, activeFactors = []) {
  const tasks = []
  for (const p of COMPARE_PLANNERS) {
    tasks.push({
      key: p.key,
      label: p.label,
      planner: p.key,
      color: p.color,
      dashed: p.dashed,
      kind: 'planner',
      payload: { ...base, planner: p.key },
    })
  }
  for (const key of activeFactors) {
    const f = COMPARE_FACTORS.find((x) => x.key === key)
    if (!f) continue
    tasks.push({
      key: `3d+${f.key}`,
      label: `3D A* · ${f.label}`,
      planner: '3d',
      color: 0x6b7f8f,
      dashed: true,
      kind: 'ablation',
      factor: f.key,
      payload: { ...base, planner: '3d', ...f.patch },
    })
  }
  return tasks
}

export function rowFromResult(task, result) {
  const m = result?.metrics || {}
  const p = result?.plan || {}
  const search = result?.search || {}
  const local = result?.local || {}
  const arrived = local.arrived !== undefined
    ? !!local.arrived
    : result?.outcome === 'COMPLETE' && !!(p.success ?? true)
  return {
    key: task.key,
    label: task.label,
    planner: task.planner,
    kind: task.kind,
    factor: task.factor || null,
    color: task.color,
    dashed: task.dashed,
    result,
    outcome: result?.outcome || '',
    outcomeLabel: result?.outcome_label || result?.outcome || '—',
    failureCode: result?.failure_code || '',
    failureReason: result?.failure_reason || result?.outcome_reason || '',
    success: !!m.success,
    feasible: m.feasible !== undefined ? !!m.feasible : true,
    arrived,
    localStatus: local.status || '',
    guide: p.guide || '',
    minClearance: Number.isFinite(Number(m.min_clearance)) ? Number(m.min_clearance) : null,
    pathLength: Number.isFinite(Number(m.path_length)) ? Number(m.path_length) : null,
    flightTime: Number.isFinite(Number(m.flight_time)) ? Number(m.flight_time) : null,
    energy: Number.isFinite(Number(m.energy)) ? Number(m.energy) : null,
    batteryPct: Number.isFinite(Number(m.battery_pct)) ? Number(m.battery_pct) : null,
    expanded: Number.isFinite(Number(search.expanded ?? p.expanded)) ? Number(search.expanded ?? p.expanded) : null,
    elapsedMs: Number.isFinite(Number(p.elapsed_ms)) ? Number(p.elapsed_ms) : null,
    hoverCount: (result?.dynamic?.hover_log || []).length,
  }
}

/** Extract a 3D polyline from a plan response (handles 2D + 3D paths). */
export function pathPoints(result) {
  const raw = result?.path || result?.plan_path || result?.trajectory || []
  const out = []
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue
    if (p.length >= 3) out.push([Number(p[0]), Number(p[1]), Number(p[2])])
    else out.push([Number(p[0]), null, Number(p[1])])
  }
  return out
}

export function summarizeCompare(rows) {
  if (!rows.length) return { best: null, note: '尚未运行对比' }
  const ok = rows.filter((r) => r.success)
  const best = ok.sort((a, b) => (a.pathLength ?? 1e9) - (b.pathLength ?? 1e9))[0] || null
  const baseline = rows.find((r) => r.key === '3d') || null
  const notes = []
  for (const r of rows) {
    if (r.key === '3d') continue
    if (r.error) continue
    if (r.planner === 'apf' && r.arrived === false) {
      notes.push(`纯 APF：未到达终点（局部极小/超时，${r.localStatus || 'timeout'}）；${r.guide === 'straight' ? '直飞引导' : '势场'}下仅得到约 ${r.pathLength != null ? r.pathLength.toFixed(0) + ' m 的部分回环轨迹' : '部分轨迹'}，不计入可行对比`)
      continue
    }
    if (!r.arrived) {
      notes.push(`${r.label}：未到达终点（${r.failureReason || r.outcomeLabel}）`)
      continue
    }
    if (r.success && baseline?.pathLength != null && r.pathLength != null) {
      const d = r.pathLength - baseline.pathLength
      notes.push(`${r.label}：${d >= 0 ? '+' : ''}${d.toFixed(1)} m，净空 ${(r.minClearance ?? 0).toFixed(2)} m，悬停 ${r.hoverCount} 次`)
    } else if (!r.success) {
      notes.push(`${r.label}：到达但未满足严格成功（净空 ${r.minClearance != null ? r.minClearance.toFixed(2) + ' m' : '—'}）`)
    }
  }
  // dedupe ablation notes against the planner row they mirror (e.g. 3D A* · 去飞鸟)
  const dedup = []
  for (const n of notes) {
    if (!dedup.includes(n)) dedup.push(n)
  }
  return { best, notes: dedup }
}