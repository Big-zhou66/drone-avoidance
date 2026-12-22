---
name: uav-avoidance
description: 低空无人机智能避障路径规划决策系统（山区环境仿真）——毕设项目专属约定：三层架构、模块接口、指标口径、实验矩阵、开发流程与已知坑。当任务涉及本项目的算法、场景、实验或前端时使用。
---

# 低空无人机智能避障路径规划决策系统

## 项目定位

南京航空航天大学本科毕业设计。研究**山区低空环境**下、**静态障碍（山峰/树木/建筑）与动态障碍（飞鸟）共存**时，无人机的**智能避障路径规划与行为决策**。

- 工程目录：`C:\Users\zhou.yubing\Desktop\drone-avoidance`
- 工作区：`C:\Users\zhou.yubing\Documents\deepseek-harness\default-workspace`
- 技术栈：Python(FastAPI) + Vue3(Three.js) + numpy，纯函数算法引擎

## 三层架构（不可破坏）

```
环境模型（2.5D 地形 + 障碍物 + 距离场）
        ↓
全局规划（2.5D A* / 3D A* 26 邻域）
        ↓
局部避障（改进 APF：引力 + 斥力 + 走廊约束 + 悬停逃生）
        ↓
行为决策（CRUISE / DETOUR / CLIMB / HOVER / RETURN）
        ↓
轨迹（Chaikin 平滑 + 时间参数化） → 指标（安全 / 最优 / 实时 / 鲁棒）
```

**约束**：`backend/app/engine/` 纯函数，不依赖数据库、网络、FastAPI。

## 关键实现约定

| 项 | 约定 |
|---|---|
| 地形 | 200×200 格 / 400 m 见方 / 2 m 分辨率；**5 座山峰，高 0–266 m**；**NW-SE 山脊墙 + 2 个垭口** |
| 障碍 | **260 棵树**（森林斑块分布，半径 5–7 m，高 28–48 m，含陡坡到 190 m）+ **8 栋建筑（村落+散点）** + 4 只飞鸟 |
| 半径 | 规划/指标用**每个障碍自己的半径**（`crown_field` / `o.radius`），不是统一 3.5 m |
| 种子 | 固定 seed 可完全复现（`TerrainConfig(seed=...)` + tree/bird seed 同源） |
| 距离语义 | `min_clearance` 必须是**三维**到树冠表面的距离（水平 + 垂直净空），不是 2D 投影 |
| 安全阈值 | 机体中心净空；**阈值 = safety + 机体半径 0.5 m**（默认 5.5 m）；指标另报 `hull_clearance` |
| 机体 | 巡航 8 m/s、最大 15、加速度 2.5、侧向 2.5、爬升 4、下降 5、偏航 90°/s、机体半径 0.5 |
| 电池 | 111 Wh、可用 80%、返航余量 25%；功耗 = 悬停 260 W + 2.2·v² + 爬升 95 W·vz |
| 风场 | 默认 3 m/s @315°（吹向方位）；地形增益 0.35、坡度增速 0.2、垂直风上限 1.8 m/s、剪切 0.03 |
| 速度剖面 | 曲率 v²κ≤2.5、爬升/下降率、加减速 passes；**逆风时空速自动抬高**（≤15），地速保持目标 |
| 起降 | 起点/终点加垂直起降段（3 m 步长）；`use_takeoff` 可关 |
| 3D A* | 26 邻域、xy 4 m、y 6 m、50 层（4–298 m）；AGL 8–60 m；余量 水平半径+安全+4.5、垂直 +2.5 |
| 起终点 | 只能从**4 m 粗网格**点上选（否则 A* 对齐后会偏 2 m，净空不达标） |
| 动态避障 | `resolve_birds` 在冲突前 10 步插入 6 s 悬停（悬停不改变几何，只拉长时间轴）；`bird_uncertainty` 默认 0.5 m 加到鸟半径 |
| 禁飞区 | 2 个固定 NFZ 圆柱：(0,40,r30)、(60,-70,r26)，高 1000 m；`use_nfz` 可关 |
| 感知 | `perception_range` 默认 0（全知）；>0 用 `plan_with_perception`：每前进 0.6·range 更新感知圈并重规划；NFZ 视为已知 |
| 失效保护 | 低电/风不可行/规划失败 → `outcome="RETURN"`、`action="RTH"`，decision 含 RETURN 段；动态未解 → HOVER；**决策级，不模拟空中返航航迹** |
| 失败原因 | `failure_code` ∈ BATTERY/WIND/DYNAMIC/CLEARANCE/DYNAMICS/NO_SOLUTION/PERCEPTION；`failure_reason` 为中文带数字说明；控制台红框显示 |
| 结果标签 | `outcome_label`（任务成功/中止任务并返航/悬停等待/任务失败）、`action_label`（继续执行/返航保护/悬停等待/中止任务） |
| 感知失败原因 | 重规划起点被封堵或 max replans 时，会写明感知半径、每次滚动距离、所需探测距离（最大障碍半径+安全阈值+规划余量） |
| 失败指标 | 无解时 path/time/energy/clearance/collision/smoothness 等全部 `null`（前端显示 —），`dynamic=null`，`bird_count` 保留；decision 段为 `[0,0,"RETURN","no safe plan"]` |
| 3D 搜索采样 | `Plan3DResult.search_sample` ≤600；`result["search"]={"mode":"3d","order":[[x,y,z]…]}`（2.5D 仍为 `[x,z]` 格式） |
| 感知采样 | 每次滚动重规划拼接 `search_sample`，取 ≤600 采样 |
| 决策段 | `decision.summary().segments` 为 4 元组 `(t0,t1,行为,reason)`；行为 CRUISE/DETOUR/CLIMB/HOVER/RETURN；reason 英文（前端映射中文） |

## 指标口径（写论文必须一致）

- **严格成功率** = `arrived AND min_clearance >= safety`（到达但擦边不算成功）
- **路径长度**：3D 轨迹段长之和；同时报 `直飞` 长度作对照
- **耗时**：A* 全局（均值 + 最大）、APF 单步（均值 + p99）
- **平滑度**：平均转角/米
- **动态**：最小鸟距离、悬停次数

## 任务书量化要求

| 指标 | 要求 |
|---|---|
| 静态障碍 | 山峰 ≥3、树 ≥30、建筑 ≥2 |
| 动态障碍 | 2–4 只，2–8 m/s 匀速直线 |
| 蒙特卡洛 | 单场景 ≥50 次 |
| 避障成功率 | ≥90%（严格口径） |
| 最小安全距离 | ≥5 m，碰撞 0 |
| 无解场景 | 悬停/返航 100% |
| 路径长度 | ≤ A* 的 1.2 倍 |
| 全局规划 | ≤2 s |
| 局部规划 | ≤100 ms、重规划 ≥10 Hz |
| 密度 +50% | 成功率降幅 ≤10 个百分点 |

## 实验矩阵（论文实验章骨架）

1. **基线**：3D A* vs 2.5D A*+APF vs 纯 APF（30–50 次，同种子）
2. **消融**：去威胁项 / 去决策层 / 去动态预测 / 去走廊约束
3. **密度**：200 → 300 棵，成功率变化
4. **参数敏感**：safety 3–12、树数量 0–500

## 开发流程（推荐）

- **不变量测试**：无碰撞、路径连续、至少一个到达点
- **固定种子回归**：≥50 次统计，记录 mean/p99
- **每次改动后**：跑 `pytest`/unittest + benchmark，对比变化
- **前端回放**：`npm --prefix frontend run test:playback`（纯函数 7 项）；改 `ConsoleView` 回放要跑 CDP 交互 smoke（播放推进/自动切视角/暂停/拖动/手动接管/退出/自动进入/刷新不自动播/失败不回放），并用 `?t=..&play=0` 重拍固定帧
- **提交**：小步 commit + 里程碑 tag（git 已初始化，`v0.1-m1`）

## 已知坑（踩过的）

1. **3D 指标 vs 2D 指标**：俯视图用水平距离（7.1 m），`metrics` 用 3D 距离（8.09 m），两者不要混着说
2. **APF 在密林失效**：200 棵会绕圈（路径 3400 m、成功 96.7% 是假象），300 棵直接超时；3D A* 才是密场景主力
3. **`seed` 必须传到噪声函数**：早期写死 7/23，导致不同 seed 同地形
4. **膨胀余量**：边界处表面距离 4.99 < 5 会导致严格失败，规划器应多留 1 m
5. **头显无头截图**：`--disable-gpu` 下 MeshStandard+阴影会卡死，加 `--enable-gpu`
6. **浏览器大模型**：Poly Haven 树 20–456 MB 无法直接 200 棵实例化；需 `gltf-transform simplify --error 1` 减面
7. **Blender 本机装不上**（winget 卡 / portable side-by-side / MSI 1603），用 Node 工具链替代
8. **起终点必须在 4 m 粗网格上选**：细网格选的起点被 A* 对齐后偏 2 m，净空从 7 m 掉到 4.55 m
9. **障碍半径不能统一 3.5 m**：树 5–7、建筑 8–14，统一半径会让净空被系统性高估
10. **风场要调准**：3 m/s 风 + 1.5× 地形增益就能让 6 m/s 巡航在转弯处地速归零（wind_infeasible）；需空速补偿 + 合理限值
11. **起飞段点序要由地到空**（写反会变成“降落”）；起降段要受爬升/下降率约束
12. **2D 投影净空 ≠ 3D 净空**：俯视图若自己用 `hypot(x-tx,z-tz)-radius` 会得到 -0.8 m（飞越树顶），后端 3D 净空却是 9.19 m；现在 TopDownView 直接用 `data.metrics.min_clearance` 并标注“三维最小间距”
13. **失败时不要用 0 当“未评估”**：`mark_no_solution` 的指标必须 `null`，前端 `—`；`dynamic=null` 但 `bird_count` 保留，否则页面出现“0 只飞鸟/0 m”误导
14. **电量百分比口径**：`battery_pct = remaining / usable_wh`（100% = 可用 88.8 Wh），不是 / capacity（否则满电 100%、耗 12.7 Wh 会显示 68%，被当成 bug）
15. **URL 参数**：`?preset=...&battery=20&perception=10&wind=8&view=top` 会覆盖表单并运行；localStorage v2 keys 存表单/结果/历史，改 schema 时改 key 版本
16. **起点/终点判定**：点选命中树冠/建筑/禁飞区会拦截提示；最终坐标会吸附 4 m 规划网格（`0.18–0.34` 对角区域取点）
17. **界面不要靠解释性文案**：阈值/单位/电量口径写进标签或数值；没有数据的区段不渲染；剖面图的“最小净空”其实是离地高度（AGL），不能和三维净空混用——已改为“离地高度”
18. **决策分段必须用真实时间**：`assess_path` 曾按 0.8 s/点估算，分段能到 190 s 而任务只有 121.78 s；现 `simulator` 传入 `times=[p[3] for p in timed]`，分段终点与 `flight_time` 对齐。改决策采样时必须同步维护 `times`
19. **回放镜头方向**：3D chase 必须用 heading 做“后上方跟随”（`-heading*behind + side`），不要放在无人机前方回头拍，否则背景常被山体/树挡住；AGL < 24 m 时抬升拉远；近景只画最近 3 s 尾迹，整段轨迹（含起降竖段）投影会变成大三角
20. **悬停与飞鸟动画**：回放中鸟按 `spawn_t + v·t` 动画（`birdsAt`），3D 近景把鸟缩到 0.7 并隐藏大标签；`hover_log` 区间 HUD 必须优先显示“悬停”（静态 `decision.segments` 未必覆盖鸟悬停）；悬停阶段自动导演切俯视（看无人机 vs 鸟）。注意 `decision.segments` 的 HOVER 也可能是低净空“建议悬停”而实际仍在飞（真实悬停记录在 `hover_log`）；回放 HUD 对没有 `hover_log` 的 HOVER 段显示“绕行”
21. **回放回归/URL**：`?replay=0` 静态、`?t=22&play=0` 冻结、`?rview=chase|top|profile` 手动、`?view=top` 单独仍保持旧静态俯视；刷新恢复历史、失败态（如 `?battery=20`）不得自动回放，也没有回放按钮；回放中 `data-replay-state/view/auto` 可机读；CDP smoke 11+6+1 项已验证
22. **树不要用稀疏全树卡片**：旧版 3 张交叉全树贴图近景像草；现由 `frontend/src/three/conifer.js` 用 4 变体实例化 3D 针叶树：树干（锥形圆柱 + `bark.png`）+ 14–16 层枝盘 + 每枝 2–3 张 V 形针叶枝卡 + 深色实体内芯；叶卡必须 `alphaTest` + `customDepthMaterial` 才能让阴影保留叶形；260 棵树约 9 个 InstancedMesh draw call，1600×1000 headless GPU 回放约 57 fps。纹理 `bough_a/b/c.png` 由 `scripts/make_tree_assets.py` 生成；调冠形用 `SHAPES`（width/taper/tiers），调树色用实例 tint 与脚本 `GREENS`；加载失败回退低模锥树。`tree_cards` 旧素材与相关探索脚本已删

## 现实层（v4，2026-12-21）

- `vehicle.py`：巡航 8 m/s、最大 15、加速度 2.5、侧向 2.5、爬升 4、下降 5、机体半径 0.5
- `dynamic_timing`：曲率/爬升/加减速限速的速度剖面 + 逆风空速补偿（空速≤15，地速保持目标）
- 电池：能量积分（Wh）、返航余量（25% usable = 22.2 Wh）、`battery_ok`；`battery_soc` 可设起始电量；**`battery_pct` 相对可用电量（100% = 88.8 Wh）**
- 风场 `wind.py`：地形修正 + 坡面增速 + 迎风上升/背风下沉 + 剪切；默认 3 m/s @315°
- 起降：`add_takeoff_landing` 垂直段（3 m 步长）
- 安全：阈值 = safety + 机体半径；指标新增 `hull_clearance`
- 新指标：`energy`（Wh）、`battery_pct`、`max_speed`、`max_accel`、`max_lat_accel`、`max_climb`、`max_descent`、`max_jerk`、`wind_max`、`wind_infeasible`、`dynamic_ok`、`battery_ok`、`feasible`
- 基准（260 树 / 8 建筑 / 2 NFZ / 30 种子 / 无鸟）：**3D 严格 100%、可行 100%**（净空 8.48 m、512.6 m、95.6 s、10.5 Wh）；2.5D+APF 严格 73.3% / 可行 30.0%；纯 APF 0%
- 感知基准（80 m 传感器，5 种子）：任务成功 5/5，8–11 次重规划，规划累计 1.5 s 左右
- 新增：NFZ 禁飞区、失效保护 `outcome/action`（RETURN/RTH/HOVER）、感知受限滚动重规划、飞鸟预测不确定性 0.5 m
- **UI v4.2**：界面不承载解释性文案/说明段落；阈值（判定 5.5 m）、电量口径（初始可用电量）、感知下限（≥22 m）内嵌控件标签；固定运行栏；首屏 8 项指标；决策分段只显示中文行为 + 触发原因；无数据区段不渲染（无空标题）；失败指标 `—`；所有输入/滑块/NFZ 有 `aria-label`；3D 搜索采样、Home、NFZ、飞鸟编号；localStorage 恢复 + URL 场景参数；俯视显示后端三维净空、剖面显示离地高度（不混用）；2D 实验室标题/导航标明 2D 并提供返回控制台链接
- **回放 Demo（v4.3）**：`frontend/src/replay/playback.js` 纯函数从 `timeline / decision.segments / dynamic.hover_log / birds` 推导 `buildPlayback / sampleAt / behaviorAt / phaseAt / buildCues / cueAt / birdsAt`（7 个 Node 测试）；成功后自动进入专注回放（失败/恢复不自动播），程序化四旋翼 + 起降/悬停/降落、飞鸟按 `spawn_t` 动画、后上方 chase + 3 s 尾迹、迷你俯视地图；自动导演：起飞 top → chase → 悬停 top → 中段 profile → 降落 chase（短段合并/悬停避让）；底部控制条播放/暂停、拖动、0.5×/1×/2×、自动/手动 3D·俯视·剖面、退出；回放中 `data-replay-state/view/auto` 可机读；`?replay=0`、`?t=&play=0`、`?rview=` 确定性参数；`?view=top` 保持旧静态
- 待办：通信/GNSS 遮挡（可选）、更强的飞鸟运动预测（当前匀速 + 裕度）、真实返航航迹模拟（当前 RTH 仅为决策/展示标签）
- **树木建模（v4.4）**：`src/three/conifer.js` 程序化 3D 针叶林替代稀疏全树卡片；4 变体（不同冠幅/锥度/层数）× 每棵随机 yaw/微倾/宽高/绿色 tint；260 棵 = 1 树干 + 4×2 变体/内芯 InstancedMesh；`scripts/make_tree_assets.py` 生成 bough_a/b/c 与 bark；叶卡 alphaTest + customDepthMaterial 阴影；实测 57 fps；截图 `replay_climb.png` / `replay_chase.png` / `replay_landing.png` 已更新
- 回放后续：近景地形纹理、机体细节、关键事件慢放/暂停、视频导出、真实返航航迹；当前四旋翼与针叶树均为示意/风格化模型，近景枝片仍为 alpha 卡片，Demo 不做照片级渲染

## 当前阶段（2026-12）

- ✅ M0 骨架、M1 引擎（A*/3D/APF/决策/指标/benchmark）
- ✅ v4 现实层 + v4.1 控制台：现实约束、NFZ、感知滚动重规划、失效保护决策级、逐鸟/悬停时间线、3D 搜索采样、历史/导出/URL、布局重排
- ✅ v4.3 回放 Demo：单时间轴 + 四旋翼飞行/悬停/降落动画 + 飞鸟动画 + 自动导播（俯视/剖面/3D 跟随）+ 迷你地图 + 播放控制 + URL 冻结帧；11+6+1 项 CDP smoke 与 7 项回放单测通过
- ✅ v4.4 树木建模：程序化 3D 针叶树（4 变体实例化 + 针叶枝卡 + 树干/树皮 + 内芯）替代全树卡片；260 棵约 57 fps；旧 `tree_cards` 与旧探索脚本清理
- ⚠️ M2 数据库/Celery 未接；M4 动态只做悬停；**RTH 仅决策/展示标签（未模拟真实返航航迹）**；M5 实验未接界面
- ❌ 待补：通信/GNSS 遮挡、真实返航航迹、密度 +50% 实验、50 次蒙特卡洛界面、对比/消融
- 🔬 YOLO 样例已跑通（真实鸟图 2 只，90–115 ms/帧），未接入系统

## 资源参考（对标实现）

- `ai-winter/python_motion_planning`：A*/D*/RRT*/DWA/APF/MPC 结构对照
- `AtsushiSakai/PythonRobotics`：公式/参数/边界情况
- `HKUST-Aerial-Robotics/Fast-Planner`、`ZJU-FAST-Lab/ego-planner`：轨迹平滑 + 在线重规划设计
- `rlabbe/filterpy`：状态估计 / 短时预测
- `pytransitions/transitions`：行为状态机

## 输出规范

- 中文回答，给出可执行结论和真实数据
- 改代码后必须**实测**（unittest / benchmark / 截图），不靠“应该可以”
- 报数据时报口径（严格成功率、3D 距离、平均/最大耗时）