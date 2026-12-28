# 低空无人机智能避障路径规划决策系统

山区低空环境下的静态/动态障碍避障与行为决策系统（毕业设计）。

## 当前阶段

**M1 · 算法核心 + 现实约束层（v4.8）** — `backend/app/engine/` 已可用：地形 / 障碍 / A* / APF / 决策 / 指标 / 动力学 / 电池 / 风场 / 起降 / 禁飞区 / 感知受限 / 失效保护，单元测试 19 项通过；控制台三视图、2D A* 实验室、飞行回放 Demo、v4.4 程序化 3D 针叶林、v4.5「搜索 → 回溯 → 平滑 → 回放」算法过程演示、v4.6 全站明亮主题、v4.7 本机缓存/状态恢复与 v4.8 写实飞行回放/飞鸟防穿模已上线。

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
│  ├─ src/replay/playback.js  # 回放纯函数模型（PCHIP 平滑飞行 + cue/悬停窗口；11 tests）
│  ├─ src/replay/birdMotion.js # 回放飞鸟视觉航迹（地形/树/建筑/无人机/鸟-鸟避让 + 悬停掠近；10 tests）
│  ├─ src/three/quadrotor.js  # 程序化高细节四旋翼（机身/桨/云台/起落架/LED/桨盘模糊）
│  ├─ src/three/dust.js       # 起降旋翼扬尘粒子
│  ├─ src/three/conifer.js    # 程序化 3D 针叶树（4 变体 InstancedMesh + 风摆）
│  ├─ src/three/planTrace.js  # 规划过程可视化（搜索树/扩展波/回溯线/当前节点）
│  ├─ src/three/terrainSurface.js # 高山地表纹理 + 细节 bump + 平滑网格
│  ├─ src/three/buildings.js  # 木屋 / 石塔 / 谷仓三类村落建筑
│  ├─ src/three/birds.js      # 写实飞鸟（鹰/金雕/红隼/渡鸦 4 变体，分层飞羽/自然配色）
│  ├─ src/three/sky.js        # 1024×512 全景天空（云层/太阳/地平线雾）
│  ├─ public/models/{boulder_01,tree_foliage}
│  ├─ package.json
│  └─ Dockerfile
├─ docker/mysql/init.sql     # 9 张表的建表语句
├─ docs/                     # 设计文档与开题答辩材料（docs/defense_2027/）
└─ scripts/                  # make_tree_assets.py / fetch_polyhaven.py / dev-*.ps1 / docker-up.ps1 / docker-down.ps1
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

预实验对比（30 次，严格成功率口径；正式实验按任务书扩至 ≥50 次/场景）：

```bash
.venv\Scripts\python.exe -m app.engine.benchmark --trials 30 --out benchmark.json
```

| 方法 | 严格成功率 | 可行率（含现实约束） | 平均间距 | 平均路径 | 平均时间 | 平均能耗 |
|---|---|---|---|---|---|---|
| 3D A\*（密林推荐） | 100% | 100% | 8.48 m | 512.6 m | 95.6 s | 10.5 Wh |
| 2.5D A\* + APF | 73.3% | 30.0% | 8.17 m | 3141.8 m | 534.2 s | 78.2 Wh |
| 纯 APF（无全局引导） | 0% | 0% | 7.12 m | 6263.8 m | 1044.0 s | 12111.9 Wh† |

（参数：260 树 / 8 建筑 / 2 禁飞区 / 30 种子 / 无鸟；†纯 APF 多数任务超时，能耗为含超时任务的累计均值，仅作反面参照。）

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

## 界面结构（v4.2，v4.6 明亮主题）

- **左侧控制**：场景预设、随机种子、规划器、树木数、安全距离、基准风速、风向、初始可用电量、感知半径、巡航高度；「运行规划 / 恢复默认」固定在底部。
- **数值口径内嵌**：阈值（如“安全距离（判定 5.5 m）”）、能力下限（“感知半径（≥22 m）”）和电量含义（“初始可用电量”）写在控件标签里，不依赖说明段落。
- **高级场景**：建筑数、飞鸟数、禁飞区开关与 x/z/r 编辑（带列标题与 ARIA 名称）。
- **右侧首屏**：任务结论 → 失败原因红框 → 8 项指标（避障、任务可行、最小间距、机体净空、路径、飞行时间、能耗、剩余可用电量）→ 相对上一轮差值。
- **右侧分区**：决策分段（中文行为 + 触发原因）、动态障碍（逐鸟最近距离/时刻、悬停起止）、运行约束（机体/碰撞/动力学/风场/平滑度/返航航迹）。无数据的区段不渲染，不留空标题。
- **失败态**：未评估指标显示 `—`；无解时段为 RETURN「未执行」；失败指标 `null`，API 返回 `failure_code / failure_reason`。
- **3D 显示**：默认规划成功后先播放规划过程（搜索树/扩展波/回溯/平滑），再进入飞行回放（见 v4.5 两节）；航迹按行为着色；直飞参考线检测地形/树/建筑/禁飞区；Home 标记、飞鸟编号、NFZ 标签；高山地表纹理、程序化村落建筑、可扇翼飞鸟；260 棵程序化 3D 针叶树（4 变体实例化，见下节）；回放时叠加程序化四旋翼、近 3 秒尾迹与按 `spawn_t` 运动的飞鸟。
- **俯视**：显示后端三维最小间距；回放中标记当前无人机位置/朝向与已生成的飞鸟。**剖面**：显示离地高度（AGL），不与三维净空混用；回放中标记当前时间与高度。
- **历史/导出**：最近 8 次摘要存本地，可重跑；刷新后自动恢复上次结果与表单；支持导出 JSON / CSV；恢复历史结果不自动回放。
- **场景链接**：URL 参数覆盖表单并运行，如 `?preset=perception&battery=20&wind=8&view=top`；回放参数见下节，`?view=top` 单独使用时仍保持旧的静态俯视。
- **2D A* 实验室**：标题/导航标明 2D，并提供返回控制台链接。

## 飞行回放 Demo（v4.3）

- **流程**：规划成功（`outcome=COMPLETE`）后默认先进入 v4.5 规划过程（约 7.7 s：搜索 5.2 s → 回溯 1.5 s → 平滑 1.0 s），再自动进入专注回放；规划过程中可点“跳过”立即进入回放。若规划成功但任务不可回放（`2.5D 对照` 的 HOVER/RETURN、低电量返航等），同样先播规划过程，结束后回到静态结果与失败/悬停结论；`?replay=0` 静态模式不播规划；失败、返航保护、刷新恢复历史结果都不自动播放回放；右侧“回放”按钮可手动重放。
- **单时间轴**：`src/replay/playback.js` 由 `timeline`、`decision.segments`、`dynamic.hover_log`、`birds` 推导位置/朝向/阶段/行为/镜头 cue；无额外后端接口。v4.8 起另提供 `sampleFlightAt`（PCHIP 平滑位置/速度/加速度/偏航角速度）与真实悬停窗口解析；`birdMotion.js` 在回放层生成避障飞鸟航迹。
- **镜头**：`top` 起飞全景 → `chase` 后上方跟随 → 悬停避让期间自动切 `top`（看无人机与鸟的相对位置）→ 中段 `profile` → 降落 `chase`；相邻镜头合并，中间段不短于 2 s，悬停段优先于剖面。v4.8 加入弹簧跟随、悬停慢速环绕、起降低机位、树冠/地形避让与覆盖层淡入淡出。
- **飞行表现**：无人机从地面起飞、沿真实时间轴飞行、悬停等待、垂直降落；v4.8 起姿态随前飞/转向/爬升倾斜、悬停微动、桨速收放/桨盘模糊、云台稳像、起降扬尘、树冠风摆；近景只画最近 3 s 尾迹，完整航线由迷你俯视地图承担；悬停/附近山体时相机自动抬高。
- **控制条**：播放/暂停、进度拖动、`0.5× / 1× / 2×`（默认 1× 真实时间）、自动导播/手动 3D·俯视·剖面、退出回放；回放中 `data-replay-state / view / auto` 可机读。
- **确定性参数**：`?replay=0` 静态控制台（不播规划过程）；`?planning=0` 跳过规划过程直接自动回放；`?t=22&play=0` 冻结到 22 s（跳过规划过程）；`?rview=chase|top|profile` 固定手动视角（跳过规划过程）；`?view=top` 保持静态俯视。规划过程另暴露 `data-plan-state=search|backtrace|smooth|idle`。
- **口径修正**：`decision.segments` 现在使用真实飞行时间（不再按 0.8 s/点估算），因此分段终点与 `flight_time` 一致；回放 HUD 的“悬停”只来自真实 `hover_log`，低净空决策 HOVER 但实际仍在飞的段显示为“绕行”。
- **Demo 限制**：四旋翼为程序化高细节示意模型（v4.8 升级，并非真实机型）；树为风格化 3D 针叶树（近看枝片为 alpha 卡片，非照片级）；飞鸟视觉航迹为回放表现层（后端风险仍按标称匀速轨迹）；`RETURN` 仍不模拟返航航迹；不做视频导出；规划过程为**采样回放**（3D A* 600 点搜索树、2.5D 800 点，HUD 的“扩展”按采样进度插值），不是逐步真实耗时日志。
- **测试**：`frontend/src/replay/playback.test.js` 覆盖插值、悬停保持、阶段、cue 覆盖/避让、短任务、飞鸟出生、平滑飞行采样、真实悬停窗口；`npm run test:playback` 11 项通过；`birdMotion.test.js` 10 项通过。v4.5 新增规划过程 CDP smoke（13 项：阶段顺序、HUD、自动衔接、跳过、`?planning=0`）与 2.5D/低电量规划 smoke（6 项），配合自动回放 6 项、交互 11 项（v4.8 中段 seek 改到 60 s）、结束重播 1 项全部通过。

## 树木建模（v4.4）

- **旧版问题**：树是 3 张全树贴图交叉插片；树冠窄、枝层稀疏，近景接缝明显，像放大的草。
- **新方案**（`frontend/src/three/conifer.js`）：每棵树由真实树干（锥形圆柱 + 程序化树皮纹理）、14–16 层枝盘、每枝 2–3 张 V 形针叶枝卡片和深色实体内芯组成；4 个变体（不同冠幅/锥度/层数），逐棵随机偏航、2° 微倾、宽高扰动与绿色色调。树高/冠幅严格按后端 `trees` 数据的 `height` 与 `radius` 缩放。
- **纹理**（`scripts/make_tree_assets.py` → `frontend/public/models/tree_foliage/`）：`bough_a/b/c.png`（v4.5 提升到 **1024×512**）用主枝 → 侧枝 → 细枝 → 密集针叶程序化绘制并露出枝干；`bark.png`（**512×1024**）为树皮纹理。固定 seed 可复现，换配色/密度只需改脚本重跑。
- **渲染**：260 棵树实例化为 1 个树干 + 4×2 个变体/内芯 `InstancedMesh`（9 个 draw call，阴影另计）；针叶卡片用 `alphaTest` + **alpha-to-coverage**（MSAA 下叶缘更顺滑），并配 `customDepthMaterial` 让阴影保留叶片轮廓；各向异性过滤 8×。
- **实测**：v4.5 在 1600×1000 headless GPU、1.5× 内部分辨率 + 2048 阴影（缓存）+ 299² 地形下，自动回放约 **35–40 fps**、冻结近景约 **40 fps**（多次测量在 30–60 fps 波动；未缓存阴影时提升前约 25–30 fps）；`?t=8&play=0`（起飞近景）、`?t=22&play=0`（密林跟随）、`?t=119&play=0`（降落）与 `?replay=0`（总览）均已实拍验收。v4.4 旧配置（1× 分辨率 + 2048 阴影 + 40k 地形）约 57 fps，作为性能对照。
- **已知限制**：仍是风格化针叶，不是照片级扫描树；枝片近看可见平面卡片；无风摆/粒子；地表为程序化纹理而非 DEM 正射影像。低端设备可通过减少 `SHAPES` 层数/枝宽或降 `trees` 数量降级；纹理加载失败时自动回退旧的低模锥树。

## 规划过程演示（v4.5）

- **问题**：此前规划完成后直接进入飞行回放；算法只以静态散点出现，看不到“扩展 → 找到目标 → 回溯 → 平滑”的过程。
- **后端轨迹**：`Plan3DResult.trace` 记录搜索树采样 `[x, y, z, parent_x, parent_y, parent_z]`（≤600）；`PlanResult.trace`（2.5D）记录世界 `[x, z, parent_x, parent_z]`（≤800）；`/api/plan` 的 `search` 新增 `trace / expanded / open_peak`，保留原 `order` 兼容字段；2.5D 的 trace 在 `simulator` 中按地形高度 + 巡航 AGL 转为 3D；感知滚动重规划把多次搜索的 trace 合并采样。搜索逻辑、扩展数、指标与 benchmark 口径未改动；后端共 19 项测试，覆盖 3D/2.5D trace 形状与 `open_peak`。
- **前端可视化**（`src/three/planTrace.js`）：搜索树边（青绿线）、按扩展顺序从青→绿→琥珀渐变亮起的节点、跟随最新扩展节点的光圈/光点“当前头”、从终点向起点逐段绘制的金色原始路径（回溯），以及随后揭晓的平滑航迹；节点/路径可穿透树冠显示，便于观察算法。
- **流程与 HUD**：只要规划成功且 `search` 有效（默认 3D/2.5D、感知成功、低电量等），就自动播放约 **7.7 s** 的规划阶段（搜索 5.2 s → 回溯 1.5 s → 平滑 1.0 s），顶部 HUD 显示 `3D A*`（或 `2.5D A* + APF`）、步骤 `搜索→回溯→平滑→回放`、进度条、`扩展 x / expanded`、搜索采样数、开放集峰值；右上角“跳过”直接进入回放（可回放任务）或结束规划（不可回放任务）。`COMPLETE` 任务结束后自动衔接回放并保持专注模式；HOVER/RETURN 任务结束后恢复静态结果、原视角与布局。阶段由墙钟驱动，低帧率或后台标签页不会把阶段拖慢。规划中 `data-plan-state=search|backtrace|smooth`，退出回放回到规划前的视角与布局。
- **自动化参数**：`?planning=0` 跳过规划阶段直接回放；`?t=`、`?rview=`、`?replay=0`、`prefers-reduced-motion` 均跳过规划阶段；`?planning=1` 可用于强制刷新页面后播放。`hasOverride` 已识别 `planning`。
- **验证**：新增规划阶段 CDP smoke 13 项（HUD/计数、三阶段顺序、自动衔接、跳过、`?planning=0`）与 2.5D/低电量规划 smoke 6 项（`2.5D A* + APF` HUD、平滑后恢复静态 HOVER、低电量规划后恢复失败面板）；原有自动回放 6 项、回放交互 11 项、结束重播 1 项仍全部通过。实拍：`planning_search.png`、`planning_search_25d.png`、`planning_backtrace.png`、`planning_smooth.png`。
- **限制**：为保证数据量，3D 只回放 600 个采样扩展节点（HUD 的扩展数按采样进度插值到真实 `expanded`），不是逐节点真实耗时回放；2.5D 的 APF 局部过程仍只以最终平滑航迹呈现，尚无逐帧力矢量动画。

## 场景与画质升级（v4.5）

- **地形**（`src/three/terrainSurface.js`）：渲染网格由 199² 提升到 299²（约 1.3 m 网格）以平滑山脊轮廓；1024² 程序化高山反照率纹理按高程 + 坡度 + 多尺度噪声混合草甸/裸岩/雪线/岩层条带，叠加 512² 细粒 bump（8× 平铺）表现近景粗糙度；物理地形仍是 200×200 / 2 m 栅格，指标与 A* 不变。
- **障碍与村落**：8 栋建筑由“圆柱 + 圆锥顶”换成 `src/three/buildings.js` 的三类程序化建筑——木构高山屋（石基、灰泥墙、木梁、山墙屋顶、烟囱、暖光窗）、石砌瞭望塔（锥顶、阳台环、暖光窗、信标）、谷仓（木板条、红色山墙顶、推拉门）；高海拔建筑屋顶覆雪；全部限制在原碰撞圆柱 `(radius, height)` 内。飞鸟由球体换成可扇翼剪影（身体、头/喙、尾、双翼随速度朝向并扇动）；禁飞区换成带扫描带/立柱的半透明红色全息筒 + 地面双环 + 顶环；散石增至 44 块并避开村落/禁飞区。
- **植被**：枝卡纹理提升到 1024×512、树皮 512×1024，各向异性 8×，alpha-to-coverage 叶缘；针叶林仍为 4 变体 InstancedMesh。
- **天空与光照**：`src/three/sky.js` 生成 1024×512 全景天空（天顶深蓝、地平线亮蓝、受光云层、太阳光晕），并补上地平线以下的蓝灰远景雾色（俯拍镜头看到的是这一带）；雾色与地平线协调；`ACESFilmic` 曝光 1.06；阴影改用 `PCFShadowMap` + 2048 贴图（避免 r187 已移除的 `PCFSoftShadowMap` 警告）。
- **清晰度**：渲染内部分辨率下限从 1× 提到 **1.5×**（最高 2.4×），即 1600×1000 窗口按 2400×1500 渲染再降采样，显著改善针叶、阴影和细线边缘；仍保持 WebGL MSAA；枝卡 1024×512、树皮 512×1024、各向异性 8×、alpha-to-coverage。
- **性能**：太阳与阴影相机固定，因此开启**阴影贴图缓存**（`shadowMap.autoUpdate=false`）：只在场景重建（含纹理异步加载后的树/石重建）与回放播放中约 11 Hz 刷新无人机/飞鸟动态阴影，静态/暂停帧复用缓存；这是把回放从约 25–30 fps 提到 35–45 fps 的关键。HUD/迷你地图更新降到 15 Hz，减少整页重渲染；1600×1000 headless GPU 下自动回放约 35–40 fps、冻结近景约 40 fps（多次测量在 30–60 fps 波动，随镜头林木密度与 GPU 状态变化）。若需更高帧率可降低 `renderScale`、阴影贴图或 `trees` 数量。
- **实拍**：v4.6 已按明亮主题重拍全套截图——`planning_*.png`、`home_check.png`、`lab_check.png`、`console_check.png`、`console_tall_check.png`、`console_fail_check.png`、`console_perception_ok/fail.png`、`console_top_check.png`、`replay_climb.png`、`replay_chase.png`、`replay_landing.png`、`replay_mid.png`、`replay_top.png`、`replay_hover_top.png`、`replay_profile.png`（2D 俯视/剖面与 A* 实验室画布同步改为浅色；`lab_check.png` 于 v4.7 随本机保存提示与障碍格统计重拍；v4.8 重拍 `replay_top/chase/climb/mid/landing/profile/hover_top.png` 与 `console_check.png`、`console_fail_check.png`，并新增 `replay_hover_chase.png`（悬停中鸟侧掠）与 `replay_hover_raven.png`）。
- **已知限制**：程序化纹理与建筑仍是风格化写实，不是摄影测量/DEM 正射影像；天空为背景贴图，不参与环境光照/反射；未做草地/灌木实例、体积云或后处理泛光（树冠仅轻微风摆）；建筑为贴合碰撞圆柱的视觉模型，不改变后端障碍几何。

## 明亮主题（v4.6）

- **整站配色**：从深色监控风改为明亮的高山白昼风——页面底色为浅蓝灰渐变（`#f7fafc → #eef4f8 → #e7eff6`），顶栏为半透明白色玻璃条，面板/卡片为白底 + `#dfe8ef` 细边 + 轻阴影；主色青绿 `#0b9b93`，成功 `#0c8a60`，警示琥珀 `#a56808`，错误珊瑚 `#c04444`，正文 `#162b39` / 次文 `#647b8b`。覆盖首页、仿真控制台、2D A* 实验室、2D 俯视/剖面与回放/规划叠加层。
- **专注态（规划/回放）**：面板隐藏后的 3D 舞台保留圆角、浅描边与轻阴影；规划 HUD、回放 HUD、底部控制条、跳过/退出按钮全部改成白色玻璃（`rgba(255,255,255,.92–.94)`）+ 深色文字；ACTIVE 按钮浅青绿底 + 深青字；播放键为青绿渐变；退出回放为浅珊瑚；迷你俯视地图白底浅边框。与场景的蓝天/草甸/雪山自然衔接，不再出现“深色悬浮条压在明亮场景上”。
- **2D 与图表**：`TopDownView` 改为浅底 `#f8fbfd`：树为柔和绿点、安全圈为浅珊瑚虚线、NFZ 浅红、路径青绿、起点绿/终点珊瑚、无人机箭头深青；`ProfileView` 改为浅底 + 浅绿地形填充 + 青绿飞行线与净空区；`LabView` 画布改为白底、开放/已扩展浅青、障碍灰蓝、路径琥珀、f 值深青；图例色块同步。A* 实验室内嵌的 `f = g + h` 说明保留。
- **控件细节**：范围滑块改为自定义浅色轨道 + 白边青绿圆点拇指（原生 range 在深色系统主题下会渲染成黑色轨道）；输入框/下拉改浅底 + 青绿聚焦环；`color-scheme: light` + `:focus-visible` 键盘焦点环；首页/实验室主按钮为青绿渐变，次按钮白底细边。
- **3D 地图标签**：起点/终点/最高点/飞鸟/禁飞区/“直飞会撞”/20 m 标尺由深色卡片换成白色胶囊 + 深色文字（`CanvasTexture` 指定 sRGB，并加同色描边保证缩小后仍可读）；鸟/禁飞区等关键标签文字改用深珊瑚/深绿。
- **验证**：构建、后端 19 tests、回放 7 tests 与原有 CDP smoke 全部通过（颜色/布局改动不影响状态机与回放逻辑）；`home_check.png`、`lab_check.png`、`console_check.png`、`console_fail_check.png`、`console_top_check.png`、`replay_*.png`、`planning_*.png` 已全部重拍验收。

## 本机缓存与状态恢复（v4.7）

- **2D A* 实验室**：自绘障碍、起点/终点与工具设置自动写入 `localStorage`（`uav.lab.map.v1`）；刷新页面或从首页/控制台切回都会恢复上次地图并自动重跑 A*。面板会显示“地图自动保存在本机…/已恢复上次地图/已自动保存/已生成新地图”状态，并在统计区显示障碍格数。
- **随机障碍**：不再使用固定种子。每次点击“随机障碍”都用 `crypto.getRandomValues` 重新生成一张地图（密度 13%–24% 随机、保留当前起点/终点、用 BFS 校验可达），因此每点一次都会换一张且不会轻易无解。
- **缓存容错**：地图缓存带 schema 版本、长度与起点/终点合法性校验；损坏或旧版本会自动丢弃并回落到 U 型默认地图；未修改时刷新不会用 `beforeunload` 回写覆盖外部清空/损坏的缓存（仅 `dirty` 时 flush）。
- **仿真控制台**：上次结果与参数写入 `uav.console.last.v3`（schema 3，自动清理旧 `.v2`），刷新时恢复并显示“本机缓存”徽标，不自动重播；非法/残缺/损坏缓存会被拒绝并重新规划。历史记录保存在 `uav.console.history.v2`（最多 8 条，校验必要字段，记录 `savedAt` 与飞行时间）。“导出 / 历史”里新增“清除本机缓存”，清空本机历史与上次结果后按当前参数重跑。
- **首页**：`/api/health` 改为 `cache: 'no-store'`，并在窗口重新聚焦/标签页可见时刷新，避免后端停掉后仍显示缓存中的“运行中”。
- **说明**：以上均为浏览器本机缓存（每个浏览器/配置独立；清除站点数据、无痕窗口或换设备不会同步）。Lab 地图与 Console 缓存均只存本机，不写入仓库/后端数据库。
- **验证**：`cache_smoke.mjs`（CDP）31/31：自绘地图刷新/路由切换恢复、随机地图两次不同且可达、损坏缓存回落、控制台缓存恢复/非法缓存拒绝/旧 key 清理/清除缓存、无页面 JS 错误；原有 planning/2D/auto/replay/end/FPS 烟测与构建、回放 7 tests 全部通过。

## 飞行回放真实感与飞鸟防穿模（v4.8）

- **问题定位**：旧回放按时间线性插值 + 固定后上方相机，姿态只有偏航 → 过采样点像“折线推进”、机体僵硬；旧四旋翼是方盒 + 静态十字桨；飞鸟直接按后端标称直线渲染且旧模型约 5 m 荧光粉红翼展，默认种子下鸟 1 出生在地下 21.6 m、鸟 2/3/4 穿山 21–42 m、鸟 2/4 穿树冠约 6 m；`hover_log.t_hover` 是“插入当时”的时间，前序悬停会把后续悬停整体后移 6–12 s，导致自动导演/ HUD 与真实悬停错位（默认实际悬停为 33.20–39.20、45.18–51.18、76.19–82.19，而不是日志里的 33.2/39.18/64.19）。
- **飞行采样（`playback.js`）**：新增 `sampleFlightAt`：对 `x/y/z` 做保形单调三次 Hermite（PCHIP），过全部航点、C1 连续、悬停平台零速、起降不超调，并解析输出速度/加速度/偏航角速度/航向；原线性 `sampleAt`/`buildCues`/`birdsAt` 与测试口径保留。新增 **真实悬停窗口识别**：从最终 timeline 检测静止平台（相邻同 xyz、dt≥1.2 s）并按时间排序与 `hover_log` 配对，回退原日志时间；`replay_smoke` 的中段剖面 seek 从 50 s（实际为悬停）改到 60 s（巡航/剖面）。
- **机体与姿态**：新 `src/three/quadrotor.js` 程序化四旋翼——圆角碳纤机身、电池包、锥形机臂、电机座、双叶碳桨 + 径向模糊桨盘、曲面起落架、三轴云台相机（镜头/镀膜环）、GPS  puck、天线、红绿航行灯、腹部信标（约 60 个部件，机头 +Z）；`animateQuadrotor` 驱动桨叶差速旋转/桨盘透明度、云台反向稳像与信标闪烁。
- **飞行动力学**：`ConsoleView` 由平滑飞行态驱动——前飞/加速低头、转向压坡度、爬升/下降俯仰、速度相关 FOV、悬停微幅上下/横向漂移、起降桨速收放、起降扬尘（`dust.js`）、3 s 渐隐尾迹；相机改为后上方弹簧跟随 + 悬停慢速环绕 + 起飞/降落低机位/贴近树冠时自动抬升 + 地形/树冠/建筑避让；回放隐藏 20 m 标尺/网格/坐标轴等建造辅助；顶视/剖面覆盖层改为 0.44 s 淡入淡出，不再硬切。
- **飞鸟真实感（`three/birds.js`）**：自然配色写实鸟 4 变体（鵟/金雕/红隼/渡鸦），翼展约 1.8–2.2 m（按鸟微调 0.92–1.13×），分层飞羽 + 深色翼尖 + 指状初级飞羽 + 扇尾 + 收腿 + 钩喙 + 眼；内翼/外翼两段扇动（外翼相位滞后）、滑翔/扇翅交替、转向压坡度、爬升俯仰、尾羽稳定；静态场景安全出生点；回放隐藏调试方向线/标签。单鸟约 9 个 mesh，几何/材质按变体缓存。
- **飞鸟防穿模（`replay/birdMotion.js`）**：纯 JS 视觉航迹层（不改后端标称直线、风险判定、指标与 `hover_log`）。非悬停鸟沿标称直线平滑抬升/绕行越过地形、树冠、建筑；`hover_log` 对应的鸟在**真实悬停窗口**内从安全出生点侧掠悬停中的无人机（3D 约 7.7 m，目标 7–9 m），出场/入场零速衔接、避开无人机去向与陡坡、同机多鸟扇区错开；安全投影 + 平滑约束地形 ≥4.5 m、树/建筑（水平 ≥r+1.4 或垂直 ≥顶+2.2）、无人机 ≥6.2 m、鸟-鸟 ≥3.2 m；采样 0.1 s，空间网格加速；提供 `verifyBirdMotion` 独立诊断。2D 俯视/迷你地图同步使用该航迹，并在近距（<22 m）画出鸟-机连线与距离（如 `7.5 m`）。
- **树模加载稳健性（v4.8.1 修复）**：旧 `loadTreeModel` 用 `Promise.all(TextureLoader.loadAsync).catch(()=>{})`，**无超时、无重试、无提示**——4 张精细针叶贴图中任一张失败或挂起，整场会话就静默回落为低模锥树（表现为“树又变回简单圆锥”）。现改为 blob `fetch`（`cache:'no-store'`）+ 8 s Abort 超时 + 单图 2 次重试；精细树就绪前不再抢先画低模（避免闪回）；仅当重试仍失败才使用**三层绿色锥树 fallback**并显示“精细树模未加载 · 点击重试”，同时每 8 s 自动重试、窗口聚焦/可见时重试；`buildConiferForest` 抛错也会捕获并进入同一恢复路径。CDP 阻断 `*tree_foliage*` 验证：显示 fallback+重试按钮 → 解除阻断点击后 **0.4 s** 恢复精细针叶树。
- **验证**：
  - 单测：`npm run test:playback` 11/11（新增平滑采样、姿态/速度有界、真实悬停窗口配对）；`node --test src/replay/birdMotion.test.js` 10/10。
  - 真实 API QA（7 个可回放场景：默认 260/4、开阔 60/2、20 鸟、seed 20260101、seed 20270101、低电量、2.5D 开放；全部 `ok=true`）：默认地形 5.4 m、树/建筑边距超硬要求 0.7 m、无人机 7.30 m、鸟-鸟 16.0 m、悬停掠近 7.73 m、最大速度 9.0 m/s、最大加速度 21.6 m/s²；悬停窗口 33.20–39.20 / 45.18–51.18 / 76.19–82.19；构建约 50–250 ms（默认约 150 ms）。
  - CDP：规划 13/13、2.5D/低电 6/6、回放交互 11/11、自动回放 6/6、结束重播 1/1；回放 FPS（1600×1000 headless GPU，多次测量有 ±3–5 波动）：开场/顶视 60.4、起飞跟拍 32.1–34.3、密林巡航 40.5–41.0、降落 40.5（顶视/剖面覆盖时 3D 降到 1.0× 并暂停阴影刷新，切回 3D 恢复 1.5×）；`cache_smoke` 31/31 无页面 JS 错误。
  - 实拍重拍：`replay_top/chase/climb/mid/landing/profile/hover_top.png`，新增 `replay_hover_chase.png`（悬停中鸟侧掠）与 `replay_hover_raven.png`；`console_check.png`、`console_fail_check.png` 同批重拍。
- **限制**：飞鸟视觉航迹是回放表现层，后端风险/悬停判定仍按标称匀速直线（因此“悬停有视觉原因”来自前端掠近重构，不改变指标）；2.5D RETURN/260 树的不可回放静态场景仍有极少数山脊+树冠边缘垂直折点（几何/悬停 0 违规）；四旋翼仍为程序化高细节模型而非真实机型；`hover_log` 原始时间戳语义保持不变（回放层校正）。
- **互补说明**：`v4.7` 的缓存/地图持久化与 v4.8 回放层互不依赖；清除本机缓存后重跑仍可复现同样回放。

## 启动方式

### 方式一：Docker（推荐，需 Docker Desktop + WSL2）

前置：Windows 11 + Docker Desktop（WSL2 后端，首次启用需重启电脑）。装好后先确认 Docker Desktop 状态为 **Engine running**，再执行：

```powershell
# 一键启动（自动创建 .env、等待 Docker 引擎、构建并启动 5 个服务）
.\scripts\docker-up.ps1
```

等价手动命令：

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

- 后端文档：http://localhost:8000/docs
- 前端页面：http://localhost:5173
- 健康检查：http://localhost:8000/api/health
- 首次 `--build` 需拉取 `mysql:8.0` / `redis:7-alpine` / `python:3.12-slim` / `node:20-alpine` 并安装依赖，可能要几分钟。
- 常用命令：`docker compose ps`、`docker compose logs -f api web`；停止：`.\scripts\docker-down.ps1`（加 `-Volumes` 可同时清空 MySQL/Redis 数据）；改代码后重建：`docker compose up -d --build`。
- `web` 容器由 compose 注入 `VITE_API_PROXY_TARGET=http://api:8000`，Vite 的 `/api` 代理会指向 `api` 服务；本地开发仍默认代理到 `http://localhost:8000`。
- 本地开发模式与 Docker 模式都占用 `5173` / `8000`，切换前先停掉另一套服务。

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

## 开题答辩材料（2027-01）

全套材料在 [`docs/defense_2027/`](docs/defense_2027/README.md)：

- **5 页正式答辩 PPT**：按老师要求的 5 页结构（题目/专业/姓名、研究内容与问题、研究方法、实验数据、文献列表），含逐页讲稿备注。
- **开题报告修订版**：保留学校模板；按“计划口径”重写，不写死现有系统；参考文献 30 篇（中文 7、外文 23）；9 页。
- **15 页详细版 PPT（修订）**：修复原版封面重叠、连线穿字、卡片重叠、进度与口径问题，供问答备用。
- **答辩修改清单与问答准备**、**5 页逐页讲稿**、PDF 预览（`previews/`）与生成脚本（`scripts/`）。

答辩前需自行补：姓名、学号、指导教师、职称等个人信息；实验数据为 30 seeds 预实验，正式实验按任务书 3 类场景 × ≥50 seeds 推进；口径与回答话术见材料内 README 与问答清单。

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