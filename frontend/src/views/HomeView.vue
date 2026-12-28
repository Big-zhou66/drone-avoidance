<template>
  <div class="home">
    <section class="actions">
      <router-link class="primary" to="/console">仿真控制台 →</router-link>
      <router-link class="ghost" to="/lab">2D A* 实验室</router-link>
    </section>

    <section class="status-grid">
      <div class="card">
        <h3>后端 API</h3>
        <p class="state" :class="backendOk ? 'ok' : 'err'">
          {{ backendOk ? '运行中' : '未连接' }}
        </p>
        <p class="kv">{{ backendDetail }}</p>
      </div>
      <div class="card">
        <h3>算法模块</h3>
        <p class="state ok">就绪</p>
        <div class="chips">
          <span v-for="m in modules" :key="m">{{ m }}</span>
        </div>
      </div>
      <div class="card">
        <h3>前端</h3>
        <p class="state ok">就绪</p>
      </div>
    </section>

    <section class="bench">
      <div class="bench-head">
        <h2>基准结果</h2>
        <span>30 种子 · 260 树 · 8 建筑 · 2 禁飞区 · 无飞鸟（预实验）</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>方法</th>
            <th>严格成功率</th>
            <th>任务可行率</th>
            <th>平均间距</th>
            <th>平均路径</th>
            <th>平均时间</th>
            <th>平均能耗</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><b>3D A*</b></td><td class="good">100%</td><td class="good">100%</td><td>8.48 m</td><td>512.6 m</td><td>95.6 s</td><td>10.5 Wh</td>
          </tr>
          <tr>
            <td>2.5D A* + APF</td><td class="mid">73.3%</td><td class="bad">30.0%</td><td>8.17 m</td><td>3141.8 m</td><td>534.2 s</td><td>78.2 Wh</td>
          </tr>
          <tr>
            <td>纯 APF</td><td class="bad">0%</td><td class="bad">0%</td><td>7.12 m</td><td>6263.8 m</td><td>1044.0 s</td><td>12111.9 Wh</td>
          </tr>
        </tbody>
      </table>
      <p class="bench-note">严格成功率 = 到达且最小净空达标；纯 APF 多数任务超时，能耗为含超时任务的累计均值；正式实验将按任务书扩至 ≥50 次/场景。</p>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'

const modules = ['3D A*', '2.5D + APF', '动力学', '电池', '风场', '禁飞区', '感知受限', '失效保护']
const backendOk = ref(false)
const backendDetail = ref('检测中…')
let checking = false

async function checkHealth() {
  if (checking) return
  checking = true
  try {
    // no-store: never show a browser-cached "running" state after the API stops/restarts.
    const res = await fetch('/api/health', { cache: 'no-store' })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    backendOk.value = data.status === 'ok'
    backendDetail.value = `${data.service} · ${data.env} · v${data.version}`
  } catch (e) {
    backendOk.value = false
    backendDetail.value = '8000 端口未启动'
  } finally {
    checking = false
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') checkHealth()
}

onMounted(() => {
  checkHealth()
  window.addEventListener('focus', checkHealth)
  document.addEventListener('visibilitychange', onVisible)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', checkHealth)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<style scoped>
.home { max-width: 1180px; padding-bottom: 40px; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 22px; }
.actions a {
  display: inline-block; padding: 10px 18px; border-radius: 10px; font-size: 13px;
  text-decoration: none; border: 1px solid #d5e1e9; color: #3a5262;
  background: rgba(255, 255, 255, 0.8); transition: 0.14s;
}
.actions a.primary {
  background: linear-gradient(90deg, #0b9b93, #25b6aa); color: #fff; border: none;
  font-weight: 700; box-shadow: 0 8px 18px rgba(11, 155, 147, 0.24);
}
.actions a:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.actions a.primary:hover { color: #fff; filter: brightness(1.04); background: linear-gradient(90deg, #0b9b93, #25b6aa); }

.status-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-bottom: 22px; }
.card {
  background: #fff; border: 1px solid #dfe8ef; border-radius: 14px;
  padding: 18px; box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
}
.card h3 { font-size: 13px; color: #5c7384; font-weight: 600; margin-bottom: 12px; }
.state { font-size: 16px; font-weight: 700; color: #31495a; }
.state.ok { color: #0c8a60; }
.state.err { color: #b6740e; }
.kv { font-size: 12px; color: #7d909d; margin-top: 9px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips span {
  font-size: 11px; color: #3b5668; border: 1px solid #d8e4eb;
  border-radius: 12px; padding: 3px 9px; background: #f7fafc;
}

.bench {
  background: #fff; border: 1px solid #dfe8ef; border-radius: 14px; padding: 18px;
  box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
}
.bench-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 12px; }
.bench-head h2 { font-size: 15px; color: #31495a; font-weight: 700; }
.bench-head span { font-size: 11px; color: #7d909d; }
.bench-note { margin: 10px 0 0; padding-top: 9px; border-top: 1px solid #e7eef3; font-size: 11px; line-height: 1.6; color: #7d909d; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 9px 6px; text-align: right; border-bottom: 1px solid #e7eef3; }
th:first-child, td:first-child { text-align: left; }
th { color: #7b8f9d; font-weight: 600; }
td { color: #2e4657; }
td b { color: #122a39; }
td.good { color: #0b8a60; font-weight: 600; }
td.mid { color: #a56808; font-weight: 600; }
td.bad { color: #c04444; font-weight: 600; }
tbody tr:last-child td { border-bottom: none; }

@media (max-width: 900px) {
  .status-grid { grid-template-columns: 1fr; }
  table { font-size: 11px; }
}
</style>