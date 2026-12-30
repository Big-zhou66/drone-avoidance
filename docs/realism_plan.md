# 「质感与生命感」专项方案与提示词包

> 低空无人机智能避障路径规划决策系统（山区环境仿真）· 毕业设计
> 文档状态：**规划稿 / 待实施**（2026-12-30 定稿入库，基于 `main` 的 `601224b` / v4.12）
> 范围：**材质细节、运动质感、画质成像、生命感**；不做真实地理/场景扩建/算法改动。
> 本文只描述方案与可直接复制的提示词，**不含代码改动**；实施按阶段进行。

---

## 0. 快速开工（懒人版）

1. 首次把本文的 **【通用约束】** + **【开工总控 · P0 性能底座】** 两段原文发给编码 Agent（或本项目的 Lead）。
2. 查看 P0 的实测数据/截图，确认后再发 P1/P2/P3 提示词；每阶段验收后再进入下一阶段。
3. 若时间只够 3–4 天：做 **P0 + P1 核心 + P2 核心**；P3 只开均衡档后处理与截图，不追电影档。
4. 若答辩按 2027-01-11：建议 **1 月 7 日前冻结代码**，之后只做截图/PPT/讲稿/演练。

---

## 1. 目标与非目标

### 1.1 目标（负责人要的“真实”）

- **材质细节**：地形 / 树 / 无人机 / 飞鸟近看有表面响应（法线、粗糙度、透光、高光、磨损、接触阴影），光照变化时表面“活”。
- **运动质感**：无人机有惯性、加减速、压坡转弯、风扰、起降缓冲、次级抖动；鸟会滑翔/振翅/盘旋/受惊；树草会随风动。
- **画质成像**：AO、软阴影、大气层次、克制 Bloom / 景深 / 运动模糊、调色、抗锯齿、**稳定高帧率**。
- **生命感**：持续微动（树/草/云影/尘）、行为、可选环境声。

### 1.2 非目标（明确不做）

- 真实 DEM / 航拍贴图 / 卫星影像 / 村落扩建 / 天气系统 / 新关卡 / 开放世界。
- 算法与避鸟等待策略改动、后端 / benchmark / 指标改动、强化学习。
- 重写全局 3D A*、把 X-Ray 做成照片级、运行时联网资源。

### 1.3 六条原则

1. **先性能，后画质**：先让追拍稳定在 55–60 FPS、帧时间无尖峰，再谈后处理；否则只是把“僵硬”换成“卡顿”。
2. **先近景主体，后全景**：无人机、近景树、飞鸟、悬停点、村落近景优先；远景靠雾/大气/LOD 藏拙。
3. **便宜的真实感优先**：材质响应、动画、次级运动、声音的性价比远高于满血后处理。
4. **写实与分析分离**：`真实飞行` 追求镜头与质感；`算法复盘 / 避鸟分析` 保留图解叠层；X-Ray 不做写实化。
5. **数据不动、可回退**：先只做前端表现层；后端时间线、悬停窗口、指标、X-Ray 事件对齐保持不变；必须影响数据时先停下来问。
6. **可测量、可降级**：质量档 + 性能指标 + 前后截图 + 回归测试；任何目标未达标如实报告。

---

## 2. 当前基线（2026-12-29 实测 / 代码事实）

> 测量环境：1600×1000 headless Edge、GPU、DPR=1。演示机不同，实施前需在目标机复测；下文的“目标 FPS”以同机相对提升 + 绝对值共同判断。

- **性能**：默认追拍 31–35 FPS；开场 / 2D 可到 60；密林追拍约 40；起飞约 30。birdOps 加入后默认追拍约 31.3、飞鸟关卡约 34.7。
- **渲染配置**：ACES 色调映射；太阳 DirectionalLight + HemisphereLight；Fog（720–1950）；单级 PCF 阴影（2048、560 m 范围），播放时每 90 ms 全场景重绘；MSAA；`renderBaseScale = min(2.4, max(DPR, 1.5))`（headless DPR=1 时实际 1.5×，即约 2400×1500 内部像素）；暂无 AO / 体积 / 景深 / 运动模糊 / 调色后处理。
- **地形**：程序化 200×200 栅格、`upsample=2`（约 400² 网格）；`terrainSurface.js` 生成 albedo + bump 贴图；地形 `castShadow=true`。
- **植被**：`conifer.js` 程序化针叶树（4 变体 InstancedMesh：树干/树冠/枝卡）＋树皮/针叶贴图；树加载有重试/降级；260 棵；alpha 树冠 overdraw 较重。
- **四旋翼**：`quadrotor.js` 程序化高细节（碳纤机身、桨盘模糊、云台、起落架、LED）；姿态 yaw/pitch/roll + 阻尼、桨盘、扬尘。
- **飞鸟**：`birds.js` 程序化 4 变体（鹰/金雕/红隼/渡鸦，分层飞羽、扇翅/滑翔/压坡）；`birdMotion.js` 视觉航迹（地形/树/建筑/无人机/鸟-鸟避让 + 7.5 m 悬停轨道）；回放中避鸟层/告警用视觉位置。
- **回放**：连续 3D 自动导播（`buildCues` 单一 chase）；手动俯视/剖面；避鸟跟拍；birdOps（轨迹/最近点/悬停环/连线/光环/标签）；HUD 避鸟告警；行为色航线。
- **已具备**：X-Ray / 对比 / 30 s 导览 / 规划接管 / 响应式抽屉 / Lab 自适应；后端 42 tests，前端单测 explain 26 / playback 11 / birdMotion 10。
- **算法现状（不在本专项改动范围）**：静态 3D A* 决定路径；飞鸟动态层 = 预测拦截 → 提前约 10 个航迹点（约 4 s）插入固定 6 s 悬停；无空间机动、无在线滚动重规划。

**已知短板（“僵硬 / 假 / 没活过来”的来源）**

1. 材质响应弱：地形只有 albedo+bump、近景树/岩石纹理细节不足、无人机材质偏塑料、鸟羽毛单一；没有 AO/软阴影/体积/调色。
2. 运动像轨道：悬停进出缺少减速—悬停—加速的完整过程；姿态缺少风扰/惯性/次级运动；起降偏线性；镜头缺少“镜头感”。
3. 鸟像“会摆翼的模型”：缺少滑翔/收翼/压坡/受惊等行为；个体差异小。
4. 场景“静止”：树草不动、云影不动、尘只在起降出现、没有环境声。
5. 帧率与帧时间：31–35 FPS 且阴影每 90 ms 产生规律尖峰；高 DPI 屏更慢；这是“丝滑”的硬伤。

---

## 3. 阶段与交付

| 阶段 | 主题 | 核心内容 | 验收 | 预估 |
|---|---|---|---|---|
| **P0** | 性能底座 | 性能仪表、画质档、DPR/动态分辨率、阴影分层、树/地形 LOD、按需渲染、节流 | 追拍 FPS 与 p95 帧时间显著改善，画面不退化，功能回归通过 | 1–2 天 |
| **P1** | 材质写实 | 地形法线/粗糙/AO/细节；树皮/叶/透光/风摆/变体；无人机材质与细节；飞鸟羽毛/翼形；岩石/屋顶轻改 | 近景不再“纸片/塑料”；无闪烁/LOD 跳变；性能在预算内 | 1–2 天 |
| **P2** | 运动与生命感 | 运动审计→悬停/起降/姿态/风扰/次级运动；相机惯性；鸟行为状态机；树草云尘微动；环境声；分析叠层开关 | 悬停进出无急停急起；鸟像活的；10 秒片段盲看更像实拍 | 2–3 天 |
| **P3** | 成像与镜头 | 后处理链（AO/软阴影/雾/Bloom/SMAA/轻景深/轻运动模糊/调色）、电影档、镜头语言、截图/PPT | 电影档 30–40 FPS、均衡 45–55+；观感明显提升 | 1–2 天 |
| **P4** | 收尾验收 | 全量回归、性能矩阵、前后对比图、README/SKILL、答辩 PPT/PDF、提交推送 | 全部通过、文档同步、工作区干净 | 0.5–1 天 |

### 3.1 质量档与体验开关（建议默认值，待拍板）

| 档 | 渲染/分辨率 | 阴影 | 后处理 | 目标 FPS（1600×1000） |
|---|---|---|---|---|
| 流畅 `performance` | DPR ≤1.0，动态分辨率下限 0.7 | 静态缓存 + 动态小阴影 | AO 关、SMAA/轻 Bloom、无景深/运动模糊 | ≥55–60 |
| 均衡 `balanced`（默认/auto） | DPR ≤1.15–1.25 + 动态分辨率 | 静态低频 + 动态接触/跟随阴影 | 半分辨率 AO、轻 Bloom、SMAA、调色、无/极轻景深 | ≥45–55（尽量 60） |
| 电影 `cinema` | DPR ≤1.25–1.5 | 同上更高质量 | AO + Bloom + 轻景深 + 轻运动模糊 + 颗粒/暗角/调色 | ≥30–40 |

- URL：`?quality=performance|balanced|cinema|auto`；小型不抢眼的选择器；localStorage 记忆；`auto` 按设备/DPR/帧率选择。
- **X-Ray / 对比 / 2D 俯视剖面自动关闭电影后处理**，保持图解清晰。
- 叠层：`?layers=full|clean`；`full` 默认保持当前避鸟可视化可见；`clean` 只保留轻告警，供“纯画面/电影/截图”；X-Ray 永远完整分析。
- 环境声：默认关，首次交互后可开，记忆选择；不引入外部音频文件。
- 默认档建议 `balanced`；`cinema` 用于截图/答辩/展示；`performance` 用于低配机/移动端自动降级。

### 3.2 工作包细项（实施范围）

**P0 性能底座**
- 性能仪表：`window.__uavPerf({reset:true})` → 平均 FPS、帧时间 p50/p95/max、最差 1%、`renderer.info` 的 calls/triangles/points、像素比/实际渲染分辨率、阴影重绘次数、当前画质档/视角/状态；`?perf=1` 轻量角标（默认关闭，不进截图/测试）；可重复 CDP 性能冒烟脚本（Edge 路径可配置）。
- 画质档框架：定义各档配置结构与切换逻辑；默认 `auto→balanced`；X-Ray/2D 自动降级。
- 分辨率：默认上限 DPR ≤1.15–1.25；动态分辨率 0.7–1.25（目标帧时间 16.6–20 ms，带滞回防抖）；验证 MSAA/SMAA 取舍；高 DPI 收益实测。
- 阴影：量化阴影 pass；静态场景（地形/树/建筑）阴影缓存/低频更新，动态（无人机/鸟/尘）用小阴影/接触阴影或跟随阴影；评估地形 `castShadow` 关闭 + 预烘焙/顶点 AO；消除 90 ms 周期尖峰；近景观感不降。
- 树/地形 LOD：远处简化/impostor，近处保留细节；减少 alpha overdraw 与阴影 casters；地形网格/upsample 评估；距离裁剪；监控 LOD 跳变。
- 按需渲染：暂停/静态、2D 覆盖时停止全速渲染被遮 3D；控制/调试状态仍正确；播放不受影响。
- 节流与清理：birdOps/tether/halo/标签/NFZ 淡入淡出 15–30 Hz；消除每帧临时对象/材质 `setHex` 等小开销；避免长任务。

**P1 材质写实**
- 地形：更高分辨率/细节层、`normalMap`、`roughnessMap`、AO/cavity、草/土/碎石/岩/雪过渡与色差；陡坡/崖壁层理（坡度混合或 triplanar）；各向异性、mip、无接缝/闪烁；地形高度与关卡布局不变。
- 树：树皮法线/粗糙度；针叶/阔叶透光与高光；alpha 边缘质量（无黑/白边）；颜色/尺度/朝向/形态变体；风摆顶点着色器（多频、每实例相位、远景衰减）；LOD/远景简化；阴影投射策略；保留树加载重试/绿层级 fallback；不回归“锥树/纸片树”。
- 无人机：碳纤编织法线/粗糙度、磨砂金属、橡胶、玻璃/镜头镀膜、桨叶半透明+动态模糊盘+桨尖、LED 自发光、云台/图传天线/起落架/减震球/电池细节；接触阴影；导出动画部件引用供 P2；控制 draw calls。
- 飞鸟：羽毛/翼面材质（albedo/normal/roughness/透光）、分离初级飞羽/尾羽/头喙/眼；1–2 物种与体型/羽色差异；与 `birdMotion`/birdOps/事件对齐；有阴影；不穿模、比例合理；4 只鸟开销可忽略。
- 岩石/建筑轻改：岩石法线/粗糙/AO/色差；屋顶/木/石/玻璃材质响应；不扩建村落、不加道路/道具。
- 资产策略：优先本地 CC0 PBR/模型（注明许可、控制体积）；AI 贴图必须无缝、无烘焙光照、无文字/水印，并派生法线/粗糙度；不运行时联网；替换前验证加载/兜底/性能。

**P2 运动与生命感**
- 运动审计：用 playback 采样检查起飞、悬停进/出、转弯、下降、落地的速度/加速度/加加速度与姿态角速度连续性；报告突变点。
- 前端表现层缓动：在不改变 hover 窗口、事件时间、X-Ray 位置对齐的前提下做视觉缓动；若必须改后端/时间线/指标，先停下给方案与影响评估。
- 无人机：加减速俯仰、协调转弯压坡、风扰（低频阵风 + 高频微抖，悬停/低速更明显）、旋翼转速/推力滞后、桨盘模糊响应、云台/相机稳定与惯性、起落架/天线/机身次级运动、起飞 spool-up/离地/拉平 flare/触地缓冲与尘土。
- 相机：保留地形避障 + 避鸟跟拍 + 速度限制；加轻微惯性/手持风感/镜头呼吸/构图变化；晃动克制；保持自动连续 3D 与手动 2D。
- 飞鸟：行为状态机（接近—盘旋/滑翔—让行—离开；振翅/滑翔/收翼/倾斜转弯/受惊加速）；每只鸟相位/频率/振幅/物种差异；翼尖/尾羽/头部细节；与 `birdMotion`/避鸟窗口对齐；远处鸟影/声只做氛围，不混入算法冲突鸟。
- 环境生命：树冠/草/灌木风摆；云/云影缓慢漂移；尘/飞絮/薄雾微动；起降/悬停桨洗尘；可选远空鸟影；不做新场景/天气系统。
- 环境声（可选开关，默认关）：WebAudio 程序化风声、桨声（随转速/速度/悬停）、鸟鸣/振翅/惊飞、触地声；首次交互后启用；静音记忆；支持 reduced-motion；不引外部音频。
- 分层：新增 `layers=full|clean`（或“分析叠层”开关）；`full` 默认保持当前避鸟可视化；`clean` 只保留轻告警；X-Ray 永远完整。

**P3 成像与镜头**
- 后处理（仅 3D 飞行/回放；X-Ray/2D 保持清晰）：EffectComposer/Pass 方案；半分辨率 GTAO/SSAO + 降噪、克制 Bloom、SMAA/FXAA（植被 alpha 兼容）、轻景深（对焦主体）、低强度运动模糊（仅相机摇镜/快速掠过，可仅 cinema）、调色/grade（自然亮色 + cinema 温和电影调）、锐化/曝光校准；HUD/标签不被糊/发光污染。
- 画质档落地：pass/分辨率/阴影/DoF/MB/颗粒/暗角映射；默认 auto→balanced；cinema ≥30–40 FPS；X-Ray/2D 自动降级。
- 镜头语言：2–3 处关键镜头（开场建立、悬停让行、落地）低机位/景深/轻手持/推拉；保持避鸟跟拍与地形安全；避免过晃/突然变焦。
- 光照/氛围微调（不做天气系统/真实地理）：太阳角度/色温、环境光比例、雾色/空气透视、云层/云影、高光动态范围。
- 截图/答辩：balanced 与 cinema 各一套截图；重建 5 页版/详细版 PPT 与 PDF；更新 README/SKILL。

**P4 收尾**
- 全量回归（单测/构建/后端 42/smoke/响应式/性能矩阵）；验收报告；README v4.13 + SKILL + skill 镜像；PPT/PDF；commit/push；最终简报与演示脚本。

### 3.3 验收清单

**视觉**
1. 树：近景树皮/针叶细节与透光，风摆可见；无纸片边/塑料感；无重复克隆；LOD 无明显跳变。
2. 无人机：碳纤/金属/玻璃/桨盘材质可辨；起飞桨加速、悬停微动、转弯压坡、落地拉平/压缩；无急停急起、无贴轨感。
3. 鸟：振翅/滑翔/收翼/倾斜分明，动线自然；不穿模；有阴影；与避鸟事件对齐。
4. 地面：光照变化有粗糙度/法线响应；岩石有层理；草地不死板；无大面积均匀色块。
5. 画面：AO/软阴影/大气/调色统一；无锯齿、闪烁、过锐、过曝、DOF 糊主体。
6. 生命感：树/草/云影/尘持续微动；可选声音；10 秒片段 3–5 人盲看“像实拍”比例明显提高。

**性能**
- 各状态（开场、密林追拍、悬停避鸟、落地）记录：平均 FPS、p50/p95/最差帧、draw calls、三角数、像素比、阴影重绘次数。
- 目标：performance ≥55–60；balanced ≥45–55（尽量 60）；cinema ≥30–40；p95 尽量 ≤20–25 ms；无规律性 90 ms 尖峰。
- 既有单测、构建、关键 smoke、响应式、X-Ray/对比/导览/Lab 不回归。

---

## 4. 提示词包

> 用法：每次把 **【通用约束】** 贴在最前，再贴对应阶段提示词。建议一次只做一个阶段，验收后再继续。首次直接发「开工总控（含 P0）」。

### 4.1 【通用约束】（每次必贴）

```text
【项目】C:\Users\zhou.yubing\Desktop\drone-avoidance（低空无人机智能避障路径规划决策系统，毕设演示；Vue3 + Vite + Three.js r187 前端，FastAPI 后端）。
【当前版本】v4.12：连续 3D 自动导播（buildCues 单条 chase）、birdOps 避鸟层（真实轨迹/最近点/悬停环/连线/光环/标签）、HUD 避鸟告警、地形+避鸟跟拍、规划接管、X-Ray/对比/30s 导览、响应式抽屉、Lab 自适应；后端 42 tests；前端单测 explain 26 / playback 11 / birdMotion 10；1600×1000 headless 追拍 31–35 FPS（开场/2D 可到 60）。
【本次主题】“质感与生命感”专项：材质细节、运动质感、画质成像、生命感。不是真实地理写实。
【硬约束】
1. 只改前端表现层（frontend/src/**）；不改 backend/app/**、benchmark、scenarios、API 字段与指标；不改 bird resolve_birds/悬停等待算法；不改回放时间线、hover 窗口、事件与 X-Ray 数据的对齐；若某视觉效果必须改后端/指标，先停下来说明方案并问我。
2. 不新增关卡；不做真实 DEM/航拍/卫星影像/村落扩建/天气系统/开放世界；不引入运行时联网资源；不把 X-Ray、对比、2D 分析视图做成照片级。
3. 不破坏现有行为与契约：连续 3D 导播、birdOps 可见性与告警、地形/避鸟跟拍、规划接管、X-Ray tabs/导览/对比、响应式（1024/390）、Lab 自适应、缓存与 URL 参数（scenario/mode/t/play/rview/replay/planning/quality/layers 等）、默认场景/指标不变。
4. 新 npm 依赖、大型外部资产、后端字段、数据口径变化必须先征求我同意；如引入 CC0 资产，必须本地化、注明来源/许可、控制体积，并保留树加载重试/失败兜底。
5. 工作方法：先读 README v4.10–v4.12、docs/agent/uav-avoidance/SKILL.md、ConsoleView.vue 与 three/*.js、replay/*.js；先测量基线再改；改动分模块、可回退；每步构建并跑相关单测/冒烟；报告必须给实测数字与前后对比，不许编造；未达标如实说明与备选。
6. 质量档与性能目标：quality = performance / balanced（默认 auto 选 balanced）/ cinema；URL 可指定并持久化；1600×1000 下目标：performance ≥55–60 FPS、balanced ≥45–55（尽量 60）、cinema ≥30–40；p95 帧时间尽量 ≤20–25ms；不得把画质档做成“只有降分辨率”。
7. 默认保持亮色 UI 与当前视觉身份；电影调色/景深/运动模糊只在 3D 飞行/回放生效，X-Ray/2D 保持清晰；保留 `?perf=1` 轻量性能叠层（默认关闭，不进截图/测试）。
【交付习惯】改动说明 + 文件清单 + 前后实测 + 截图/截图路径 + 测试结果 + 风险/未完成项；阶段完成后 commit 并 push（若我另行说不要 push 则遵守）；同步 README/SKILL/必要 PPT。
```

### 4.2 【开工总控提示词 · 含 Phase 0 性能底座】（首次直接发这段）

```text
你是我这个毕设项目的渲染/Three.js 视觉工程师 + 产品意识很强的实现者。请先遵守前面的【通用约束】。
本次只做 Phase 0「性能底座」，不要顺手做材质/后处理/动画（可以留接口）。

【目标】在 1600×1000 下把最卡的追拍/密林/悬停场景明显提帧、消掉规律性帧时间尖峰，建立可重复的测量与画质档，为后续材质与后处理留预算。
【基线】当前 renderBaseScale=1.5–2.4（headless DPR=1 → 1.5×）、MSAA、PCF 阴影 2048/560m 且播放时每 90ms 全场景重绘、地形约 400² 网格 castShadow、树实例化 alpha 树冠、无后处理；实测默认追拍 31–35 FPS、bird hover 约 35、开场 60、起飞约 30。

【任务】
1) 性能仪表：实现 `window.__uavPerf({reset:true})`（或等价）返回：平均 FPS、帧时间 p50/p95/max、最差 1% 帧、renderer.info 的 calls/triangles/points、像素比与实际渲染分辨率、统计窗口内阴影重绘次数、当前画质档/视角/状态；提供 `?perf=1` 轻量角标（默认关闭，不进截图）；增加可重复的性能冒烟脚本（Node CDP + Edge，路径可配置，不要硬编码只在我机器能跑；写到 README 的使用说明）。
2) 画质档：实现 quality = performance / balanced / cinema / auto（URL + 小型不抢眼的选择器 + localStorage；默认 auto→balanced；X-Ray/2D 分析视图自动降级/关闭电影级特效）；先在 Phase 0 定义配置结构（阴影、DPR/分辨率、后处理开关、LOD 等），后续阶段往里填。
3) 分辨率：默认上限 DPR≤1.15–1.25；动态分辨率（如 0.7–1.25 区间、按帧时间目标 16.6–20ms 调、滞回防抖）；验证与 MSAA/SMAA 的取舍；高 DPI 屏上的收益要实测。
4) 阴影：先量化阴影 pass 成本；把静态场景（地形/树/建筑）阴影与动态（无人机/鸟/尘土）分开或至少大幅降低全场景重绘频率；评估地形 castShadow 关闭+预烘焙/顶点 AO 的可行性；shadow frustum 可跟随无人机/相机以提升近景精度；目标消除 90ms 帧尖峰，并保持近景影子观感不降（必要时用接触/Blob Shadow 补）。
5) 树/地形 LOD：保持实例化；远处树简化/合并/impostor，近处保留细节；减少 alpha overdraw 与阴影 casters；地形网格/upsample 适应性评估；加距离裁剪；记录 draw calls 与三角数变化；检查 LOD 跳变。
6) 按需渲染：暂停/静态、以及 2D 俯视/剖面覆盖时，不再全速渲染被遮盖的 3D；保持控制/调试状态正确；播放时不受影响；避免破坏截图/测试。
7) 节流与清理：birdOps/tether/halo/标签/NFZ 淡入淡出等按 15–30 Hz 更新（保持视觉连续与告警距离准确）；消除每帧临时对象/材质 setHex 等小开销；避免长任务。
8) 报告：before/after 各状态 FPS、p50/p95/max、draw calls、三角数、像素比、阴影重绘；说明剩余瓶颈、为什么、下一步预算；给出质量档默认值建议。

【验收】1600×1000：performance 追拍 ≥55–60 FPS；balanced ≥45–55；p95 明显改善且无周期性尖峰；画面观感（balanced）无明显退化；现有单测/构建/关键回放与响应式 smoke 全通过；`?perf=1` 不进默认截图；X-Ray/导览/对比/规划接管不回归。
【交付】分模块代码、性能脚本、前后数据表与截图、README 小节、commit/push；如无法达标，给出数字、原因与选项。完成后停下来向我汇报，不要自动进入 Phase 1。
```

### 4.3 【Phase 1 提示词 · 材质细节】

```text
遵守最前面的【通用约束】。本次只做 Phase 1「材质细节写实」，不做运动缓动/后处理/鸟行为大改（可留接口/参数）。

【目标】解决“纸片/塑料/平”的观感：地形、树、无人机、飞鸟、岩石/屋顶在近景下对光有反应、有细节、有差异，且不影响性能档预算。

【任务】
1) 地形（three/terrainSurface.js + ConsoleView 材质）：升级程序贴图（更高分辨率/细节层、法线 normalMap、roughnessMap、AO/cavity、草地/裸土/碎石/岩石/雪的过渡与色差）；悬崖/陡坡层理与裂隙（可 triplanar/坡度混合）；纹理各向异性、mip、避免接缝/闪烁/重复；保持 400m 关卡布局与地形高度/指标不变。对比 1–2 张近景特写。
2) 树（现有实例化针叶树 + 树皮/针叶贴图）：树皮法线/粗糙度、针叶/阔叶透光与高光、alpha 边缘质量（避免黑边/白边）、颜色/尺度/朝向/形态变体、风摆顶点着色器（多频、每实例相位、远景衰减）、LOD/远景简化、阴影投射策略（与 P0 配合）；保留树加载重试/失败兜底与绿层级 fallback；检查不再有“锥树/纸片树”回归。
3) 无人机（three/quadrotor.js）：碳纤编织法线/粗糙度、磨砂金属、橡胶、玻璃/镜头镀膜、桨叶半透明+动态模糊盘+桨尖、LED 自发光、云台/图传天线/起落架/减震球/电池细节；接触阴影；材质不塑料、不玩具；导出动画所需部件引用（gimbal/prop/gear/antenna 等，供 Phase 2 用）；控制 draw calls。
4) 飞鸟（three/birds.js）：羽毛/翼面材质（albedo/normal/roughness/透光）、分离的初级飞羽/尾羽/头喙/眼；1–2 种物种与体型/羽色差异；保持与 birdMotion 位置、birdOps 轨迹、避鸟事件对齐；有阴影；不要造成穿模/过大/过小；性能控制在 4 只鸟可忽略。
5) 岩石/建筑轻改（不做新道具）：岩石法线/粗糙/AO/色差；屋顶/木/石/玻璃材质响应；近景不发光塑料；不扩建村落、不加道路/道具。
6) 资产策略：优先本地 CC0 PBR/模型（注明许可、控制体积）；AI 生成贴图需无缝、无烘焙光照、无文字/水印，并派生法线/粗糙度；不要运行时联网；树/鸟模型替换前先验证加载/兜底/性能。
7) 报告：材质改动前后特写截图（同机位/同光照）、draw calls/三角数/贴图体积、各状态 FPS 对比（balanced/performance）；给出下一步（运动/后处理）预算。

【验收】近景无人机/树/鸟/地面在 balanced 档无纸片/塑料感；无闪烁/明显接缝/LOD 跳变；α 边缘正常；FPS 在 P0 预算内；现有单测/构建/smoke/响应式不回归；X-Ray 分析不受影响。
【交付】代码、截图、指标、README/SKILL 更新、commit/push；完成后停下汇报，不自动进入 Phase 2。
```

### 4.4 【Phase 2 提示词 · 运动与生命感】

```text
遵守最前面的【通用约束】。本次只做 Phase 2「运动质感 + 生命感」，不重做 P1 材质、不做 P3 重型后处理。

【目标】让画面“活过来”：无人机飞得丝滑有重量、鸟像真的在飞、树草云尘在呼吸、镜头有镜头感；不改变后端时间线/悬停窗口/事件/指标。

【任务】
1) 运动审计（先做）：用现有 playback 采样/导出曲线，检查起飞、悬停进入/退出、转弯、下降、落地各阶段的速度/加速度/加加速度连续性与姿态角速度；报告突变点。先在前端表现层做视觉缓动（不改变 hover 窗口、事件时间、X-Ray 位置对齐）；若必须改后端/时间线/指标才能解决，先停下给我方案与影响评估，不擅自改。
2) 无人机运动：加减速俯仰、协调转弯压坡（由侧向加速度/转向率）、风扰（低频阵风+高频微抖，悬停/低速更明显）、旋翼转速/推力滞后、桨盘模糊响应、云台/相机稳定与惯性、起落架/天线/机身的次级运动、起降 spool-up/离地/拉平 flare/触地缓冲与尘土；去掉“磁悬浮/贴轨”感。
3) 相机：在现有地形避障+避鸟跟拍+速度限制基础上加轻微惯性/手持风感/镜头呼吸、构图变化；控制晃动幅度不要晕；保持自动导播连续 3D、手动俯视/剖面；不破坏回放 smoke 与截图流程。
4) 飞鸟：行为状态机（接近—盘旋/滑翔—让行—离开；振翅/滑翔/收翼/倾斜转弯/受惊加速）、每只鸟相位/频率/振幅/物种差异、翼尖/尾羽/头部细节动画；与 birdMotion 轨迹、避鸟窗口、birdOps 对齐；不穿模、不穿地、不无故聚集；远处鸟影/声可做氛围（不要混入算法冲突鸟）。
5) 环境生命（小成本）：树冠/草/灌木风摆（多频/阵风、胶片感）；云/云影缓慢漂移；尘/飞絮/薄雾微动；起降/悬停桨洗尘；可选远处飞鸟剪影；不做新场景/天气系统。
6) 环境声（可选开关，默认关）：WebAudio 程序化风声、桨声（随转速/速度/悬停）、鸟鸣/振翅/惊飞、触地声；首次交互后启用；可静音并记忆；支持 reduced-motion；不引入外部音频文件或注明 CC0。
7) 写实/分析分层：新增 `layers=full|clean`（或“分析叠层”开关），full 默认保持现有避鸟可视化可见；clean 仅保留轻告警；X-Ray 永远完整；用于纯画面/电影截图。
8) 报告：运动曲线前后（速度/加速度/加加速度峰值）、10 秒片段/多张关键帧截图、鸟行为与树摆可见性、FPS（balanced/performance）、已解决/未解决清单。

【验收】悬停进出无急停急起；起降自然；转弯有压坡、悬停有微动、鸟有滑翔/振翅/倾斜；树草云尘持续微动；无穿模/悬停抖动过度/镜头晕眩；连续 3D 与避鸟跟拍不回归；单测/回放/响应式 smoke 通过（如断言因动画调整需同步更新并说明）。
【交付】代码、参数开关、前后对比、测试、README/SKILL、commit/push；完成后停下汇报，不自动进入 Phase 3。
```

### 4.5 【Phase 3 提示词 · 成像 / 画质档 / 镜头】

```text
遵守最前面的【通用约束】。本次只做 Phase 3「成像质量 + 电影档 + 镜头语言」，不再改材质/动画核心（可微调参数）。

【目标】把 P0–P2 的成果“拍出来像实拍”：后处理、光照/调色、景深/运动模糊、镜头语言与质量档；同时守住帧率。

【任务】
1) 后处理链（仅 3D 飞行/回放；X-Ray/2D/对比保持清晰）：EffectComposer/Pass 方案；半分辨率 GTAO/SSAO + 降噪、克制 Bloom（LED/高光/太阳）、SMAA/FXAA（植被 alpha 兼容）、轻景深（对焦无人机/鸟，背景柔化，不糊主体）、低强度运动模糊（仅相机摇镜/快速掠过，避免伪影；可设仅 cinema 档）、调色/grade（自然亮色为主 + cinema 温和电影调：对比/冷暖/饱和/暗角/细颗粒）、锐化/曝光校准；注意标签/告警 HUD 不被后处理糊掉/发光污染（可在后期链外或单独层）。
2) 画质档落地：performance / balanced / cinema / auto；映射各 pass、分辨率、阴影、DoF/MB、颗粒/暗角；默认 auto→balanced；电影档用于截图/答辩但需 ≥30–40 FPS；X-Ray/2D 自动降级；保留 `?quality=` 与持久化；`?perf=1` 可核对。
3) 镜头语言：选择 2–3 处关键镜头微调（开场建立、悬停让行、落地），利用低机位/景深/轻手持/推拉；保持自动避鸟跟拍与地形安全；避免过度晃动、突然变焦；手动俯视/剖面仍可用。
4) 光照/氛围微调（不做天气系统/真实地理）：太阳角度/色温、环境光比例、雾色/空气透视、云层/云影、高光动态范围；让材质/动画的投入被看见。
5) 截图/答辩：重拍关键截图（balanced 与 cinema 各一套：默认、飞鸟接近/悬停/最近、密林追拍、落地、规划、X-Ray 不受影响）；重建 5 页版/详细版 PPT 与 PDF（按现有 defense_2027 脚本和流程）；更新 README/SKILL。
6) 报告：各档 FPS/p95/分辨率、后处理 pass 成本、前后截图、盲测/主观评价、已知伪影与开关。

【验收】cinema ≥30–40 FPS、balanced ≥45–55、performance ≥55–60（1600×1000，同机对比）；无过曝/糊主体/光晕污染 HUD/锯齿闪烁/焦距抽动；X-Ray/2D/响应式/导览/回放不回归；截图与 PPT 一致。
【交付】代码、质量档、截图套件、PPT/PDF、README/SKILL、commit/push；完成后停下汇报，不自动进入 Phase 4。
```

### 4.6 【Phase 4 提示词 · 验收 / 文档 / 冻结】

```text
进入收尾（Phase 4），不再加新视觉功能。遵守【通用约束】。

【任务】
1) 全量回归：前端单测（explain/playback/birdMotion 及新增）、构建、后端 42 tests、关键 smoke（回放/自动/规划/2.5D/fix/bird/resp/缓存/Lab）；性能矩阵（开场/密林追拍/悬停/落地 × performance/balanced/cinema）；响应式 1024/390/1366。
2) 验收报告：前后对照（指标+截图+主观盲测）；写明每档用途、已知限制、与算法/指标无关的确认、资产许可。
3) 文档：README 新增 v4.13「质感与生命感」章节（方案/改动/数据/截图/限制）；SKILL 增补踩坑（DPR/阴影/LOD/后处理/动画/音频/回归）；skill 镜像 SHA 校验。
4) 答辩材料：PPT/PDF 与最新截图一致；检查 5 页版/详细版/预览；必要时更新 docs/defense_2027/README。
5) Git：检查 diff/status，提交并 push（main 同步）；确保工作区干净。
6) 输出一份最终简报：做了什么、怎么验证、怎么演示（推荐路线/档位/快捷键/开关）、仍存在的不足与下一步。
【验收】所有测试与性能目标通过；无未提交改动；用户可一键复现截图/性能测量。
```

### 4.7 可选：资产生成提示词（AI 贴图/模型，按需用）

> 优先用 **CC0 PBR 套件/现成模型**（Poly Haven / ambientCG 等），AI 只补缺口。贴图要求：无缝、平光、无烘焙阴影、无文字/水印、可循环；法线/粗糙度由高度或独立生成；本地压缩（1K–2K，近景 hero 可 2K），运行时不得联网。

| 用途 | 英文提示词（出 albedo；normal/roughness 再派生或另出） |
|---|---|
| 高山草甸/碎石地表 | `seamless tileable 1024px photorealistic PBR albedo texture of high-alpine meadow grass with fine blades, small patches of bare soil and gravel, natural muted greens and straw tones, neutral flat overcast lighting, no shadows, no directional light, no flowers, no text, no watermark, top-down orthographic, crisp micro detail` |
| 崖壁岩石层理 | `seamless tileable 1024px photorealistic PBR albedo texture of alpine cliff rock, layered strata, fractures, lichen and dark crevices, cool grey-brown palette, neutral flat lighting, no baked shadows, no text, no watermark, high-frequency detail, tileable edges` |
| 针叶树皮 | `seamless tileable 1024px photorealistic PBR albedo texture of spruce bark, vertical plates and deep fissures, dark brown-grey, subtle moss, neutral flat lighting, no shadows, no text, no watermark, tileable` |
| 针叶/阔叶簇（α 卡） | 建议用 CC0 扫描/3D 模型，不建议 AI 直接出透明底；若必须：`isolated spruce branch cluster with needles on pure white background, studio flat lighting, no shadows, photorealistic, straight-on orthographic, high detail, no text`（之后需手工抠图/修边） |
| 猛禽羽毛/翼面 | `seamless feather detail texture, golden-brown eagle wing coverts and primary feathers, overlapping vanes, natural sheen, neutral flat lighting, no shadows, no text, 1024px, photorealistic` |
| 碳纤编织（无人机） | `seamless tileable 512px 2x2 twill carbon fiber weave, dark graphite grey, subtle anisotropic sheen, neutral flat lighting, no text, high detail` |
| 磨砂金属/橡胶/镜片/瓦片/石墙 | 分别生成：`brushed dark aluminum`、`matte black rubber`、`dark optical glass lens coating`、`weathered clay roof tile`、`dry stone wall` 的无缝 PBR 贴图 |
| 3D 资产（text-to-3D 可选） | `photorealistic consumer quadrotor drone, carbon fiber frame, four props, gimbal camera, antenna, landing gear, clean studio model, game-ready, no background`（需重拓扑/绑定）；`golden eagle, wings spread, raptor, game-ready, rigged wings`；`mature alpine spruce tree, high detail, game-ready LODs`；`alpine granite boulder, photoreal scan, game-ready` |

负向提示词：`baked shadows, directional lighting, watermark, text, logo, cartoon, plastic toy, oversaturated, seams, blurred, low resolution, extra limbs`。

---

## 5. 建议默认值与待拍板事项

以下为建议默认值（**待项目负责人确认**；确认后可改本文档并在开工时执行）：

1. **默认画质档**：`auto → balanced`；截图/答辩用 `cinema`；低配机/移动端自动 `performance`。
2. **资产边界**：允许本地 CC0 PBR 贴图/绑定好的鸟模型（注明许可、控制体积）；不做大规模换场景资产、不做真实 DEM；AI 贴图只做无缝 PBR 并人工筛选。
3. **悬停缓动**：先只做前端表现层，不改后端时间线、hover 窗口与指标；如确实无法达到观感目标，再给出“是否允许改时间线 / 重算 benchmark”的方案由负责人拍板。
4. **写实/分析分层**：默认 `layers=full`（保留现有避鸟可视化）；新增 `clean` 供纯画面/电影/截图；X-Ray 永远分析层。
5. **环境声**：可选、默认关、首次交互后开启、记忆开关；不引入外部音频。
6. **目标设备**：需提供演示机 GPU / 浏览器 / 分辨率缩放 / 刷新率；否则以 1600×1000 headless 基线 + 相对提升验收，并在报告中注明。
7. **范围取舍**：只做 3–4 天时，做 P0 + P1 核心 + P2 核心；P3 仅均衡档后处理与截图，不追电影档。

---

## 6. 代码与验证参考

**主要涉及文件（以当前 `main` 为准，行号会变，按函数名找）**

- `frontend/src/views/ConsoleView.vue`：渲染器/灯光/阴影配置（`initScene`、`renderBaseScale`、`sun.shadow`）、`buildTerrain`、`buildTrees`、`buildQuadrotor`、`buildBirds`、`syncReplayBirds`、`buildBirdOps/updateBirdOps`、`chasePose/birdWatchPose`、`applyReplayFrame`、`updateDynamicLabelScale`、`updateNfzFade`、回放循环 `loop/advanceReplay`、`TopDownView` 使用处。
- `frontend/src/three/`：`terrainSurface.js`、`conifer.js`、`tree*`/纹理装载、`quadrotor.js`、`birds.js`、`sky.js`、`dust.js`、`buildings.js`、`xray.js`、`planTrace.js`。
- `frontend/src/replay/`：`playback.js`（PCHIP 采样、`buildCues`、`buildPlayback`）、`birdMotion.js`（视觉鸟轨迹）、`explain.js`（复盘模型）、`compare.js`；对应 `*.test.js`。
- `frontend/src/components/`：`XrayPanel.vue`、`ComparePanel.vue`、`TourOverlay.vue`、`TopDownView.vue`、`ProfileView.vue`。
- `frontend/src/views/LabView.vue`、`HomeView.vue`、`App.vue`（保持响应式与视觉一致）。
- 文档：`README.md`（v4.10 / v4.11 / v4.12 章节）、`docs/agent/uav-avoidance/SKILL.md`、`docs/defense_2027/`、工作区 `defense_2027/`（`build_ppt.py`、`sync_defense_media.py`）。

**现有验证（以仓库与本地脚本为准）**

- 后端：`cd backend; .\.venv\Scripts\python.exe -m unittest discover -s tests`（42 项）。
- 前端单测：`node --test src/replay/explain.test.js`（26）、`npm run test:playback`（11）、`node --test src/replay/birdMotion.test.js`（10）。
- 构建：`cd frontend; npm run build`。
- 本地 smoke（历史 QA 脚本，可能需重建或从 README/QA 环境回收）：规划、2.5D、回放交互、自动回放、结束、缓存、`ux_smoke2`、`resp_smoke`（1024/390/1366）、`fix_smoke`、`bird_smoke`、`replay_fps`；截图脚本与关键图见仓库根目录 `*.png`（`replay_bird_*.png`、`replay_*.png`、`xray_*.png`、`level_*.png`、`responsive_*.png` 等）。
- 当前性能测量参考（2026-12-29，1600×1000 headless）：默认追拍 31.3 FPS、飞鸟 hover 34.7 FPS、开场/顶视 60、密林 40.6、起飞 30.0；默认场景/飞鸟/森林的关键指标与 v4.12 一致。

---

## 7. 变更记录

| 日期 | 说明 |
|---|---|
| 2026-12-30 | 创建本文档：汇总「材质细节 / 运动质感 / 画质成像 / 生命感」专项方案、P0–P4 阶段、验收标准、可复制提示词与资产提示词；对应版本规划 v4.13，基于 `main 601224b`（v4.12）。 |