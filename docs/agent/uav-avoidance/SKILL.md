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
| 3D 搜索采样 | `Plan3DResult.search_sample` ≤600；`result["search"]={"mode":"3d","order":[[x,y,z]…],"trace":[[x,y,z,px,py,pz]…],"expanded","open_peak"}`；2.5D `order` 仍为 `[x,z]` 格式、`trace` 为转 3D 后的 ≤800 点；`PlanResult.trace` 记世界 x/z 父节点 |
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
- **前端回放**：`npm --prefix frontend run test:playback`（纯函数 11 项；v4.9 另加 `node --test src/replay/explain.test.js` 26 项、`birdMotion.test.js` 10 项）；改 `ConsoleView` 回放要跑 CDP 交互 smoke（播放推进/自动切视角/暂停/拖动/手动接管/退出/自动进入/刷新不自动播/失败不回放），并用 `?t=..&play=0` 重拍固定帧；v4.5 起另跑规划阶段 smoke（HUD/阶段顺序/自动衔接/跳过/`?planning=0`），规划阶段固定帧要趁运行中用 CDP 截图或临时冻结，`?t=` 会跳过规划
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
20. **悬停与飞鸟动画**：回放中鸟按 `spawn_t + v·t` 动画（`birdsAt`），3D 近景把可扇翼鸟缩到 0.86 并隐藏大标签；`hover_log` 区间 HUD 必须优先显示“悬停”（静态 `decision.segments` 未必覆盖鸟悬停）；悬停阶段自动导演切俯视（看无人机 vs 鸟）。注意 `decision.segments` 的 HOVER 也可能是低净空“建议悬停”而实际仍在飞（真实悬停记录在 `hover_log`）；回放 HUD 对没有 `hover_log` 的 HOVER 段显示“绕行”
21. **回放回归/URL**：`?replay=0` 静态、`?t=22&play=0` 冻结、`?rview=chase|top|profile` 手动、`?view=top` 单独仍保持旧静态俯视；刷新恢复历史、失败态（如 `?battery=20`）不得自动回放，也没有回放按钮；回放中 `data-replay-state/view/auto` 可机读；CDP smoke 11+6+1 项已验证
22. **树不要用稀疏全树卡片**：旧版 3 张交叉全树贴图近景像草；现由 `frontend/src/three/conifer.js` 用 4 变体实例化 3D 针叶树：树干（锥形圆柱 + `bark.png`）+ 14–16 层枝盘 + 每枝 2–3 张 V 形针叶枝卡 + 深色实体内芯；叶卡必须 `alphaTest` + `customDepthMaterial` 才能让阴影保留叶形，v4.5 另加 `alphaToCoverage`；260 棵树约 9 个 InstancedMesh draw call。v4.4 纹理 512×256、1× 渲染约 57 fps；v4.5 纹理提到 1024×512（树皮 512×1024）、1.5× 内部分辨率 + 2048 缓存阴影后回放约 35–45 fps（冻结近景约 40，波动 30–60）。调冠形用 `SHAPES`（width/taper/tiers），调树色用实例 tint 与脚本 `GREENS`；加载失败回退低模锥树。`tree_cards` 旧素材与相关探索脚本已删
23. **规划过程阶段（v4.5）**：默认 `/console` 规划成功（`plan.success` 且 `search.order/trace` 存在）后先播 `search(5.2s) → backtrace(1.5s) → smooth(1.0s)`；`outcome=COMPLETE` 再自动进回放，`HOVER/RETURN`（如 2.5D 对照、低电量返航）则调 `restorePlanningStatic()` 回静态结果与失败/悬停面板（`?replay=0` 完全不播规划）。规划阶段隐藏面板但 `data-replay-state` 仍为 `idle`，机读阶段看 `data-plan-state=search|backtrace|smooth|idle`；`?planning=0` 跳过规划直接回放；`?t=`、`?rview=`、`?replay=0`、`prefers-reduced-motion` 也跳过规划；`?planning=0` 必须进 `hasOverride` 才会强制刷新计算。规划阶段用**墙钟毫秒**计时（`performance.now() - planStartedAt`），别再混用秒/毫秒把 7.7 s 拖成几小时；开始规划时保存 `savedCamera/savedViewMode`，结束时 `startReplay({preserveSaved:true})`，退出回放才能回到规划前视角；跳过/取消必须 dispose `planShow` 并恢复 `controls.enabled`。CDP 验证：`plan_smoke.mjs` 13 项（HUD/阶段/自动衔接/跳过/`?planning=0`）、`plan_25d_smoke.mjs` 6 项（2.5D HUD/平滑后静态 HOVER/低电量规划后失败面板），自动回放 6、交互 11、结束重播 1 项仍过；冻结帧图用 `?t=8&play=0` 等会自动跳过规划，拍规划图要用真实时间 CDP 截图（`plan_shots.mjs`；2.5D 图用 `?planner=2.5d&trees=60`）。注意 `replay_auto_smoke` 的失败用例 `?battery=20` 在 5 s 时仍在规划中（`leftDisplay=none`），该检查只看 `state/bar/replayBtn` 因此仍通过，不代表失败页立即出现
24. **画质与性能权衡（v4.5）**：`renderer.setPixelRatio(max(dpr,1.5))`（1600×1000 → 2400×1500）是清晰度提升的主要来源；阴影用 `PCFShadowMap` + 2048（Three r187 已移除 `PCFSoftShadowMap`，写它会告警并回退），地形渲染网格 1.5×（299²，`seg` 必须 `Math.round`，否则 typed array 长度错位）。**阴影必须缓存**：太阳/阴影相机固定，`shadowMap.autoUpdate=false`，只在 `renderResult`/树与石重建/`startReplay`/`stopReplay`/seek 时 `markShadowsDirty()`，回放播放中约 11 Hz 刷新动态阴影；不缓存时 1.5× 渲染 + 高模地形只有约 25–30 fps，缓存后 35–45 fps（多次测量 30–60 波动）；若把 `needsUpdate` 每帧置真或忘记在异步树/石重建后置脏，阴影会缺失或帧率骤降。HUD/迷你地图更新降到 15 Hz（`replayLastUi > 65`）可减少整页重渲染。`?t=` 冻结帧与自动回放 FPS 不可直接对比（相机位置/林木密度不同）；FPS 脚本对 `?t=…&play=0` 需确认目标 URL，`?t=120.5` 默认自动播才能测结束态
25. **地形纹理方向与配色（v4.5）**：`terrainSurface.js` 用 `DataTexture(flipY=false)`，行 0 对应 `z=-extent`，UV 与高程网格一致；地形平均坡度约 1.49（几乎处处陡），**不能用 slope>0.5 判岩石**，否则整座山变灰褐；v4.5 按高程 + 大尺度噪声 + 极端坡度（slope>1.9）混合草甸/岩石，雪线约 0.79·hmax；bump 是 512² 重复纹理；若改 UV 或坡度，务必先用 `q_static`/`q_climb` 确认草甸没有被岩石吞没
26. **建筑/飞鸟/NFZ 视觉包络（v4.5）**：`buildings.js` 三类建筑（屋/塔/仓）所有部件必须落在引擎碰撞圆柱 `(radius, height)` 内，屋顶/烟囱/信标不要超界；飞鸟组先按速度 yaw 对齐，方向线就只能是本地 +Z，否则会转两次；NFZ 墙用 CanvasTexture（半透明扫描带），重建前先 `nfzGroup.userData.wallTex.dispose()`；天空 `sky.js` 地平线以下用蓝灰雾色，因为 chase/俯拍镜头大多俯视、看到的是地平线以下背景，深灰会被误认为“画质差/阴天”
27. **文档/烟测同步**：新增规划阶段后，`replay_auto_smoke` 等待 `state=playing` 的 25 s 超时仍够用（规划 7.7 s + 规划计算约 1 s）；`replay_end_smoke` 需用 `?t=120.5`（自动播放）而非 `play=0`；更新 README 时要同步本 SKILL 与 `.dsh/skills/uav-avoidance/SKILL.md`（两份保持同哈希），并把 `plan_smoke.mjs` 的全局 `seen` 阶段记录改成跨 `waitFor` 累积，否则会误报“阶段顺序”失败
28. **明亮主题（v4.6）不要只换 CSS 变量**：全站浅色化要同时改 5 类对象——① `App.vue` 全局底色/顶栏/导航；② `ConsoleView` 的 `.panel/.stage/.foot/.runbar` 与规划/回放 HUD、底部控制条、回放/规划完成态覆盖层（原深色 `rgba(8,16,23,...)` 要全部换白色玻璃，否则出现“深色悬浮条压在亮场景上”）；③ `TopDownView`/`ProfileView`/`LabView` 的 **canvas 绘制色**（只改 CSS 不改 canvas 会留下黑底图）；④ 3D 场景内 `makeLabel` 文字与描边——白胶囊必须给 `CanvasTexture.colorSpace = THREE.SRGBColorSpace`，否则深色文字经线性/输出转换后发白；同时字号/描边要加大（小标签被 mip 采样后会变淡）；⑤ 原生控件：OS 深色主题下 `input[type=range]` 会继承黑轨道，需自定义 `::-webkit-slider-runnable-track` / `::-webkit-slider-thumb`（浅轨 + 白边青绿拇指）和 Firefox 伪元素；`color-scheme: light` 本身不足以保证。改完务必重拍 `home/lab/console/fail/top/replay_*/planning_*` 全套截图，并检查 3D 标签、迷你地图、剖面图与失败态（浅红/浅黄/浅青底 + 深色字）的可读性；CDP smoke 依赖的 `data-*`、按钮文本、focus 显隐逻辑不变
29. **开题口径 vs 预实验（2027-01 答辩时对齐）**：任务书要求 ≥3 类场景、单场景 ≥50 次、外文 ≥10 篇（共 ≥30 篇）、局部 ≤100 ms/≥10 Hz、路径≤基准 A* 1.2×、最大曲率 ≤0.2 m⁻¹、航向角变化率 ≤30 °/s、密度 +50% 成功率降 ≤10 个百分点、鸟等效半径 0.3 m。当前 30 seeds 只是**预实验**（260 树/8 建筑/2 NFZ/无飞鸟）；3D A* 预实验代价为长度/爬升/坡度/威胁四项 + 能耗后验（2.5D 才含五项目标）；加权 A*（w_h=1.6）不保证 1.2× 基准；感知 80 m 时 5 seeds 实测 7–9 次重规划、累计规划 0.09–1.06 s，单次最早/前几次 0.1–0.43 s（个别 100–160 ms），后段多 <100 ms，**尚不能保证每次 ≤100 ms**（0.98 s 是默认全图全局规划耗时）；最小转弯半径 4.59 m（≈0.218 m⁻¹）略超 0.2，航向角速率未显式约束；鸟半径 0.5 m 是保守值（任务书 0.3 m）；动态鸟预实验用已知轨迹 + 6 s 悬停消解，在线预测是开题后工作。`benchmark.json` 纯 APF 平均能耗是 **12111.9 Wh**（含大量超时任务累计均值；首页/README 原 1211.9 少一位，已修并加脚注），不可与 3D A* 的 10.48 Wh 直接比能效。开题答辩材料（5 页 PPT、修订版报告、详细版 PPT、问答清单、讲稿、previews、scripts）已随仓库提交到 `docs/defense_2027/`（工作区 `defense_2027/` 为生成源）；个人信息仍为空，答辩前需填写
30. **本机缓存/状态恢复（v4.7）**：① 不要在 `beforeunload` 无条件写 `localStorage`——会把外部清空/损坏的缓存覆盖回内存旧值；用 `dirty` 标记，仅在修改后 schedulePersist/flush，加载后 `nextTick` 清 dirty；② 缓存必须带 schema 版本 + 结构校验（Lab：walls 长度/起终点合法/非墙；Console：result 必须含 terrain.heights/trees/buildings/birds/nfz/path/timeline/search/metrics），非法或损坏缓存清掉并重跑；③ Console 上次结果 key 升级 `uav.console.last.v3`、清理旧 `.v2`、恢复时显示“本机缓存”徽标、提供“清除本机缓存”；历史 `uav.console.history.v2` 校验字段并修掉重复 `time` 键（`savedAt` + 飞行时间）；④ 2D Lab 随机障碍原用固定 `mulberry32(20261210)`，每点都一样；改为 `crypto.getRandomValues` + 随机密度 13%–24% + 保留当前起终点 + BFS 可达校验，并测两次点击不同；⑤ Home `/api/health` 用 `cache:'no-store'` 并在 focus/visibility 重查；⑥ `localStorage` 只在本浏览器生效，无痕/清站点数据/换设备不同步；⑦ 回归用 `cache_smoke.mjs`（31/31）与原有 planning/2D/auto/replay/end/FPS 烟测；测试清空缓存后刷新要确认 dirty 已清，否则 beforeunload 会回写旧地图
31. **写实回放/飞鸟防穿模（v4.8）**：① `hover_log.t_hover` 是**插入当时**的时间，前序悬停会把后续实窗整体后移 6–12 s；必须从 `timeline` 静止平台（相邻同 xyz、dt≥1.2s）识别真实窗口并按 `t_hover` 排序与日志配对（默认 33.2–39.2 / 45.18–51.18 / 76.19–82.19；旧 `replay_smoke` seek 50s 实际已是悬停，改 60s 才是 profile/巡航）；`playback.js` 与 `birdMotion.js` 各自实现但要一致。② 回放飞行用 `sampleFlightAt`（PCHIP）：过全部航点、C1、悬停零速、起降不超调；**不要改 `sampleAt` 线性/旧测试口径**，相机、姿态、尾迹、`playState` 用平滑态；`sampleAt` 仅给 `birdsAt`/旧测试/冻结帧定位。③ 飞鸟穿模根因是后端标称直线（默认鸟 1 地下 21.6m、鸟 2/3/4 穿山 21–42m、鸟 2/4 穿树冠 6m）与旧 5m 荧光模型；视觉航迹放前端 `birdMotion.js`，不改后端数据/风险/悬停（答辩数字不动）。④ `birdMotion` 空间网格+投影+平滑，硬约束：地形≥4.5m、树/建筑（水平≥r+1.4 或垂直≥顶+2.2）、无人机≥6.2m、鸟-鸟≥3.2m、hover 掠近 7–9m；verify 限值 maxSpeed 12 / maxAccel 25 / stepSpeed 12.5（默认实测 9.0/21.6）。悬停出场易被过路鸟横推产生 accel 尖峰：需 release-zone 净空、protected release、按其它鸟实际轨迹重选出场方向（`retuneDepartures`）。⑤ 新四旋翼/相机/风摆/扬尘的 FPS 代价要实测：树冠风摆只在主材质、用实例位置相位和 2 次三角；深度材质不摆；覆盖层（top/profile）显示时 3D 降到 1.0× 并暂停阴影刷新（隐藏 3D 时省填充率），chase 恢复 1.5×；否则密林/开场会从 40+ 掉到 26–30 fps。⑥ 回放应隐藏 20m 标尺/网格/坐标轴，否则贴近起点时巨大 “20 m” 胶囊会入镜；相机需按树/地形抬升。⑦ `birds.js` 新模型接口 `makeBird({variant}) → {group, wingL/R, wingL2/R2, tail, head, variant}`，本地 +Z 前向、±X 翼展；`ConsoleView` 设置 wingL=-0.1-up、wingR=+0.1+up、外翼相位滞后、tail/head 微动；静态出生点用 `motion.spawnPosition`，回放隐藏 label/调试方向线。⑧ 2D 顶视把鸟画在 UAV marker 之后（否则 7.7m 鸟被无人机光晕盖住），近距（<22m）画虚线和距离标签。⑨ 测试用 `node --test src/replay/birdMotion.test.js`（10 项）+ `npm run test:playback`（11 项）+ 7 场景真实 QA（脚本 `%TEMP%\bird_qa_lead.mjs`）+ CDP；`replay_auto_smoke` 在开场后先显示 top，`?replay=0` 静态要等 birdMotion 构建完成（默认 50–250ms，20 鸟 0.5s；2.5D 长任务 0.4–0.6s）；等待脚本给足余量
32. **树模静默回退（v4.8.1 修复）**：旧 `loadTreeModel` 直接 `Promise.all(TextureLoader.loadAsync).catch(()=>{})`，无超时/重试/提示——4 张 `bough_*.png`/`bark.png` 任一张失败或挂起，整场会话静默回落为旧低模锥树，用户会以为“树又变简单了”。现改 blob `fetch(cache:'no-store')` + 8 s Abort 超时 + 2 次重试；精细资源就绪前不先画 fallback（防闪回）；仅重试失败才用三层绿色锥树 fallback + “精细树模未加载·点击重试”，并每 8 s 自动重试、focus/visibility 重试；`buildConiferForest` 异常也捕获进同一恢复路径；fallback 用三层不同绿 + per-tree instance tint（不要用 white 材质 + 线性色 tint，否则会变成惨白树）。CDP 用 `Network.setBlockedURLs(['*tree_foliage*'])` 验证：阻断→fallback+按钮→解除→点击重试 0.4 s 恢复精细树；正常加载无低模闪现。排查“树变简单”先看 Console 有无 `[trees] ... fallback` 警告与 `.tree-retry` 按钮，不能只看截图

33. **演示关卡 / X-Ray / 对比实验（v4.9）**：① 后端 `scenarios.py` + `/api/plan.scenario`（pass/forest/village/birds/stress）布局由关卡决定（trees/buildings/start/goal/NFZ 固定），允许覆盖 `planner/birds:0/use_dynamics/use_wind/wind_speed/use_takeoff/use_nfz/nfz:[]`；`scenario=None` 数值必须与旧版完全一致（19 tests 不变）；返回 `scenario/params/direct/planner/local`；`local.arrived/status` 暴露 2.5D/APF 真实到达状态（旧 metrics.arrived 对 2.5D 恒 True 以保 benchmark，勿改）。② 场景 camera 是**特写机位**（village 仅距目标 85 m、会站进房子），前端静态复盘按至少 270 m 拉远并保留方向；`tips` 含布局绑定数字，改布局要同步。③ `explain.js` 独立按后端口径重算：3D 净空（含 NFZ）、直飞冲突、分段 why、真实悬停窗配对、事件发现、30 s 导览；默认 min 9.26 vs metrics 9.19（Δ0.07，API 1 位舍入），直飞 0.19 m（树 #38）/首冲突 5.93 m（树 #162）/地形 -72.07 m；`direct.hit` 是**带属性的数组**（`[x,y,z]` + `.x/.y/.z`），不是对象；label 1-based（`树 #162`=trees[161]），`index` 0-based。④ 复盘/对比按钮必须**先跑真实结果**；`runPlan` 在 xray/compare 开始时先 dispose xray/explain/compare，避免切关卡时旧 why / 旧图层残留；`data-mode/xray-state/compare-state/tour-state/scenario` 可机读；`window.__uavDebug()` 返回 mode/replay/loading/dataScenario/selectedSegment/xray 各组可见性（CDP 调试用）。⑤ 近景 X-Ray 回放若把安全走廊管（半径 5.5 m）与 1.1 m 路径管都显示会包住 chase 镜头：回放时隐藏 corridor/field/pins/search/birds/landmarks，轨迹只留行为色细线（`pathGroup` 的 Tube Mesh 在 xray replay 隐藏）；标注统一 `updateDynamicLabelScale()` 随距离缩放（replay 约 30 px，静态/对比 1.1–4.4 m），鸟模型标签在 xray/compare 隐藏；`TopDownView` 加 `padding` prop 给小窗（14）避免地图过小。⑥ 导览前 3 步（environment/direct/search）保持**静态全景**（全部图层），route/clearance/hover 起进入 xray 回放并 seek；`stopReplay()` 会 stopTour，tour 内从回放切回全景要临时挂起 tour.active 再恢复；切换场景时 `stopReplay` 同理。⑦ 对比：同 base 并行跑 3d/2.5d/apf + 消融因子（去飞鸟/去禁飞区/去风场/无起降）；纯 APF 5 关均 timeout/RETURN，仅给部分回环轨迹（2.5–3.2 km），必须标“未到达/部分”并在 note 说明不计入可行对比，不能写“路径 +2154 m”；`compare.js` 需降采样 6001 点、`arrived=local.arrived`；2.5D 关卡默认 `local_lookahead=2` 才可达（自由场景仍 4）。⑧ 测试：`explain.test.js` 26、`npm run test:playback` 11、`birdMotion` 10、后端 42；CDP `ux_smoke` 18 项 + 原 plan 13/2.5D 6/replay 11/auto 6/end 1/cache 31/FPS；`replay_smoke2` 必须用 `?t=31.5&play=0` 启动（否则首次 auto hover 断言会因从 0 播而假失败）；`shot_mode`/`final_shots` 每页新开 Edge 比单页多次 navigate 稳（后者曾遇 CDP target 挂起）。

34. **信息降噪 + 抽屉响应式（v4.10）**：① 布局断点：≥1440 三栏 256/1fr/310（X-Ray 330）；1280–1439 236/1fr/300（X-Ray 322）；≤1279 单列全宽 3D + 左右抽屉（`.panel.open` 必须显式 `display:block !important`，否则只出遮罩不出面板——首轮走查踩过）；≤900 隐藏 2D 小窗/迷你图；≤700 回放条隐藏速度/视角组；≤480 mode 切换全宽、抽屉按钮下移。② 信息分层：默认 X-Ray「简洁」图层（rings/corridor/pins/birds，无 contours/field/search）；搜索/净空场/等高线走「算法/环境」预设或图层 tab；**必须隐藏旧 `searchGroup`**（否则 X-Ray 里“搜索采样”开关无效且云点常驻）；悬停 pin 删除（事件/why/无人机解释）；鸟预测只给 <12 m 标标签；why 卡默认 3 行 + 展开、备注 2 行；发现 3 条 + 展开；动态/约束折叠；KPI 条放结论下；左栏关卡用 `<select>` + 5 核心参数 + 折叠项；对比表可收起。③ 导览与图层联动（env→algo→simple），路线步优先选 DETOUR/CLIMB（否则 t 落在 CRUISE 上 why 显示巡航段）；事件条唯一高亮用 `currentEventId`（tEnd 覆盖导致多高亮）。④ 窄屏 3D 标注在 `updateDynamicLabelScale` 里按视口放大（<700 +34%、<1100 +16%），否则手机全景里字只有几像素。④ 响应式验证：`resp_smoke` 1024 14/14、1366 6/6、390 14/14（手机抽屉 94vw 允许 367px，判据用 `x+w<=W` 不要死卡 360）；实际无横向溢出、抽屉/模式/HUD/事件条/对比/导览不重叠；`ux_smoke2` 20/20；旧 smoke 与 cache 31/31 需在新布局下复跑。⑤ 详细版答辩 PPT 满屏截图+白字标题：换亮色新图必须加 74% navy veil（`sync_defense_media.py`），否则白字不可读；5 页版直接用新 `replay_chase.png` 重建。⑥ `LabView` 画布写死 880 px 曾让 1024/390 整页横滚（docSW 1224/1210）：`.stage` 改为独立横滚容器（`.lab` 用 `minmax(0,1fr)`），≤1080 用 260px 侧栏、≤700 上下堆叠，加滑动提示；画布保留 880 内在尺寸避免格子过小，坐标映射本就按 `rect.width` 缩放；Home 390 无溢出。

35. **规划接管布局 + 回放镜头避山（v4.11）**：① 规划时 `focus-on` 与 `xray-on`/`compare-on` 同为 (0,2,0)，后声明的三栏规则胜出 → 3D 被压进左列、HUD/跳过截断；**场景 URL 默认进 X-Ray**，所以自动规划必踩。修：`xray-on/compare-on` 加 `!planning.active`、新增 `planning-on`、再加 `.console.focus-on.xray-on/...` 高优先级 1fr 规则；规划时隐藏 ComparePanel/抽屉/模式切换/2D 小窗，并调 `applyXrayVisibility()` 收起 X-Ray 叠加层（结束后 `startReplay`/`restorePlanningStatic`/`cancelPlanning` 必须恢复）；≤900 时 HUD `right:74px` + 跳过右上、步骤可换行（390 实测 HUD 284 + 跳过 40 不重叠）。② 回放被山挡：`cameraClearY` 只抬相机自身 xz 上方，**相机与无人机之间的山脊**仍会挡视线；起点 `(-143.7,165.8)` 局部峰 130 m vs 起点 78 m，默认正后方机位必被挡。修：`sightLineClear()` 沿相机→无人机采样 16 点（地形+1.6 m），基准机位通视则快速返回（camAz=0，不增加常规开销）；否则扫 ±0.45/±0.85/±1.25/±1.6 侧摆机位，按 |az|+抬升量评分并保留上一帧偏好（防抖），全挡时按视线需求抬高（封顶 +260 m）；`camAz` 在 start/seek/stop 重置；侧摆时压缩 lookAhead 让无人机留在画面中心。③ 原 `markerGroup` 起终点信标半径 3.4 m + `depthTest:false`，X-Ray 回放里会变成遮住无人机的大绿/粉球并挡住落地镜头 → `syncReplayGroups` 中 `markerGroup.visible=false`（静态 X-Ray 仍有小点+标签）。④ 验证：`fix_smoke` 21/21（规划全宽/手机 HUD/近山起点 t=0.8/5/70 通视/默认场景 camAz=0/静态恢复），旧 smoke 全复跑；`?scenario=forest&mode=xray` 自动流程=规划→跳过→回放追拍，`sight=true`。⑤ 局限：视线只查地形不查树冠/建筑；全挡时的侧摆/抬升是连续阻尼，急变地形下会缓慢摆镜；规划期间隐藏 X-Ray 叠层是有意为之。

36. **回放连贯性与避鸟可读性（v4.12）**：① 自动导播不再切 2D：`buildCues` 只返回 `[{t0:0,t1:d,view:'chase'}]`，顶视/剖面保留为手动；旧单测/回放 smoke 同步改为 auto 全程 chase、手动 2D 后点“自动”回 chase（`replay_smoke2`/`replay_auto`/`replay_end` 预期已改）。② 3D 避鸟层 `birdOpsGroup`：**必须用 `birdMotion.at(t)` 的真实视觉位置**（raven 有绕飞 + 7.5 m 悬停轨道），不能用 `birdsAt` 常速预测，否则 tether/halo/距离与模型错位（曾显示 17.7 m、实际 8.4 m）；轨道/最近点/悬停标签/连线/光环/`飞鸟 #N` 标签全部用视觉轨迹；最近点 pin、`最近 X m` 标签、地面热点只给当前目标，悬停环/标签只显示 `t∈[t0-6,t1+3]`，否则 3 个 hover 与多鸟标签堆叠。③ 自动避鸟跟拍：hover 或最近鸟 <30 m 时切 side-on 机位（drone↔bird 中点、垂直于机对 bearing、R=27–56 m、FOV 46），对 drone+bird+midpoint 做地形通视；`watchAng` 滞回防侧翻；相机速度限制（watch 32 m/s、普通 90 m/s）+ 阻尼；`watchId` 滞回 38 m；takeoff/landing/xray/手动视角不启用。④ 标签缩放 `replayClose` 必须是 `replay.active`（不只 xray），否则飞行回放的新标签保持世界尺寸（200 px+）。⑤ HUD `replay-bird-alert`（`悬停让行 N s · 飞鸟 #N X.X m` / `飞鸟 #N 接近`，<12 m 变红）由同一帧视觉鸟距驱动；tour 隐藏；窄屏下移。⑥ 飞行回放显示完整行为色航线：隐藏 tube mesh、保留 LineSegments；`applyXrayVisibility` 里 mesh 条件 `!replay.active`；startReplay 设 `pathGroup.visible=true` 并调用 `applyXrayVisibility()`。⑦ `TopDownView` 自动 fit path/trees/buildings/nfz/start/goal/current/birds，不再按 400 m 全局范围把关卡内容缩到角落。⑧ 回归：`bird_smoke` 16/16；`playback.test` 11/11（cue 断言更新）；`replay_smoke2`（自动 hover 仍 chase、手动俯视/剖面、自动回 3D）、`replay_auto`、`replay_end` 预期已更新；fix/plan/ux/resp/cache 全复跑。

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
- **回放 Demo（v4.3）**：`frontend/src/replay/playback.js` 纯函数从 `timeline / decision.segments / dynamic.hover_log / birds` 推导 `buildPlayback / sampleAt / behaviorAt / phaseAt / buildCues / cueAt / birdsAt`（v4.3 7 个 Node 测试；v4.8 扩到 11 个并新增 `sampleFlightAt` 与真实悬停窗口；飞鸟显示改为 `birdMotion.js` 视觉航迹）；成功后自动进入专注回放（失败/恢复不自动播），程序化四旋翼 + 起降/悬停/降落（v4.8 升级高细节机 + 姿态/云台/扬尘/风摆）、后上方 chase + 3 s 尾迹、迷你俯视地图；自动导演：起飞 top → chase → 悬停 top → 中段 profile → 降落 chase（短段合并/悬停避让；v4.8 覆盖层淡入淡出）；底部控制条播放/暂停、拖动、0.5×/1×/2×、自动/手动 3D·俯视·剖面、退出；回放中 `data-replay-state/view/auto` 可机读；`?replay=0`、`?t=&play=0`、`?rview=` 确定性参数；`?view=top` 保持旧静态
- 待办：通信/GNSS 遮挡（可选）、更强的飞鸟运动预测（当前匀速 + 裕度）、真实返航航迹模拟（当前 RTH 仅为决策/展示标签）
- **树木建模（v4.4）**：`src/three/conifer.js` 程序化 3D 针叶林替代稀疏全树卡片；4 变体（不同冠幅/锥度/层数）× 每棵随机 yaw/微倾/宽高/绿色 tint；260 棵 = 1 树干 + 4×2 变体/内芯 InstancedMesh；`scripts/make_tree_assets.py` 生成 bough_a/b/c 与 bark；叶卡 alphaTest + customDepthMaterial 阴影（v4.5 加 alphaToCoverage，纹理 1024×512 / 树皮 512×1024）；v4.4 实测 57 fps；截图 `replay_climb.png` / `replay_chase.png` / `replay_landing.png` 已更新
- **规划过程 + 场景画质（v4.5）**：2.5D/HOVER/RETURN 只要规划成功且有 search 也播规划过程，结束后回静态；后端搜索树 `trace`（3D ≤600 / 2.5D ≤800 / 感知合并）+ `expanded/open_peak`；`src/three/planTrace.js` 做搜索树/扩展波/当前头/回溯线/平滑揭晓，HUD 阶段 `搜索→回溯→平滑→回放`，默认约 7.7 s 后自动进回放，可“跳过”，`?planning=0` 直进回放；`data-plan-state` 可机读。场景：`terrainSurface.js`（299² 网格 + 1024² 草/岩/雪反照率 + 512² bump）、`buildings.js`（木屋/石塔/谷仓 + 暖光窗 + 雪顶）、`birds.js`（扇翼鸟）、NFZ 全息筒 + 地面双环、散石 44 块、`sky.js` 全景天空；渲染 1.5× 内部分辨率 + 2048 PCF 缓存阴影 + alphaToCoverage，回放约 35–45 fps；新增 `planning_search/backtrace/smooth.png`、`planning_search_25d.png` 与更新 `console_check` 等实拍
- **明亮主题（v4.6）**：整站由深色监控风改为高山白昼明亮配色（浅蓝灰渐变底 + 白色面板/卡片 + 青绿 `#0b9b93` 主色 + 深灰正文）；顶栏半透明白玻璃；规划/回放 HUD、控制条、跳过/退出按钮改白色玻璃 + 深色字；`TopDownView`/`ProfileView`/`LabView` 画布改浅底；3D 地图标签改白色胶囊 + 深色字（sRGB + 同色描边）；自定义 range 浅轨 + 青绿拇指；全套截图已重拍（home/lab/console/fail/top/replay/planning），CDP smoke 与 27/19/7 项测试口径不变
- **本机缓存与状态恢复（v4.7）**：2D 实验室内存地图改为 `localStorage` 持久化（`uav.lab.map.v1`：walls/start/goal/mode/showF/speed + schema；刷新或 Home/Console 路由切换恢复，面板显示保存状态并新增“障碍格”统计）；随机障碍不再固定种子，改为 `crypto.getRandomValues` + 密度 13%–24% 随机 + 保留当前起终点 + BFS 校验可达（每点一次换一张）；未修改时 `beforeunload` 不 flush（`dirty` 标记），避免用内存态覆盖外部清空/损坏的缓存。控制台上次结果升级为 `uav.console.last.v3`（schema 3 + 结构校验 + 旧 `.v2` 清理 + 恢复时显示“本机缓存”徽标 + 非法/残缺/损坏缓存丢弃并重跑），历史 `uav.console.history.v2` 增加字段校验与 `savedAt`（修复重复 `time` 键），新增“清除本机缓存”；Home `/api/health` 改 `no-store` 并在 focus/visibility 时重查。`lab_check.png` 重拍；新增 CDP `cache_smoke` 31/31，原 planning/2D/auto/replay/end/FPS 烟测与构建、回放 7 tests 全部通过
- **写实回放与飞鸟防穿模（v4.8）**：回放从“线性插值 + 固定相机 + 方盒机 + 直线粉红大鸟”升级为：① `playback.js` 新增 `sampleFlightAt`（x/y/z 保形 PCHIP，解析速度/加速度/偏航角速度；`sampleAt` 线性口径与旧测试保留）、真实悬停窗口从最终 timeline 静止平台识别并与 `hover_log` 排序配对（默认实窗 33.2–39.2 / 45.18–51.18 / 76.19–82.19）；② 新 `three/quadrotor.js`（圆角碳纤机身/电机/双叶碳桨+模糊盘/云台/起落架/LED/GPS）与 `ConsoleView` 姿态：前飞加速低头、转向压坡度、起降收桨、悬停微动、3 s 尾迹、速度 FOV、弹簧跟拍/悬停环绕/低机位/树冠与地形避让、覆盖层 0.44 s 淡入淡出、回放隐藏 20 m 标尺/网格/坐标轴；③ `three/conifer.js` 轻量风摆（仅主材质、实例位置相位、2 次三角，深度材质不摆以免阴影 pass 掉帧）；④ 新 `three/dust.js` 起降扬尘；⑤ 新 `three/birds.js` 写实 4 变体（鵟/金雕/红隼/渡鸦，约 2 m 翼展、分层飞羽/深色翼尖/指状初级飞羽/扇尾/收腿/钩喙，内翼+外翼两段扇动、滑翔/扇翅交替、转向压坡度/爬升俯仰、尾羽稳定，单鸟约 9 mesh）；⑥ 新 `replay/birdMotion.js` 视觉航迹层：地形/树冠/建筑/无人机/鸟-鸟避让、悬停真实窗口内 7–9 m 侧掠、出场避开无人机去向与陡坡、空间网格+投影平滑+`verifyBirdMotion`；不改后端标称直线/风险/指标；⑦ `TopDownView` 用同一视觉航迹并画鸟-机连线+距离；⑧ 覆盖层显示时 3D 内部渲染降到 1.0× 且暂停阴影刷新，切回恢复 1.5×。验证：`playback` 11/11、`birdMotion` 10/10；真实 QA 7 场景（默认/开阔 60/2/20 鸟/seed20260101/seed20270101/低电/2.5D 开放）全 `ok=true`，默认地形 5.4m、树边距超硬要求 0.7m、无人机 7.30m、鸟-鸟 16m、悬停掠近 7.73m、maxV 9.0/maxA 21.6；CDP 规划 13/13、2.5D 6/6、交互 11/11（中段 seek 改 60s）、自动 6/6、结束 1/1、FPS 60.4（开场/顶视）/40.5（密林）/32–34（起飞跟拍）/40.5（降落，多次测量 ±3–5 波动）；`cache_smoke` 31/31 无页面报错；重拍 `replay_*` 并新增 `replay_hover_chase.png`/`replay_hover_raven.png`
- **演示关卡 / 算法复盘 X-Ray / 对比实验（v4.9）**：① 后端 5 个结构化关卡（pass/forest/village/birds/stress）：默认 3D 结果 COMPLETE 严格成功（pass 307m/10.27；forest 367m/10.49；village 486m/10.45；birds 368m/10.85+3 次真实悬停 18s）、stress 低电 RETURN/BATTERY（轨迹安全、电量不足）；`scenario` 请求返回 `scenario/params/direct/planner/local`；`scenario=None` 数值不变；后端 42 tests。② 前端左侧关卡 chips、场景 tips/地标、相机拉远到 ≥270m；顶部三模式 `真实飞行 / 算法复盘 X-Ray / 对比实验`；`data-mode/xray-state/compare-state/tour-state/scenario` 可机读。③ 新 `replay/explain.js`（直飞冲突/净空剖面/分段 why/真实悬停窗/事件/发现/30s 导览；26 tests）+ `three/xray.js`（等高线/地标/障碍轮廓与安全圈/净空场/安全走廊/净空悬停标注/搜索采样/鸟预测；近景回放自动隐藏走廊/场/标注/搜索/鸟预测/地标并按距离缩放标签）+ `components/{XrayPanel,ComparePanel,TourOverlay}.vue` + `TopDownView` padding；右侧复盘面板 why 卡/关键发现/事件/图层，底部回放事件条自动高亮当前事件，2D 俯视+剖面小窗常驻；30s 导览 7 步（前 3 步静态全景，之后 X-Ray 回放）。④ 对比模式同场景并行 3D A*/2.5D+APF/纯 APF + 消融因子（去飞鸟/去禁飞区/去风场/无起降）；纯 APF 5 关均 RETURN/NO_SOLUTION（部分回环 2.5–3.2 km，标“未到达+部分”，note 不计入可行对比）；2.5D 关卡 lookahead=2 可达；去飞鸟对照 3D 367.5m/66.2s/0 悬停。⑤ NFZ 弱化为低透明边界+地面环+距离淡出；直飞标签带净空（默认 0.19m/首冲突 5.93m/地形 -72.07m）；X-Ray 静态默认 free 场景为何卡为绕行段、birds 悬停回放按当前时间选段、stress 默认显示 RTH 失败卡。⑥ 验证：`explain` 26、`playback` 11、`birdMotion` 10、后端 42；`ux_smoke` 18/18；原 `plan` 13、`2.5D` 6、`replay` 11（`?t=31.5&play=0`）、`auto` 6、`end` 1、`cache` 31、FPS 32.2+ 全过；新截图 `xray_overview`、`replay_xray_hover`、`level_*`×5、`compare_planners`、`compare_ablation`、`xray_tour` 并重拍 console/replay 套图。
- ✅ v4.10 体验走查/降噪/响应式：左栏关卡 select+5 核心参数+折叠；右栏结论→KPI→tabs（为什么/事件/图层）→分段→指标→折叠动态/约束；X-Ray 默认「简洁」图层 + 算法/环境预设；去掉悬停 pin、鸟标签 <12m、隐藏基础搜索云；2D 双卡改单卡双 tab 可收起；对比表可收起；≤1279 全宽 3D+抽屉、≤900 隐藏小窗、≤480 手机布局；导览图层联动/路线步选绕行；`resp_smoke` 1024/1366/390 全过、`ux_smoke2` 20/20、旧 smoke/cache/FPS 复跑通过；新 `responsive_*` 截图与重拍 `console/xray/level/compare/tour`；详细版 PPT 深色遮罩后重生成
- ✅ v4.11 规划布局与镜头避山：规划接管时 `xray-on/compare-on` 让位、HUD/跳过/ComparePanel 全适配、隐藏 X-Ray 叠层并在回放/静态恢复；`sightLineClear` 16 点地形采样 + 侧摆/抬升选机位（开阔场景快速路径 camAz=0），forest 起点近峰 t=0.8/5/70 均 `sight=true`；近景 X-Ray 隐藏起终点 3.4m 信标，消除遮挡无人机的巨球；`fix_smoke` 21/21，旧回归全过；新截图 `planning_xray.png`、`responsive_390_planning.png`、`replay_forest_start.png`、`replay_forest_landing.png`
- ✅ v4.12 回放连贯性与避鸟可读性：自动导播全程 3D chase（不再切 2D 顶视/剖面），hover/近鸟时自动侧向跟拍同时框住无人机与飞鸟；新增 birdOps 避鸟层（真实视觉轨迹、最近点、悬停让行环、live tether、鸟光环/标签）；HUD 避鸟警报（悬停让行倒计时 + 实时距离，<12m 变红）；飞行回放显示行为色航线；TopDownView 自动适配关卡范围；`bird_smoke` 16/16、playback 11/11 与旧回归全过；新截图 `replay_bird_*.png`、`replay_bird_hover.png` 等
- 回放后续：真实 DEM/正射影像、机体进一步写实、关键事件慢放/暂停、视频导出、真实返航航迹；四旋翼/针叶树/建筑/飞鸟仍为程序化模型，近景枝片为 alpha 卡片，Demo 不做照片级渲染

## 当前阶段（2026-12）

- ✅ M0 骨架、M1 引擎（A*/3D/APF/决策/指标/benchmark）
- ✅ v4 现实层 + v4.1 控制台：现实约束、NFZ、感知滚动重规划、失效保护决策级、逐鸟/悬停时间线、3D 搜索采样、历史/导出/URL、布局重排
- ✅ v4.3 回放 Demo：单时间轴 + 四旋翼飞行/悬停/降落动画 + 飞鸟动画 + 自动导播（俯视/剖面/3D 跟随）+ 迷你地图 + 播放控制 + URL 冻结帧；11+6+1 项 CDP smoke 与 7 项回放单测通过
- ✅ v4.4 树木建模：程序化 3D 针叶树（4 变体实例化 + 针叶枝卡 + 树干/树皮 + 内芯）替代全树卡片；260 棵约 57 fps；旧 `tree_cards` 与旧探索脚本清理
- ⚠️ M2 数据库/Celery 未接；M4 动态只做悬停；**RTH 仅决策/展示标签（未模拟真实返航航迹）**；M5 实验未接界面
- ✅ v4.5 规划过程 + 场景/画质：搜索树 trace 回放（搜索→回溯→平滑→回放，可跳过）、高山地表纹理、三类村落建筑、扇翼飞鸟、全息 NFZ、全景天空、1.5× 渲染 + 2048 缓存阴影 + alpha-to-coverage；后端 19 tests、回放 7 tests、规划/2.5D/自动/交互/结束 CDP smoke 13+6+6+11+1 通过
- ✅ v4.6 明亮主题：整站浅色化（顶栏/面板/控制条/规划与回放 HUD/2D 画布/3D 标签/滑块/焦点态），所有截图重拍；功能与测试口径不变
- ✅ v4.7 本机缓存/状态恢复：Lab 地图持久化 + 随机障碍每次换新（BFS 可达）+ 障碍格/保存提示；Console 缓存 v3 校验/恢复徽标/清理旧 key + 清除本机缓存；History 字段校验 + `savedAt`；Home health `no-store` + 聚焦刷新；`cache_smoke` 31/31 与全部原烟测通过
- ✅ v4.8 写实回放/飞鸟防穿模：PCHIP 平滑飞行+真实悬停窗口；高细节四旋翼/姿态/相机/云台/桨盘/扬尘/风摆/覆盖层淡入；写实 4 变体鸟 + 扇翅/滑翔/压坡度；`birdMotion` 地形/树/建筑/无人机/鸟-鸟避障与 7–8m 悬停侧掠（7 场景全 ok）；2D 顶视鸟-机连线；`playback` 11 + `birdMotion` 10 tests；CDP 13+6+11+6+1+FPS 与 `cache_smoke` 31/31 通过；重拍 replay/console 截图
- ✅ v4.9 演示关卡/复盘 X-Ray/对比实验：后端 5 个结构化关卡 + 纯 APF/2.5D 同场景对比 + 消融覆盖 + 42 tests；`explain.js` 26 tests；X-Ray 图层/why 卡/事件轴/2D 小窗/30s 导览/对比表；`ux_smoke` 18/18 与全部旧 smoke/cache/FPS 通过；新 `level_*`/`xray_*`/`compare_*` 截图
- 📋 v4.13「质感与生命感」专项（材质细节/运动质感/画质成像/生命感）方案与提示词包已归档 `docs/realism_plan.md`（2026-12-30，**待拍板/未实施**）；范围只限前端表现层（不碰后端/算法/指标/真实地理），按 P0 性能底座 → P1 材质 → P2 运动生命感 → P3 成像/镜头 → P4 收尾推进；实施前先读该文档的通用约束与验收
- ⚠️ 规划过程为**采样回放**（600/800 点，扩展数按进度插值），非逐步真实耗时；2.5D 的 APF 逐帧力矢量尚未动画；建筑为贴合碰撞圆柱的视觉模型，不参与后端几何
- ❌ 待补：通信/GNSS 遮挡、真实返航航迹、密度 +50% 实验/50 次蒙特卡洛界面、DEM/正射影像、草地/灌木实例与后处理、30s 视频录屏（当前以导览+截图包替代，无 ffmpeg）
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