<template>
  <div class="home">
    <section class="hero">
      <h2>系统骨架已就绪</h2>
      <p>M0 阶段：服务可启动、数据库表结构已定义、前后端已连通。</p>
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
        <p class="state">○ 待开发（M1）</p>
        <p class="detail">地形 / A* / APF / 决策</p>
      </div>
      <div class="card">
        <h3>前端界面</h3>
        <p class="state ok">● 已启动</p>
        <p class="detail">Vue3 + Vite</p>
      </div>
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
.hero { margin-bottom: 28px; }
.hero h2 { font-size: 22px; margin-bottom: 8px; }
.hero p { color: #8fa9b8; font-size: 14px; }
.status-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; max-width: 1100px; }
.card {
  background: #101a24; border: 1px solid #24384a; border-radius: 10px;
  padding: 20px;
}
.card h3 { font-size: 14px; color: #9fb6c3; font-weight: 500; margin-bottom: 14px; }
.state { font-size: 15px; font-weight: 700; color: #9fb6c3; }
.state.ok { color: #38e2d0; }
.state.err { color: #ffb048; }
.detail { font-size: 12px; color: #6f8797; margin-top: 10px; }
@media (max-width: 800px) { .status-grid { grid-template-columns: 1fr; } }
</style>