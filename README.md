# 低空无人机智能避障路径规划决策系统

山区低空环境下的静态/动态障碍避障与行为决策系统（毕业设计）。

## 当前阶段

**M1 · 算法核心** — `backend/app/engine/` 已可用：地形 / 障碍 / A\* / APF / 决策 / 指标 / CLI，单元测试通过。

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
│  │  │  ├─ plan3d.py         # 3D A*（26 邻域）
│  │  │  ├─ local_plan.py     # APF 局部避障
│  │  │  ├─ trajectory.py     # 平滑 + 时间参数化
│  │  │  ├─ decision.py       # 行为决策
│  │  │  ├─ metrics.py        # 指标（严格成功率）
│  │  │  ├─ simulator.py      # 主循环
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
.venv\Scripts\python.exe -m app.engine.cli run --seed 20261210 --trees 85
```

输出包含：地形摘要、A\* 统计（扩展节点数、耗时）、APF 结果（到达/卡死、最小间距）、
决策分段、四维指标。

**严格成功率定义**：`success = 到达 AND 全程最小间距 ≥ 安全距离`。
"到达但擦到障碍"不算成功。

单元测试：

```bash
cd backend
.venv\Scripts\python.exe -m unittest discover -s tests
```

对比实验（30 次，严格成功率口径）：

```bash
.venv\Scripts\python.exe -m app.engine.benchmark --trials 30 --out benchmark.json
```

| 方法 | 严格成功率 | 平均间距 | 平均路径 |
|---|---|---|---|
| 2.5D A\* + APF | 100% | 7.35 m | 255.3 m |
| 3D A\* | 100% | 6.92 m | 232.4 m |
| 纯 APF（无全局引导） | 73.3% | 5.97 m | 939.5 m |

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
- 本项目的算法可行性已经先期验证：A*+APF 分层架构在树障碍场景下 100% 到达，纯 APF 仅 70–83%。