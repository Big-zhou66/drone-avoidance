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
        <span>30 种子 · 260 树 · 8 建筑 · 2 禁飞区</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>方法</th>
            <th>净空成功率</th>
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
            <td>纯 APF</td><td class="bad">0%</td><td class="bad">0%</td><td>7.12 m</td><td>6263.8 m</td><td>1044.0 s</td><td>1211.9 Wh</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'

const modules = ['3D A*', '2.5D + APF', '动力学', '电池', '风场', '禁飞区', '感知受限', '失效保护']
const backendOk = ref(false)
const backendDetail = ref('检测中…')

onMounted(async () => {
  try {
    const res = await fetch('/api/health')
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    backendOk.value = data.status === 'ok'
    backendDetail.value = `${data.service} · ${data.env} · v${data.version}`
  } catch (e) {
    backendOk.value = false
    backendDetail.value = '8000 端口未启动'
  }
})
</script>

<style scoped>
.home { max-width: 1180px; padding-bottom: 40px; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 22px; }
.actions a {
  display: inline-block; padding: 9px 16px; border-radius: 8px; font-size: 13px;
  text-decoration: none; border: 1px solid #22323f; color: #a9bfcd;
}
.actions a.primary {
  background: linear-gradient(90deg, #16a89b, #38e2d0); color: #04131a; border: none; font-weight: 700;
}
.actions a:hover { border-color: #38e2d0; color: #38e2d0; }
.actions a.primary:hover { color: #04131a; }

.status-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-bottom: 26px; }
.card {
  background: #101a24; border: 1px solid #24384a; border-radius: 10px;
  padding: 18px;
}
.card h3 { font-size: 14px; color: #9fb6c3; font-weight: 500; margin-bottom: 12px; }
.state { font-size: 15px; font-weight: 700; color: #9fb6c3; }
.state.ok { color: #38e2d0; }
.state.err { color: #ffb048; }
.kv { font-size: 12px; color: #6f8797; margin-top: 9px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips span {
  font-size: 11px; color: #9fb6c3; border: 1px solid #24384a;
  border-radius: 12px; padding: 3px 8px;
}

.bench { background: #101a24; border: 1px solid #24384a; border-radius: 10px; padding: 18px; }
.bench-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 12px; }
.bench-head h2 { font-size: 14px; color: #9fb6c3; font-weight: 600; }
.bench-head span { font-size: 11px; color: #6f8797; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 8px 6px; text-align: right; border-bottom: 1px solid #1b2c3b; }
th:first-child, td:first-child { text-align: left; }
th { color: #6f8797; font-weight: 500; }
td { color: #b9cad6; }
td b { color: #e6f1f6; }
td.good { color: #38e2d0; }
td.mid { color: #ffd166; }
td.bad { color: #ff8a7a; }

@media (max-width: 900px) {
  .status-grid { grid-template-columns: 1fr; }
  table { font-size: 11px; }
}
</style>