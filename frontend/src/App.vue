<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="logo">◈</span>
        <div>
          <h1>低空无人机智能避障路径规划决策系统</h1>
        </div>
      </div>
      <nav>
        <router-link to="/">首页</router-link>
        <router-link to="/console">仿真控制台</router-link>
        <router-link to="/lab">2D 实验室</router-link>
      </nav>
    </header>
    <main>
      <router-view />
    </main>
  </div>
</template>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html { background: #eef4f8; color-scheme: light; }
body {
  font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  background: linear-gradient(180deg, #f7fafc 0%, #eef4f8 55%, #e7eff6 100%);
  background-attachment: fixed;
  color: #162b39;
  -webkit-font-smoothing: antialiased;
}
::selection { background: rgba(11, 155, 147, 0.22); color: #0f2b38; }
:focus-visible { outline: 2px solid rgba(11, 155, 147, 0.6); outline-offset: 2px; }
/* light custom range control (native tracks inherit the OS dark theme) */
input[type="range"] {
  -webkit-appearance: none; appearance: none;
  height: 22px; background: transparent; cursor: pointer;
}
input[type="range"]::-webkit-slider-runnable-track {
  height: 6px; border-radius: 999px; background: #d8e4ec;
  box-shadow: inset 0 1px 2px rgba(20, 50, 70, 0.08);
}
input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none;
  width: 16px; height: 16px; margin-top: -5px; border-radius: 50%;
  background: #0b9b93; border: 2px solid #fff;
  box-shadow: 0 2px 6px rgba(10, 55, 65, 0.28);
}
input[type="range"]::-webkit-slider-thumb:hover { background: #087f78; }
input[type="range"]::-moz-range-track {
  height: 6px; border-radius: 999px; background: #d8e4ec;
}
input[type="range"]::-moz-range-progress {
  height: 6px; border-radius: 999px; background: #0b9b93;
}
input[type="range"]::-moz-range-thumb {
  width: 14px; height: 14px; border-radius: 50%;
  background: #0b9b93; border: 2px solid #fff;
  box-shadow: 0 2px 6px rgba(10, 55, 65, 0.28);
}
.app { min-height: 100vh; display: flex; flex-direction: column; }
.topbar {
  position: sticky; top: 0; z-index: 40;
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 26px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid #dbe6ee;
  box-shadow: 0 6px 22px rgba(24, 52, 73, 0.05);
}
.brand { display: flex; align-items: center; gap: 12px; }
.logo {
  font-size: 26px; color: #0b9b93; line-height: 1;
  filter: drop-shadow(0 2px 5px rgba(11, 155, 147, 0.22));
}
.brand h1 { font-size: 17px; letter-spacing: 0.3px; color: #122a39; font-weight: 700; }

nav { display: flex; gap: 4px; }
nav a {
  color: #4c6374; text-decoration: none; font-size: 13px; font-weight: 500;
  padding: 7px 13px; border-radius: 9px; transition: 0.14s;
}
nav a:hover { color: #08736d; background: #eef7f6; }
nav a.router-link-active {
  color: #08736d; background: #e4f6f4; font-weight: 600;
  box-shadow: inset 0 0 0 1px #bfe7e2;
}
main { flex: 1; padding: 20px 24px 24px; }
@media (max-width: 760px) {
  .topbar { padding: 8px 10px; gap: 6px; }
  .brand { gap: 6px; min-width: 0; flex: 1; }
  .logo { font-size: 18px; flex: none; }
  .brand h1 { font-size: 12px; letter-spacing: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  nav { gap: 1px; flex: none; }
  nav a { font-size: 11px; padding: 5px 7px; border-radius: 7px; }
  main { padding: 10px 10px 14px; }
}
@media (max-width: 420px) {
  .topbar { padding: 7px 8px; }
  .logo { font-size: 16px; }
  .brand h1 { font-size: 11px; }
  nav a { font-size: 10px; padding: 4px 5px; }
}
</style>