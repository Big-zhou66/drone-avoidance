# 低空无人机智能避障路径规划决策系统

山区低空环境下的静态/动态障碍避障与行为决策系统（毕业设计）。

## 当前阶段

**M1 · 算法核心 + 现实约束层（v4）** — `backend/app/engine/` 已可用：地形 / 障碍 / A* / APF / 决策 / 指标 / 动力学 / 电池 / 风场 / 起降 / 禁飞区 / 感知受限 / 失效保护，单元测试通过；控制台三视图、2D A* 实验室与 v4.3 飞行回放 Demo 已上线。

## 目录结构

```
drone-avoidance/
├─ docker-compose.yml        # 五个服务：mysql / redis / api / worker / web
├─ .env.example              # 环境变量示例（复制为 .env）
├─ backend/                  # FastAPI 后端
│  ├─ app/
│  │  ├─ main.py
│  │  ├─ api/health.py
│  │  ├─ core/config.py
│  │  ├─ db/session.py
│  │  ├─ engine/              # 算法核心（纯函数，不依赖 DB / 网络）
│  │  │  ├─ terrain.py        # 2.5D 高程栅格
│  │  │  ├─ obstacles.py      # 树 + 距离场
│  │  │  ├─ global_plan.py    # A*（2.5D）
│  │  │  ├─ plan3d.py         # 3D A*（26 邻域，AGL 8–60 m）
│  │  │  ├─ local_plan.py     # APF 局部避障
│  │  │  ├─ trajectory.py     # 平滑 + 动力学限速 + 风/能耗计时
│  │  │  ├─ vehicle.py        # 机体参数与电池功耗模型
│  │  │  ├─ wind.py           # 地形修正山地风场
│  │  │  ├─ dynamic.py        # 动态飞鸟与悬停消解
│  │  │  ├─ decision.py       # 行为决策
│  │  │  ├─ metrics.py        # 指标（严格成功率 / 可行性）
│  │  │  ├─ simulator.py      # 主循环（起降、风、电池、失效保护）
│  │  │  ├─ benchmark.py      # 对比实验
│  │  │  └─ cli.py
│  │  └─ tasks/celery_app.py
│  ├─ requirements.txt
│  └─ Dockerfile
├─ frontend/                 # Vue3 + Vite 前端
│  ├─ src/{main.js,App.vue,router,views}
│  ├─ package.json
│  └─ Dockerfile
├─ docker/mysql/init.sql     # 9 张表的建表语句
├─ docs/
└─ scripts/
```

## 算法引擎（M1）

引擎是**纯 Python 包**，不连数据库、不联网，可单独测试：

```bash
cd backend
.venv\Scripts\python.exe -m app.engine.cli run --seed 20261210 --trees 260
```

输出包含：地形摘要、A\* 统计（扩展节点数、耗时）、APF 结果（到达/卡死、最小间距）、
决策分段、指标（净空、路径、时间、能耗、电量、最大空速、风场、可行性）与失效保护结果。

**严格成功率定义**：`success = 到达 AND 全程最小间距（中心→障碍表面） ≥ 安全距离 + 机体半径`（默认 5.5 m）。
"到达但擦到障碍"不算成功。

单元测试：

```bash
cd backend
.venv\Scripts\python.exe -m unittest discover -s tests

cd ..\frontend
npm run test:playback
```

对比实验（30 次，严格成功率口径）：

```bash
.venv\Scripts\python.exe -m app.engine.benchmark --trials 30 --out benchmark.json
```

| 方法 | 严格成功率 | 可行率（含现实约束） | 平均间距 | 平均路径 | 平均时间 | 平均能耗 |
|---|---|---|---|---|---|---|
| 3D A\*（密林推荐） | 100% | 100% | 8.48 m | 512.6 m | 95.6 s | 10.5 Wh |
| 2.5D A\* + APF | 73.3% | 30.0% | 8.17 m | 3141.8 m | 534.2 s | 78.2 Wh |
| 纯 APF（无全局引导） | 0% | 0% | 7.12 m | 6263.8 m | 1044.0 s | 1211.9 Wh |

（参数：260 树 / 8 建筑 / 2 禁飞区 / 30 种子 / 无鸟）

## 现实约束层（v4）

- **场景**：400 m × 400 m、5 峰、山脊墙 + 2 垭口、260 树、8 建筑、4 鸟、2 禁飞区
- **动力学**：巡航 8 m/s、最大 15、加速度 2.5、侧向 2.5、爬升 4、下降 5；速度剖面按曲率/爬升/加减速约束
- **电池**：111 Wh、可用 80%（88.8 Wh）、返航余量 25%（22.2 Wh）；能量积分（悬停 + 巡航 + 爬升）。**`battery_pct` 以可用电量为 100%**（满电 100% = 88.8 Wh）
- **风场**：默认 3 m/s @315°；地形修正、坡度增速、上升/下沉气流、剪切；逆风空速补偿
- **起降**：垂直起飞/降落段
- **安全**：阈值 = safety + 机体半径 0.5 m；另报机体净空
- **禁飞区**：2 个（(0,40) r=30、(60,-70) r=26）高 1000 m，规划与指标均避让
- **感知受限**：`perception_range` > 0 时启动滚动重规划；0 = 全知地图
- **失效保护**：低电量/风不可行/无解 → `RETURN / RTH`；动态冲突未解 → `HOVER`
- **失败原因**：API 返回 `failure_code`（BATTERY / WIND / DYNAMIC / CLEARANCE / DYNAMICS / NO_SOLUTION / PERCEPTION）与带具体数值的中文 `failure_reason`；控制台指标区顶部以红色横幅显示
- **指标**：`feasible = success ∧ dynamic_ok ∧ battery_ok ∧ ¬wind_infeasible`；另报能耗、电量、最大空速、最大侧向加速度、风场、机体净空

## 界面结构（v4.2）

- **左侧控制**：场景预设、随机种子、规划器、树木数、安全距离、基准风速、风向、初始可用电量、感知半径、巡航高度；「运行规划 / 恢复默认」固定在底部。
- **数值口径内嵌**：阈值（如“安全距离（判定 5.5 m）”）、能力下限（“感知半径（≥22 m）”）和电量含义（“初始可用电量”）写在控件标签里，不依赖说明段落。
- **高级场景**：建筑数、飞鸟数、禁飞区开关与 x/z/r 编辑（带列标题与 ARIA 名称）。
- **右侧首屏**：任务结论 → 失败原因红框 → 8 项指标（避障、任务可行、最小间距、机体净空、路径、飞行时间、能耗、剩余可用电量）→ 相对上一轮差值。
- **右侧分区**：决策分段（中文行为 + 触发原因）、动态障碍（逐鸟最近距离/时刻、悬停起止）、运行约束（机体/碰撞/动力学/风场/平滑度/返航航迹）。无数据的区段不渲染，不留空标题。
- **失败态**：未评估指标显示 `—`；无解时段为 RETURN「未执行」；失败指标 `null`，API 返回 `failure_code / failure_reason`。
- **3D 显示**：3D A* 搜索采样动画；航迹按行为着色；直飞参考线检测地形/树/建筑/禁飞区；Home 标记、飞鸟编号、NFZ 标签；回放时叠加程序化四旋翼、近 3 秒尾迹与按 `spawn_t` 运动的飞鸟。
- **俯视**：显示后端三维最小间距；回放中标记当前无人机位置/朝向与已生成的飞鸟。**剖面**：显示离地高度（AGL），不与三维净空混用；回放中标记当前时间与高度。
- **历史/导出**：最近 8 次摘要存本地，可重跑；刷新后自动恢复上次结果与表单；支持导出 JSON / CSV；恢复历史结果不自动回放。
- **场景链接**：URL 参数覆盖表单并运行，如 `?preset=perception&battery=20&wind=8&view=top`；回放参数见下节，`?view=top` 单独使用时仍保持旧的静态俯视。
- **2D A* 实验室**：标题/导航标明 2D，并提供返回控制台链接。

## 飞行回放 Demo（v4.3）

- **流程**：规划成功（`outcome=COMPLETE`）后自动进入专注回放；失败、返航保护、刷新恢复历史结果都不自动播放；右侧“回放”按钮可手动重放。
- **单时间轴**：`src/replay/playback.js` 由 `timeline`、`decision.segments`、`dynamic.hover_log`、`birds` 推导位置/朝向/阶段/行为/镜头 cue；无额外后端接口。
- **镜头**：`top` 起飞全景 → `chase` 后上方跟随 → 悬停避让期间自动切 `top`（看无人机与鸟的相对位置）→ 中段 `profile` → 降落 `chase`；相邻镜头合并，中间段不短于 2 s，悬停段优先于剖面。
- **飞行表现**：无人机从地面起飞、沿真实时间轴飞行、悬停等待、垂直降落；飞鸟按 `spawn_t + v·t` 移动；近景只画最近 3 s 尾迹，完整航线由迷你俯视地图承担；悬停/附近山体时相机自动抬高。
- **控制条**：播放/暂停、进度拖动、`0.5× / 1× / 2×`（默认 1× 真实时间）、自动导播/手动 3D·俯视·剖面、退出回放；回放中 `data-replay-state / view / auto` 可机读。
- **确定性参数**：`?replay=0` 静态控制台；`?t=22&play=0` 冻结到 22 s；`?rview=chase|top|profile` 固定手动视角；`?view=top` 保持静态俯视。
- **口径修正**：`decision.segments` 现在使用真实飞行时间（不再按 0.8 s/点估算），因此分段终点与 `flight_time` 一致；回放 HUD 的“悬停”只来自真实 `hover_log`，低净空决策 HOVER 但实际仍在飞的段显示为“绕行”。
- **Demo 限制**：四旋翼为程序化示意模型（并非真实机型）；树仍为低面数卡片、地形为 2 m 网格，近景会暴露建模细节；`RETURN` 仍不模拟返航航迹；不做视频导出。
- **测试**：`frontend/src/replay/playback.test.js` 覆盖插值、悬停保持、阶段、cue 覆盖/避让、短任务、飞鸟出生、HUD 悬停/绕行口径；`npm run test:playback` 7 项通过。

## 启动方式

### 方式一：Docker（推荐，需本机安装 Docker Desktop）

```bash
cp .env.example .env
docker compose up -d
```

- 后端文档：http://localhost:8000/docs
- 前端页面：http://localhost:5173
- 健康检查：http://localhost:8000/api/health

### 方式二：本地开发（本机没有 Docker 时）

**后端**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**前端**

```bash
cd frontend
npm install
npm run dev
```

前端 Vite 已配置 `/api` 代理到 `http://localhost:8000`。

## 数据库

`docker/mysql/init.sql` 定义的 9 张表：

| 表 | 说明 |
|---|---|
| `sys_user` | 用户 |
| `scenario` | 场景（地形参数、种子） |
| `obstacle` | 静态障碍（山峰/树/建筑/塔） |
| `algo_config` | 算法参数 |
| `mission` | 仿真任务 |
| `trajectory` | 轨迹点（主键 mission_id + seq） |
| `mission_metric` | 指标（路径长度/净空/耗时等） |
| `behavior_log` | 行为决策日志 |
| `dynamic_obstacle` | 动态障碍（鸟） |

## 里程碑

| 阶段 | 内容 |
|---|---|
| **M0** | 项目骨架 |
| M1 | 算法核心（地形 / A* / APF / 决策，纯 Python 包） |
| M2 | 建模与平台（数据库 / 接口 / Celery / Redis） |
| M3 | 前端界面（场景页 / 仿真控制台 / 结果页） |
| M4 | 动态障碍与决策闭环 + 算法可视化 |
| M5 | 实验与论文 |

## 说明

- 算法引擎（后续 `backend/app/engine/`）必须保持**纯函数、不依赖数据库与网络**，便于单元测试与独立运行。
- 本项目的算法可行性已经验证：260 树场景下 3D A\* 严格成功率 100%、2.5D+APF 73.3%、纯 APF 0%；加入现实约束后可行率分别为 100% / 30% / 0%。