<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="logo">◈</span>
        <div>
          <h1>低空无人机智能避障路径规划决策系统</h1>
          <p>MOUNTAIN TERRAIN OBSTACLE AVOIDANCE · M1</p>
        </div>
      </div>
      <nav>
        <router-link to="/">首页</router-link>
        <router-link to="/console">仿真控制台</router-link>
        <router-link to="/lab">算法实验室</router-link>
      </nav>
    </header>
    <main>
      <router-view />
    </main>
  </div>
</template>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  background: #0b1118;
  color: #dbe7ee;
}
.app { min-height: 100vh; display: flex; flex-direction: column; }
.topbar {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 28px;
  background: #0f1720;
  border-bottom: 1px solid #24384a;
}
.brand { display: flex; align-items: center; gap: 12px; }
.logo { font-size: 28px; color: #38e2d0; }
.brand h1 { font-size: 18px; letter-spacing: 0.5px; }
.brand p { font-size: 11px; color: #7f9dac; letter-spacing: 1.5px; margin-top: 2px; }
nav a {
  color: #9fb6c3; text-decoration: none; font-size: 14px;
  padding: 6px 12px; border-radius: 6px;
}
nav a:hover, nav a.router-link-active { color: #38e2d0; background: #13212c; }
main { flex: 1; padding: 28px; }
</style>