<template>
  <div class="home">
    <section class="hero">
      <h2>山区低空无人机智能避障路径规划决策系统</h2>
      <p class="sub">
        v4 · 3D A* + 现实约束（机体动力学 / 电池返航余量 / 地形风场 / 起降 / 禁飞区 / 感知受限 / 失效保护）
      </p>
      <div class="hero-actions">
        <router-link class="primary" to="/console">进入仿真控制台 →</router-link>
        <router-link class="ghost" to="/lab">算法实验室（2D A* 演示）</router-link>
      </div>
    </section>

    <section class="status-grid">
      <div class="card">
        <h3>后端 API</h3>
        <p class="state" :class="backendOk ? 'ok' : 'err'">
          {{ backendOk ? '● 运行中' : '○ 未连接' }}
        </p>
        <p class="detail">{{ backendDetail }}</p>
      </div>
      <div class="card">
        <h3>算法模块</h3>
        <p class="state ok">● 已就绪</p>
        <p class="detail">3D A* · 2.5D A*+APF · 行为决策 · 动力学速度剖面 · 电池 · 风场 · 禁飞区 · 感知受限的滚动重规划 · 失效保护</p>
      </div>
      <div class="card">
        <h3>前端界面</h3>
        <p class="state ok">● 已启动</p>
        <p class="detail">Vue3 + Vite · 仿真控制台（3D / 俯视 / 剖面）· 算法实验室（/lab）</p>
      </div>
    </section>

    <section class="bench">
      <h2>基准结果（30 种子 · 260 树 · 8 建筑 · 2 禁飞区 · 无鸟）</h2>
      <table>
        <thead>
          <tr>
            <th>方法</th><th>严格成功率</th><th>可行率</th><th>平均间距</th><th>平均路径</th><th>平均时间</th><th>平均能耗</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><b>3D A*</b>（密林推荐）</td><td class="good">100%</td><td class="good">100%</td><td>8.48 m</td><td>512.6 m</td><td>95.6 s</td><td>10.5 Wh</td>
          </tr>
          <tr>
            <td>2.5D A* + APF</td><td class="mid">73.3%</td><td class="bad">30.0%</td><td>8.17 m</td><td>3141.8 m</td><td>534.2 s</td><td>78.2 Wh</td>
          </tr>
          <tr>
            <td>纯 APF</td><td class="bad">0%</td><td class="bad">0%</td><td>7.12 m</td><td>6263.8 m</td><td>1044.0 s</td><td>1211.9 Wh</td>
          </tr>
        </tbody>
      </table>
      <p class="note">
        “严格成功” = 到达且全程中心净空 ≥ 安全阈值（5.5 m，含机体半径 0.5 m）；
        “可行” 再加动力学、电量返航余量、风场约束。2.5D 能到达但多数任务因绕圈/电量/风场不可行。
      </p>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'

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
    backendDetail.value = '无法连接后端（请确认 8000 端口已启动）'
  }
})
</script>

<style scoped>
.home { max-width: 1180px; padding-bottom: 40px; }
.hero { margin-bottom: 26px; }
.hero h2 { font-size: 24px; margin-bottom: 8px; color: #e6f1f6; }
.hero .sub { color: #8fa9b8; font-size: 13px; line-height: 1.7; }
.hero-actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.hero-actions a {
  display: inline-block; padding: 9px 16px; border-radius: 8px; font-size: 13px;
  text-decoration: none; border: 1px solid #22323f; color: #a9bfcd;
}
.hero-actions a.primary {
  background: linear-gradient(90deg, #16a89b, #38e2d0); color: #04131a; border: none; font-weight: 700;
}
.hero-actions a:hover { border-color: #38e2d0; color: #38e2d0; }
.hero-actions a.primary:hover { color: #04131a; }

.status-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-bottom: 26px; }
.card {
  background: #101a24; border: 1px solid #24384a; border-radius: 10px;
  padding: 18px;
}
.card h3 { font-size: 14px; color: #9fb6c3; font-weight: 500; margin-bottom: 12px; }
.state { font-size: 15px; font-weight: 700; color: #9fb6c3; }
.state.ok { color: #38e2d0; }
.state.err { color: #ffb048; }
.detail { font-size: 12px; line-height: 1.6; color: #6f8797; margin-top: 9px; }

.bench { background: #101a24; border: 1px solid #24384a; border-radius: 10px; padding: 18px; }
.bench h2 { font-size: 14px; color: #9fb6c3; font-weight: 600; margin-bottom: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th, td { padding: 8px 6px; text-align: right; border-bottom: 1px solid #1b2c3b; }
th:first-child, td:first-child { text-align: left; }
th { color: #6f8797; font-weight: 500; }
td { color: #b9cad6; }
td b { color: #e6f1f6; }
td.good { color: #38e2d0; }
td.mid { color: #ffd166; }
td.bad { color: #ff8a7a; }
.note { font-size: 11px; line-height: 1.6; color: #6f8797; margin-top: 10px; }

@media (max-width: 900px) {
  .status-grid { grid-template-columns: 1fr; }
  table { font-size: 11px; }
}
</style>