<template>
  <div
    class="console"
    :class="{
      'focus-on': (replay.active || planning.active) && !(mode === 'xray' && replay.active),
      'replay-xray': replay.active && mode === 'xray',
      'xray-on': mode === 'xray' && !replay.active && !planning.active,
      'compare-on': mode === 'compare' && !planning.active,
      'planning-on': planning.active,
    }"
    :data-replay-state="replayState"
    :data-replay-view="replay.active ? replay.view : 'idle'"
    :data-replay-auto="replay.active && replay.auto ? '1' : '0'"
    :data-plan-state="planning.active ? planning.phase : 'idle'"
    :data-mode="mode"
    :data-xray-state="mode === 'xray' ? (xray.ready ? 'ready' : xray.error ? 'error' : 'loading') : 'idle'"
    :data-compare-state="mode === 'compare' ? (compare.loading ? 'loading' : compare.rows.length ? 'ready' : 'idle') : 'idle'"
    :data-tour-state="tour.active ? 'active' : 'idle'"
    :data-scenario="scenarioId || 'free'"
  >
    <div class="drawer-mask" v-if="drawer" @click="drawer = null"></div>
    <!-- ---------------- left: settings ---------------- -->
    <aside class="panel left" :class="{ open: drawer === 'left' }">
      <div class="panel-head">
        <span>场景与参数</span>
        <button class="drawer-close" type="button" aria-label="关闭场景面板" @click="drawer = null">×</button>
      </div>
      <label class="level-pick">
        <span>演示关卡 <small>看算法如何被障碍塑造</small></span>
        <select :value="scenarioId || ''" aria-label="演示关卡" @change="onScenarioSelect">
          <option value="">自由场景（自定义）</option>
          <option v-for="s in SCENARIO_PRESETS" :key="s.id" :value="s.id">{{ s.name }} · {{ s.focus }}</option>
        </select>
      </label>
      <div class="scenario-meta" v-if="scenarioId">
        <div class="scenario-meta-head">
          <b>{{ activeScenarioName }}</b>
          <button class="mini" type="button" @click="applyFreeScene">切回自由场景</button>
        </div>
        <p class="scenario-tip" v-if="scenarioTips.length && !tipsOpen">{{ scenarioTips[0] }}</p>
        <ul v-if="tipsOpen">
          <li v-for="(t, i) in scenarioTips" :key="i">{{ t }}</li>
        </ul>
        <button class="link-btn" v-if="scenarioTips.length > 1" type="button" @click="tipsOpen = !tipsOpen">
          {{ tipsOpen ? '收起看点' : `全部看点（${scenarioTips.length}）` }}
        </button>
        <p class="scenario-lock">关卡布局固定；切回自由场景后可改参数。</p>
      </div>

      <div class="key-params">
        <label>
          <span>随机种子</span>
          <div class="seed-row">
            <input v-model.number="form.seed" type="number" aria-label="随机种子" />
            <button class="mini" @click="randomSeed">随机</button>
          </div>
        </label>
        <label>
          <span>规划器</span>
          <select v-model="form.planner" aria-label="规划器">
            <option value="3d">3D A*（推荐）</option>
            <option value="2.5d">2.5D A* + APF（对照）</option>
          </select>
        </label>
        <label>
          <span>树木数量 <b>{{ form.trees }}</b></span>
          <input v-model.number="form.trees" type="range" min="0" max="500" step="10" aria-label="树木数量" />
        </label>
        <label>
          <span>安全距离（判定 {{ safetyThreshold }} m） <b>{{ form.safety }} m</b></span>
          <input v-model.number="form.safety" type="range" min="3" max="12" step="0.5" aria-label="安全距离" />
        </label>
        <label>
          <span>巡航高度 <b>{{ form.agl }} m</b></span>
          <input v-model.number="form.agl" type="range" min="6" max="30" step="1" aria-label="巡航高度" />
        </label>
      </div>

      <details class="fold">
        <summary>更多参数（风 / 电量 / 感知）</summary>
        <label>
          <span>基准风速 <b>{{ form.wind }} m/s</b></span>
          <input v-model.number="form.wind" type="range" min="0" max="10" step="0.5" aria-label="基准风速" />
        </label>
        <label>
          <span>风向（吹向方位角） <b>{{ form.windDir }}°</b></span>
          <input v-model.number="form.windDir" type="range" min="0" max="355" step="5" aria-label="风向" />
        </label>
        <label>
          <span>初始可用电量 <b>{{ form.battery }}%</b></span>
          <input v-model.number="form.battery" type="range" min="20" max="100" step="5" aria-label="初始可用电量" />
        </label>
        <label>
          <span>感知半径（≥{{ sensorMin }} m） <b :class="{ bad: form.perception > 0 && form.perception < sensorMin }">{{ form.perception === 0 ? "全知" : form.perception + " m" }}</b></span>
          <input v-model.number="form.perception" type="range" min="0" max="150" step="5" aria-label="感知半径" />
        </label>
      </details>

      <details class="adv">
        <summary>高级场景（建筑 / 飞鸟 / 禁飞区）</summary>
        <label>
          <span>建筑数量 <b>{{ form.buildings }}</b></span>
          <input v-model.number="form.buildings" type="range" min="0" max="40" step="1" aria-label="建筑数量" />
        </label>
        <label>
          <span>飞鸟数量 <b>{{ form.birds }}</b></span>
          <input v-model.number="form.birds" type="range" min="0" max="20" step="1" aria-label="飞鸟数量" />
        </label>
        <label class="check-line"><input v-model="form.nfzOn" type="checkbox" aria-label="启用禁飞区" /> 启用禁飞区</label>
        <div class="nfz-edit" v-if="form.nfzOn">
          <div class="nfz-head"><span></span><span>x</span><span>z</span><span>r</span></div>
          <div class="nfz-row" v-for="(z, i) in form.nfz" :key="i">
            <span>禁飞区{{ i + 1 }}</span>
            <input v-model.number="z.x" type="number" step="5" :aria-label="'禁飞区' + (i + 1) + '中心 x'" />
            <input v-model.number="z.z" type="number" step="5" :aria-label="'禁飞区' + (i + 1) + '中心 z'" />
            <input v-model.number="z.r" type="number" min="1" step="1" :aria-label="'禁飞区' + (i + 1) + '半径'" />
          </div>
        </div>
      </details>

      <details class="fold">
        <summary>起终点（可选）· {{ coords(start) }} → {{ coords(goal) }}</summary>
        <div class="pick-row">
          <button :class="{ active: pickMode === 'start' }" @click="pickMode = 'start'">
            <i class="dot green"></i> 设置起点
          </button>
          <button :class="{ active: pickMode === 'goal' }" @click="pickMode = 'goal'">
            <i class="dot red"></i> 设置终点
          </button>
        </div>
        <div class="coords">
          <span>起点 / Home {{ coords(start) }}</span>
          <span>终点 {{ coords(goal) }}</span>
        </div>
      </details>

      <details class="fold">
        <summary>自由场景预设</summary>
        <div class="preset-row">
          <button v-for="p in presets" :key="p.id" @click="applyPreset(p.id)">{{ p.name }}</button>
        </div>
      </details>

      <div class="runbar">
        <button class="run" :disabled="loading" @click="runPlan">
          {{ loading ? '规划中…' : '运行规划' }}
        </button>
        <button class="ghost" @click="resetParams" :disabled="loading">恢复默认</button>
      </div>
      <p class="error" v-if="error">{{ error }}</p>
    </aside>

    <!-- ---------------- center: 3d ---------------- -->
    <div class="stage">
      <button class="drawer-btn left" type="button" aria-label="打开场景和参数" @click="toggleDrawer('left')">☰ 场景</button>
      <button class="drawer-btn right" type="button" aria-label="打开结果与复盘" @click="toggleDrawer('right')">{{ mode === 'xray' ? '复盘' : '指标' }}</button>
      <div class="view-tabs" v-if="!replay.active && !planning.active && mode === 'flight' && !isXray">
        <button :class="{ active: viewMode === 'global' }" @click="viewMode = 'global'">全局 3D</button>
        <button :class="{ active: viewMode === 'top' }" @click="viewMode = 'top'">俯视</button>
        <button :class="{ active: viewMode === 'profile' }" @click="viewMode = 'profile'">剖面</button>
      </div>
      <div class="cam-tabs" v-if="!replay.active && !planning.active && mode === 'flight' && !isXray" v-show="viewMode === 'global'">
        <button @click="setCamera('iso')">等距</button>
        <button @click="setCamera('top')">俯视</button>
        <button @click="setCamera('side')">侧视</button>
      </div>
      <div class="pick-state" v-if="!replay.active && !planning.active && mode === 'flight' && pickMode">
        选择{{ pickMode === 'start' ? '起点' : '终点' }}
      </div>
      <div class="stage-badge" v-if="!replay.active && !planning.active && data && mode !== 'compare'">
        <span :class="data.plan?.success ? 'ok' : 'bad'">● {{ data.plan?.success ? '规划完成' : '规划失败' }}</span>
        <span v-if="data.plan?.success">{{ data.plan.expanded }} 节点</span>
        <span v-if="data.plan?.success">{{ data.plan.elapsed_ms }} ms</span>
      </div>
      <div class="mode-switch" role="tablist" aria-label="演示模式" v-if="!planning.active">
        <button type="button" role="tab" :aria-selected="mode === 'flight'" :class="{ active: mode === 'flight' }" @click="setMode('flight')">真实飞行</button>
        <button type="button" role="tab" :aria-selected="mode === 'xray'" :class="{ active: mode === 'xray' }" @click="setMode('xray')">算法复盘</button>
        <button type="button" role="tab" :aria-selected="mode === 'compare'" :class="{ active: mode === 'compare' }" @click="setMode('compare')">对比实验</button>
      </div>
      <button
        class="tree-retry"
        v-if="treeLoadState === 'fallback'"
        type="button"
        @click="retryTreeAssets"
      >精细树模未加载 · 点击重试</button>
      <div ref="stageRef" class="canvas-host" v-show="viewMode === 'global'"></div>
      <TopDownView
        v-if="viewMode === 'top'"
        :trees="data?.trees"
        :buildings="data?.buildings"
        :nfz="data?.nfz"
        :path="data?.path"
        :start="start"
        :goal="goal"
        :safety="form.safety"
        :extent="data?.terrain?.extent || 100"
        :min-clearance="data?.metrics?.min_clearance"
      />
      <ProfileView
        v-if="viewMode === 'profile'"
        :trajectory="data?.trajectory"
        :terrain="data?.terrain"
      />

      <!-- planning process: search wave + search tree + backtrace -->
      <template v-if="planning.active">
        <div class="planning-hud">
          <div class="planning-top">
            <span class="replay-tag">规划</span>
            <b>{{ planning.mode === '2.5d' ? '2.5D A* + APF' : '3D A*' }}</b>
            <span class="plan-steps">
              <span :class="{ active: planning.phase === 'search', done: planning.phase !== 'search' }">搜索</span><i>→</i>
              <span :class="{ active: planning.phase === 'backtrace', done: planning.phase === 'smooth' }">回溯</span><i>→</i>
              <span :class="{ active: planning.phase === 'smooth' }">平滑</span><i>→</i>
              <span>回放</span>
            </span>
          </div>
          <div class="plan-bar"><i :style="{ width: (planning.progress * 100).toFixed(1) + '%' }"></i></div>
          <div class="plan-meta">
            <span>扩展 {{ planning.expanded.toLocaleString() }} / {{ planning.total.toLocaleString() }}</span>
            <span v-if="planning.samples">采样 {{ planning.samples }}</span>
            <span v-if="planning.openPeak">开放集峰值 {{ planning.openPeak.toLocaleString() }}</span>
          </div>
        </div>
        <button class="plan-skip" type="button" aria-label="跳过规划过程" @click="skipPlanning">跳过</button>
      </template>

      <!-- replay demo: one stage, a 3D chase camera + synced top/profile views -->
      <template v-if="replay.active">
        <div class="replay-hud">
          <span class="replay-tag">回放</span>
          <b>{{ replayState === 'done' ? '到达终点' : replayBehavior }}</b>
          <span>AGL {{ replayAgl.toFixed(1) }} m</span>
          <span>{{ replaySpeed.toFixed(1) }} m/s</span>
        </div>
        <div
          class="replay-bird-alert"
          v-if="replayAlert && !tour.active"
          :class="[replayAlert.kind, { hot: replayAlert.hot }]"
          role="status"
          aria-live="polite"
        >
          <span class="ba-icon" aria-hidden="true">◈</span>
          <span class="ba-text">{{ replayAlert.text }}</span>
          <em v-if="replay.auto && !isXray" class="ba-mode">自动避鸟跟拍</em>
        </div>
        <Transition name="rv-fade">
        <div class="replay-overlay replay-top" v-if="replay.view === 'top' && !isXray">
          <TopDownView
            :trees="data?.trees"
            :buildings="data?.buildings"
            :nfz="data?.nfz"
            :path="data?.path"
            :start="start"
            :goal="goal"
            :safety="form.safety"
            :extent="data?.terrain?.extent || 100"
            :min-clearance="data?.metrics?.min_clearance"
            :current="playSample"
            :birds-current="replayBirds"
            :show-caption="false"
          />
        </div>
        </Transition>
        <Transition name="rv-fade">
        <div class="replay-overlay replay-profile" v-if="replay.view === 'profile' && !isXray">
          <ProfileView
            :trajectory="data?.trajectory"
            :terrain="data?.terrain"
            :current="playSample"
            :show-caption="false"
          />
        </div>
        </Transition>
        <Transition name="rv-fade">
        <div
          class="replay-mini"
          v-if="replay.view === 'chase' && !isXray"
          role="button"
          tabindex="0"
          aria-label="展开俯视图"
          @click="setReplayView('top')"
          @keydown.enter="setReplayView('top')"
        >
          <TopDownView
            :trees="data?.trees"
            :buildings="data?.buildings"
            :nfz="data?.nfz"
            :path="data?.path"
            :start="start"
            :goal="goal"
            :safety="form.safety"
            :extent="data?.terrain?.extent || 100"
            :current="playSample"
            :birds-current="replayBirds"
            :show-caption="false"
          />
        </div>
        </Transition>
        <div class="replay-bar">
          <button class="rbtn play" type="button" :aria-label="replay.playing ? '暂停回放' : '播放回放'" @click="toggleReplayPlay">{{ replay.playing ? '❚❚' : '▶' }}</button>
          <input class="rscrub" type="range" min="0" :max="replay.duration" step="0.05" :value="playT" @input="onReplayScrub" aria-label="回放进度" />
          <span class="rtime">{{ fmtTime(playT) }} / {{ fmtTime(replay.duration) }}</span>
          <div class="rgroup" aria-label="回放速度">
            <button v-for="s in replaySpeeds" :key="s" type="button" :class="{ active: replay.speed === s }" :aria-label="'回放速度 ' + s + ' 倍'" @click="setReplaySpeed(s)">{{ s }}×</button>
          </div>
          <div class="rgroup" aria-label="回放视角" v-if="!isXray">
            <button type="button" :class="{ active: replay.auto }" aria-label="自动导播" @click="setReplayAuto">自动</button>
            <button v-for="v in replayViews" :key="v.id" type="button" :class="{ active: replay.view === v.id }" :aria-label="'切换到' + v.label + '视角'" @click="setReplayView(v.id)">{{ v.label }}</button>
          </div>
          <button class="rbtn exit" type="button" @click="stopReplay">退出回放</button>
        </div>
      </template>
      <ComparePanel
        v-if="mode === 'compare' && data && !planning.active"
        :rows="compare.rows"
        :loading="compare.loading"
        :error="compare.error"
        :active-factors="compare.activeFactors"
        :summary="compare.summary"
        @run="runCompare"
        @toggle-factor="toggleCompareFactor"
      />

      <!-- X-ray: one compact tabbed 2D dock (top / profile) keeps 3D primary -->
      <div class="xray-docks" v-if="isXray && data && !planning.active && !tour.active && xrayDockOpen">
        <div class="xdock">
          <div class="xdock-head">
            <div class="xdock-tabs">
              <button type="button" :class="{ active: xrayDockTab === 'top' }" @click="xrayDockTab = 'top'">俯视</button>
              <button type="button" :class="{ active: xrayDockTab === 'profile' }" @click="xrayDockTab = 'profile'">剖面</button>
            </div>
            <button class="xdock-close" type="button" aria-label="收起 2D 小窗" @click="xrayDockOpen = false">–</button>
          </div>
          <TopDownView
            v-if="xrayDockTab === 'top'"
            :trees="data?.trees"
            :buildings="data?.buildings"
            :nfz="data?.nfz"
            :path="data?.path"
            :start="start"
            :goal="goal"
            :safety="form.safety"
            :extent="data?.terrain?.extent || 100"
            :min-clearance="data?.metrics?.min_clearance"
            :current="xrayCurrent"
            :birds-current="xrayDockBirds"
            :show-caption="false"
            :padding="12"
          />
          <ProfileView
            v-else
            :trajectory="data?.trajectory"
            :terrain="data?.terrain"
            :current="xrayCurrent"
            :show-caption="false"
          />
        </div>
      </div>
      <button class="xray-dock-open" v-if="isXray && data && !planning.active && !tour.active && !xrayDockOpen" type="button" @click="xrayDockOpen = true">2D 小窗</button>

      <!-- X-ray replay: compact event strip above the transport bar -->
      <div class="event-strip" v-if="isXray && replay.active && explainModel && !tour.active" aria-label="事件时间轴">
        <button
          v-for="ev in explainModel.events || []"
          :key="ev.id"
          type="button"
          class="es-ev"
          :class="[ev.importance || 'mid', { active: activeEventId ? activeEventId === ev.id : currentEventId === ev.id }]"
          :title="ev.short || ev.title"
          @click="selectEvent(ev)"
        >
          <i></i><span>{{ fmtTime(ev.t) }}</span><b>{{ ev.title || ev.short }}</b>
        </button>
      </div>

      <TourOverlay
        v-if="tour.active && tourStep"
        :step="tourStep"
        :index="tour.index"
        :total="tour.steps.length"
        @prev="prevTour"
        @next="nextTour"
        @exit="stopTour"
      />
    </div>

    <!-- ---------------- right: metrics ---------------- -->
    <aside class="panel right" :class="{ open: drawer === 'right' }">
      <div class="panel-head">
        <span>{{ mode === 'xray' ? '复盘与结论' : '结果与指标' }}</span>
        <button class="drawer-close" type="button" aria-label="关闭结果面板" @click="drawer = null">×</button>
      </div>
      <div class="verdict" v-if="data" :class="verdict?.cls">
        <div class="verdict-head">
          <span>任务结论 <em v-if="restoredFromCache" class="cache-tag">本机缓存</em></span>
          <button v-if="canReplay" class="mini replay-open" type="button" aria-label="回放本次任务" @click="startReplay()">回放</button>
        </div>
        <b>{{ verdict?.text }}</b>
      </div>
      <div class="fail-banner" v-if="data && data.outcome && data.outcome !== 'COMPLETE'">
        <b>{{ failureTitle }}</b>
        <span>{{ data.failure_reason || data.outcome_reason }}</span>
      </div>
      <div class="scenario-banner" v-if="scenarioMeta && mode === 'xray'">
        <span class="sb-kicker">当前关卡</span>
        <b>{{ scenarioMeta.name }}</b>
      </div>
      <div class="kpi-strip" v-if="data && mode === 'xray'">
        <div><span>净空</span><b>{{ fmt(data.metrics?.min_clearance, 'm') }}</b></div>
        <div><span>路径</span><b>{{ fmt(data.metrics?.path_length, 'm') }}</b></div>
        <div><span>飞行</span><b>{{ fmt(data.metrics?.flight_time, 's') }}</b></div>
        <div><span>悬停</span><b>{{ data.dynamic?.hover_log?.length ?? 0 }} 次</b></div>
      </div>
      <XrayPanel
        v-if="mode === 'xray' && explainModel"
        :explain="explainModel"
        :selected-segment="selectedSegment"
        :selected-finding="selectedFinding"
        :active-event-id="activeEventId"
        :layers="xrayLayers"
        :replay-active="replay.active"
        @start-tour="startTour"
        @select-finding="selectFinding"
        @select-event="selectEvent"
        @toggle-layer="toggleXrayLayer"
        @layer-preset="applyXrayPreset"
      />

      <template v-if="segments.length">
        <h3>{{ mode === 'xray' ? '决策分段 · 点击看为什么' : '决策分段' }}</h3>
        <div class="segments">
          <div
            class="seg"
            v-for="(s, i) in segments"
            :key="i"
            :class="{ active: mode === 'xray' && selectedSegment === i, clickable: mode === 'xray' }"
            :role="mode === 'xray' ? 'button' : undefined"
            :tabindex="mode === 'xray' ? 0 : undefined"
            @click="mode === 'xray' && selectSegment(i)"
            @keydown.enter="mode === 'xray' && selectSegment(i)"
          >
            <div class="seg-main">
              <span class="seg-beh" :class="s[2].toLowerCase()">{{ behaviorCn(s[2]) }}</span>
              <span class="seg-why">{{ reasonCn(s[3]) }}</span>
            </div>
            <span class="seg-time">{{ segTime(s) }}</span>
          </div>
        </div>
      </template>

      <div class="metrics" v-if="data">
        <div class="metric" :class="data.metrics.success ? 'pass' : 'fail'">
          <span>避障</span>
          <b>{{ data.metrics.success ? '成功' : '失败' }}</b>
        </div>
        <div class="metric" :class="data.metrics.feasible ? 'pass' : 'fail'">
          <span>任务可行</span>
          <b>{{ data.metrics.feasible ? '可行' : '不可行' }}</b>
        </div>
        <div class="metric">
          <span>最小间距（阈值 {{ fmt(data.safety?.effective, 'm') }}）</span>
          <b>{{ fmt(data.metrics.min_clearance, 'm') }}</b>
        </div>
        <div class="metric">
          <span>机体净空</span>
          <b>{{ fmt(data.metrics.hull_clearance, 'm') }}</b>
        </div>
        <div class="metric">
          <span>路径（直飞 {{ directDist?.toFixed(0) }} m）</span>
          <b>{{ fmt(data.metrics.path_length, 'm') }}</b>
        </div>
        <div class="metric">
          <span>飞行时间</span>
          <b>{{ fmt(data.metrics.flight_time, 's') }}</b>
        </div>
        <div class="metric">
          <span>能耗</span>
          <b>{{ fmt(data.metrics.energy, 'Wh') }}</b>
        </div>
        <div class="metric">
          <span>剩余可用电量</span>
          <b>{{ fmt(data.metrics.battery_pct, '%') }}</b>
        </div>
      </div>
      <p class="empty" v-else>暂无结果</p>
      <p class="delta" v-if="lastDelta">相比上一轮：{{ lastDelta }}</p>

      <details class="fold sec-fold" v-if="data && (data.dynamic || data.metrics)">
        <summary>动态障碍与运行约束 <small>飞鸟 / 悬停 / 动力学 · 点击展开</small></summary>
        <template v-if="data?.dynamic">
          <div class="dynamic">
            <div class="dyn-row"><span>飞鸟</span><b>{{ data.bird_count ?? 0 }} 只</b></div>
            <div class="dyn-row"><span>最小距离</span><b>{{ fmt(data.dynamic.min_distance, 'm') }}</b></div>
            <div class="dyn-row"><span>悬停避让</span><b>{{ data.dynamic.hover_log?.length || 0 }} 次</b></div>
            <div class="dyn-row"><span>状态</span><b :class="data.dynamic.resolved ? 'ok' : 'bad'">{{ data.dynamic.resolved ? '已避让' : '仍有冲突' }}</b></div>
            <div class="dyn-sub" v-if="data.dynamic.birds?.length">
              <div class="dyn-row" v-for="b in data.dynamic.birds" :key="b.bird_id">
                <span>鸟 #{{ b.bird_id }} 最近距离</span>
                <b>{{ fmt(b.min_distance, 'm') }} @ {{ fmt(b.t, 's') }}</b>
              </div>
            </div>
            <div class="dyn-sub" v-if="data.dynamic.hover_log?.length">
              <div class="dyn-row" v-for="(h, i) in data.dynamic.hover_log" :key="'h' + i">
                <span>悬停：鸟 #{{ h.bird_id }}</span>
                <b>{{ fmt(h.t_hover, 's') }} 起 · {{ fmt(h.duration, 's') }}</b>
              </div>
            </div>
          </div>
        </template>
        <template v-if="data?.metrics">
          <div class="dynamic" style="margin-top: 6px">
            <div class="dyn-row"><span>碰撞</span><b>{{ fmt(data.metrics.collision_count) }}</b></div>
            <div class="dyn-row"><span>最大空速</span><b>{{ fmt(data.metrics.max_speed, 'm/s') }}</b></div>
            <div class="dyn-row"><span>最大侧向加速度</span><b>{{ fmt(data.metrics.max_lat_accel, 'm/s²') }}</b></div>
            <div class="dyn-row"><span>最大爬升 / 下降</span><b>{{ fmt(data.metrics.max_climb, 'm/s') }} / {{ fmt(data.metrics.max_descent, 'm/s') }}</b></div>
            <div class="dyn-row"><span>平滑度</span><b>{{ fmt(data.metrics.smoothness) }} rad/m</b></div>
            <div class="dyn-row"><span>最大风速（含地形）</span><b>{{ fmt(data.metrics.wind_max, 'm/s') }}</b></div>
            <div class="dyn-row"><span>动力学可行</span><b :class="data.metrics.dynamic_ok ? 'ok' : 'bad'">{{ fmtBool(data.metrics.dynamic_ok) }}</b></div>
            <div class="dyn-row"><span>风场可行</span><b :class="!data.metrics.wind_infeasible ? 'ok' : 'bad'">{{ data.metrics.wind_infeasible ? '否' : '是' }}</b></div>
            <div class="dyn-row" v-if="data.outcome === 'RETURN'"><span>返航航迹</span><b>仅决策</b></div>
          </div>
        </template>
      </details>

      <h3>导出 / 历史</h3>
      <div class="btn-row">
        <button class="ghost" @click="exportJson" :disabled="!data">导出 JSON</button>
        <button class="ghost" @click="exportCsv" :disabled="!data">导出 CSV</button>
      </div>
      <details class="hist" v-if="history.length">
        <summary>最近运行 {{ history.length }} 次</summary>
        <div class="hist-row" v-for="(h, i) in history" :key="i">
          <div class="hist-main">
            <b :class="h.outcome === 'COMPLETE' ? 'ok' : 'bad'">{{ h.outcomeLabel || h.outcome }}</b>
            <span>seed {{ h.seed }} · {{ h.planner }}</span>
          </div>
          <div class="hist-meta">净空 {{ fmt(h.clearance, 'm') }} · 路径 {{ fmt(h.path, 'm') }} · 时间 {{ fmt(h.time, 's') }} · 能耗 {{ fmt(h.energy, 'Wh') }} · 电量 {{ fmt(h.battery, '%') }} · 悬停 {{ fmt(h.hover, '') }}</div>
          <button class="mini" @click="rerunHistory(h)">重跑</button>
        </div>
        <button class="mini hist-clear" type="button" @click="clearCache">清除本机缓存</button>
      </details>
    </aside>

    <!-- ---------------- footer ---------------- -->
    <footer class="foot">
      <div class="legend">
        <span><i class="sw path"></i>航迹</span>
        <span><i class="sw direct"></i>直飞</span>
        <span><i class="sw search"></i>搜索</span>
        <span><i class="sw tree"></i>树</span>
        <span><i class="sw building"></i>建筑</span>
        <span><i class="sw bird"></i>飞鸟</span>
        <span><i class="sw nfz"></i>禁飞区</span>
        <span><i class="sw start"></i>起点</span>
        <span><i class="sw goal"></i>终点</span>
      </div>
      <div class="foot-info" v-if="data">
        种子 {{ data.seed }} · 树 {{ data.trees.length }} · 建筑 {{ data.building_count ?? data.buildings?.length ?? 0 }} · 飞鸟 {{ data.bird_count ?? 0 }} · 轨迹 {{ data.plan?.success ? data.trajectory.length + ' 点' : '未生成' }}
      </div>
    </footer>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import TopDownView from '../components/TopDownView.vue'
import ProfileView from '../components/ProfileView.vue'
import XrayPanel from '../components/XrayPanel.vue'
import ComparePanel from '../components/ComparePanel.vue'
import TourOverlay from '../components/TourOverlay.vue'
import { buildConiferForest, setWindTime } from '../three/conifer.js'
import { createXrayLayers } from '../three/xray.js'
import { buildQuadrotor, animateQuadrotor } from '../three/quadrotor.js'
import { createDustSystem } from '../three/dust.js'
import { buildPlanShow } from '../three/planTrace.js'
import { buildTerrainGeometry, makeTerrainTextures } from '../three/terrainSurface.js'
import { makeAlpineSky } from '../three/sky.js'
import { buildVillage } from '../three/buildings.js'
import { makeBird } from '../three/birds.js'
import { buildBirdMotion } from '../replay/birdMotion.js'
import { buildExplain, buildTour } from '../replay/explain.js'
import {
  COMPARE_PLANNERS,
  buildCompareTasks,
  rowFromResult,
  pathPoints,
  summarizeCompare,
} from '../replay/compare.js'
import {
  buildPlayback,
  sampleAt,
  sampleFlightAt,
  behaviorAt as playbackBehaviorAt,
  phaseAt as playbackPhaseAt,
  buildCues,
  cueAt,
  birdsAt,
} from '../replay/playback.js'

const stageRef = ref(null)
const QS = new URLSearchParams(location.search)
const viewMode = ref(QS.get('view') || 'global')
// URL switches for deterministic demos / screenshots:
// ?replay=0 disables auto replay; ?t=22&play=0 freezes at 22 s;
// ?rview=chase|top|profile pins a manual view; ?play=0 starts paused;
// ?view=top (without replay/t) keeps the old static top-view link.
const EXPLICIT_STATIC_VIEW = QS.has('view') && !QS.has('replay') && !QS.has('t')
const AUTO_REPLAY = QS.get('replay') !== '0' && !EXPLICIT_STATIC_VIEW
const INITIAL_REPLAY_T = QS.has('t') && Number.isFinite(Number(QS.get('t'))) ? Number(QS.get('t')) : null
const INITIAL_REPLAY_PLAY = QS.get('play') !== '0'
const INITIAL_REPLAY_VIEW = QS.get('rview') || null
const REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
// ?planning=0 skips the search-process stage and goes straight to replay.
const PLANNING_OFF = QS.get('planning') === '0'
const PLAN_SEARCH_MS = 5200
const PLAN_BACK_MS = 1500
const PLAN_SMOOTH_MS = 1000
const PLAN_TOTAL_MS = PLAN_SEARCH_MS + PLAN_BACK_MS + PLAN_SMOOTH_MS
const pickMode = ref(null)
const loading = ref(false)
const error = ref('')
const data = ref(null)
const start = ref(null)
const goal = ref(null)

const replay = reactive({
  active: false,
  playing: false,
  speed: 1,
  auto: true,
  view: 'chase',
  duration: 0,
})
const planning = reactive({
  active: false,
  phase: 'search', // search | backtrace | smooth
  progress: 0,
  expanded: 0,
  total: 0,
  samples: 0,
  openPeak: 0,
  mode: '3d',
})
const playT = ref(0)
const playSample = ref(null)
const replayBirds = ref([])
const replayBehavior = ref('')
const replayAgl = ref(0)
const replaySpeed = ref(0)
const replaySpeeds = [0.5, 1, 2]
const replayViews = [
  { id: 'chase', label: '3D' },
  { id: 'top', label: '俯视' },
  { id: 'profile', label: '剖面' },
]

const history = ref([])
const HISTORY_KEY = 'uav.console.history.v2'
const LAST_KEY = 'uav.console.last.v3'
const LAST_SCHEMA = 3
const LEGACY_LAST_KEYS = ['uav.console.last.v2']
const restoredFromCache = ref(false)

const DEFAULTS = {
  seed: 20261210, trees: 260, buildings: 8, birds: 4, safety: 5, agl: 12,
  planner: '3d', wind: 3, windDir: 315, battery: 100, perception: 0, nfzOn: true,
}
const DEFAULT_NFZ = () => [{ x: 0, z: 40, r: 30 }, { x: 60, z: -70, r: 26 }]
const form = reactive({ ...DEFAULTS, nfz: DEFAULT_NFZ() })

const presets = [
  { id: 'default', name: '默认密林', patch: { ...DEFAULTS } },
  { id: 'open', name: '开阔', patch: { trees: 60, buildings: 4, birds: 2 } },
  { id: 'strongwind', name: '强风', patch: { wind: 8, windDir: 315 } },
  { id: 'lowbattery', name: '低电量', patch: { battery: 20 } },
  { id: 'perception', name: '感知受限', patch: { perception: 60 } },
  { id: 'nonfz', name: '无禁飞区', patch: { nfzOn: false } },
  { id: 'planner25d', name: '2.5D 对照', patch: { planner: '2.5d' } },
]

// Five curated "demonstration levels" (P2). The backend builds their structured
// obstacle layouts; the frontend only shows the chips, tips and camera presets.
const SCENARIO_PRESETS = [
  { id: 'pass', name: '垭口穿越', focus: '3D 高度层与爬升' },
  { id: 'forest', name: '密林走廊', focus: '净空约束与绕行' },
  { id: 'village', name: '村落禁飞区', focus: '建筑圆柱与 NFZ' },
  { id: 'birds', name: '飞鸟走廊', focus: '动态预测与悬停' },
  { id: 'stress', name: '低电压力返航', focus: '失效保护决策' },
]
const SCENARIO_IDS = SCENARIO_PRESETS.map((s) => s.id)
const qsScenario = QS.get('scenario')
const scenarioId = ref(SCENARIO_IDS.includes(qsScenario) ? qsScenario : null)
const qsMode = QS.get('mode')
const mode = ref(
  ['flight', 'xray', 'compare'].includes(qsMode) ? qsMode : scenarioId.value ? 'xray' : 'flight',
)
const explainModel = ref(null)
const selectedSegment = ref(null)
const selectedFinding = ref(null)
const activeEventId = ref(null)
const xrayLayers = reactive({
  // "简洁" preset is the default: obstacles, route tube, min pin, direct line.
  // Contours / clearance field / search cloud / bird predictions are opt-in via
  // the 图层 tab (or the tour), so the first view stays readable.
  contours: false, landmarks: true, rings: true, field: false,
  corridor: true, pins: true, search: false, birds: true,
})
const XRAY_PRESETS = {
  simple: { contours: false, landmarks: true, rings: true, field: false, corridor: true, pins: true, search: false, birds: true },
  algo: { contours: false, landmarks: true, rings: true, field: true, corridor: true, pins: true, search: true, birds: true },
  env: { contours: true, landmarks: true, rings: true, field: false, corridor: true, pins: true, search: false, birds: false },
}
function applyXrayPreset(name) {
  const p = XRAY_PRESETS[name]
  if (!p) return
  Object.assign(xrayLayers, p)
  applyXrayVisibility()
}
const drawer = ref(null)
const tipsOpen = ref(false)
const xrayDockTab = ref('top')
const xrayDockOpen = ref(typeof window !== 'undefined' ? window.innerWidth >= 1360 : true)
const xray = reactive({ ready: false, error: '' })
const tour = reactive({ active: false, index: 0, steps: [], timer: 0 })
const compare = reactive({
  loading: false,
  error: '',
  rows: [],
  activeFactors: [],
  summary: null,
})

const safetyThreshold = computed(() => (Number(form.safety) + 0.5).toFixed(1))
const sensorMin = computed(() => Math.round(data.value?.safety?.sensor_min ?? 22))
const scenarioMeta = computed(() => data.value?.scenario || null)
const scenarioTips = computed(() => scenarioMeta.value?.tips || [])
const activeScenarioName = computed(() => {
  if (scenarioId.value) return SCENARIO_PRESETS.find((s) => s.id === scenarioId.value)?.name || scenarioMeta.value?.name || ''
  return scenarioMeta.value?.name || ''
})
const isXray = computed(() => mode.value === 'xray')
const tourStep = computed(() => tour.steps[tour.index] || null)
const xrayCurrent = computed(() => (replay.active ? playSample.value : null))
const xrayDockBirds = computed(() => (replay.active ? replayBirds.value : []))
const currentEventId = computed(() => {
  if (!replay.active || !explainModel.value) return null
  const t = Number(playT.value) || 0
  let best = null
  for (const ev of explainModel.value.events || []) {
    const t0 = Number(ev.t) || 0
    const t1 = ev.tEnd != null ? Number(ev.tEnd) : t0 + 1.5
    if (t >= t0 - 0.6 && t <= Math.max(t1, t0) + 0.4) {
      if (!best || t0 >= best.t0) best = { id: ev.id, t0 }
    }
  }
  return best?.id || null
})

function randomSeed() {
  form.seed = Math.floor(100000 + Math.random() * 900000)
}

function loadPreset(id) {
  const p = presets.find((x) => x.id === id)
  if (!p) return false
  Object.assign(form, p.patch)
  if (id === 'default') {
    form.nfz = DEFAULT_NFZ()
    form.nfzOn = true
    start.value = null
    goal.value = null
  }
  return true
}

function toggleDrawer(side) {
  drawer.value = drawer.value === side ? null : side
}

function onScenarioSelect(ev) {
  const v = ev?.target?.value
  if (v) applyScenario(v)
  else applyFreeScene()
}

function applyPreset(id) {
  if (loadPreset(id)) {
    drawer.value = null
    scenarioId.value = null
    mode.value = 'flight'
    clearSelection()
    clearCompareGroup()
    stopTour()
    runPlan()
  }
}

function applyScenario(id) {
  if (!SCENARIO_IDS.includes(id)) return
  drawer.value = null
  tipsOpen.value = false
  // A level owns its layout; reset the free-scene form first so a previous
  // "强风 / 2.5D / 无禁飞区" preset cannot bleed into the level (planner, wind,
  // NFZ are request overrides allowed on top of a scenario).
  Object.assign(form, DEFAULTS)
  form.nfz = DEFAULT_NFZ()
  form.nfzOn = true
  start.value = null
  goal.value = null
  scenarioId.value = id
  mode.value = 'xray'
  viewMode.value = 'global'
  clearSelection()
  clearCompareGroup()
  stopTour()
  runPlan()
}

function applyFreeScene() {
  drawer.value = null
  tipsOpen.value = false
  scenarioId.value = null
  mode.value = 'flight'
  clearSelection()
  clearCompareGroup()
  stopTour()
  runPlan()
}

function resetParams() {
  Object.assign(form, DEFAULTS)
  form.nfz = DEFAULT_NFZ()
  start.value = null
  goal.value = null
  drawer.value = null
  scenarioId.value = null
  mode.value = 'flight'
  clearSelection()
  clearCompareGroup()
  stopTour()
  runPlan()
}

function applyQueryOverrides(qp) {
  const fields = ['seed', 'trees', 'buildings', 'birds', 'safety', 'agl', 'wind', 'windDir', 'battery', 'perception']
  for (const f of fields) {
    if (qp.has(f)) {
      const v = Number(qp.get(f))
      if (!Number.isNaN(v)) form[f] = v
    }
  }
  if (qp.has('planner') && ['3d', '2.5d'].includes(qp.get('planner'))) form.planner = qp.get('planner')
  if (qp.has('nfzOn')) form.nfzOn = !['0', 'false', 'off'].includes(qp.get('nfzOn'))
  if (qp.has('scenario')) {
    const s = qp.get('scenario')
    scenarioId.value = SCENARIO_IDS.includes(s) ? s : null
  }
  if (qp.has('mode')) {
    const m = qp.get('mode')
    if (['flight', 'xray', 'compare'].includes(m)) mode.value = m
    else if (scenarioId.value) mode.value = 'xray'
  }
}

let scene, camera, renderer, controls, raycaster
let terrainMesh = null
let terrainTextures = []
let treeMesh = null
let buildingMesh = null
let birdGroup = null
let directGroup = null
let rockProto = null
let rockGroup = null
let nfzGroup = null
let nfzFadeItems = []
let xrayCtl = null
let compareGroup = null
let treeProto = null
const treeLoadState = ref('loading') // loading | ok | fallback
let treeLoadAttempt = 0
let treeLoading = false
let treeRetryTimer = 0
let treeRetryOnFocus = null
const TREE_ASSET_PATHS = [
  '/models/tree_foliage/bough_a.png',
  '/models/tree_foliage/bough_b.png',
  '/models/tree_foliage/bough_c.png',
  '/models/tree_foliage/bark.png',
]
const TREE_TEXTURE_TIMEOUT_MS = 8000
let pathGroup = null
let markerGroup = null
let searchGroup = null
let searchAnim = 0
let animId = 0
let observer = null
let pathRevealTimer = 0

// replay-only scene objects (built lazily, kept out of the normal path)
let droneGroup = null
let droneRig = null
let droneTrail = null
let birdObjects = []
let birdMotion = null
let dust = null
let sceneDecor = null
let playbackModel = null
let planShow = null
let planStartedAt = 0
let planElapsed = 0
let planLastUi = 0
let planSmoothShown = false
let replayTime = 0
let replayLastUi = 0
let replaySnapCam = true
let replayCues = []
let savedCamera = null
let savedViewMode = 'global'
// Replay bird-ops layer (forecast tracks + closest pass + hover marker + live
// tether/halo). Built per replay start, hidden outside replay.
let birdOpsGroup = null
const birdOps = { tether: null, halo: null, tags: new Map(), threat: [], hotspots: [] }
const replayAlert = ref(null)
const camLook = new THREE.Vector3()
const DRONE_Y_OFFSET = 1.02
// Visual flight rig state: the smooth spline gives analytic target motion;
// yaw/pitch/roll/rotor RPM are additionally damped so manoeuvres feel like a
// real airframe instead of a model snapped to the next waypoint.
const replayFlight = reactive({
  initialized: false,
  yaw: 0,
  pitch: 0,
  roll: 0,
  rotorRpm: 0.85,
  camHeading: 0,
  camOrbit: 0,
  camAz: 0,
  watchId: null,
  watchAng: null,
  watchPose: false,
  poseX: null,
  poseY: null,
  poseZ: null,
  poseWatch: false,
  snaps: 0,
  hoverPhase: 0,
})
let replayCamFov = 42

const segments = computed(() => data.value?.decision?.segments ?? [])

const directDist = computed(() => {
  if (!start.value || !goal.value) return null
  return Math.hypot(goal.value[0] - start.value[0], goal.value[1] - start.value[1])
})

const failureTitle = computed(() => {
  const map = {
    BATTERY: '电量不足',
    WIND: '风场超出机体能力',
    DYNAMIC: '飞鸟冲突未消解（悬停等待）',
    CLEARANCE: '安全净空不足',
    DYNAMICS: '动力学超限',
    NO_SOLUTION: '无可用航路（返航）',
    PERCEPTION: '感知受限规划失败（返航）',
  }
  return map[data.value?.failure_code] || (data.value?.metrics?.success ? '任务不可行' : '任务失败')
})

const verdict = computed(() => {
  const d = data.value
  if (!d) return null
  if (d.outcome === 'COMPLETE') return { text: d.outcome_label || '任务成功', cls: 'ok' }
  if (d.outcome === 'RETURN') return { text: d.outcome_label || '中止任务并返航', cls: 'bad' }
  if (d.outcome === 'HOVER') return { text: d.outcome_label || '悬停等待', cls: 'warn' }
  return { text: d.outcome_label || '任务失败', cls: 'bad' }
})

const lastDelta = computed(() => {
  const cur = data.value?.metrics
  const prev = history.value[1]
  if (!cur || !prev) return null
  const parts = []
  const add = (label, c, p, unit, digits = 1) => {
    if (c === null || c === undefined || p === null || p === undefined) return
    const d = Number(c) - Number(p)
    if (!Number.isFinite(d)) return
    parts.push(`${label} ${d >= 0 ? '+' : ''}${d.toFixed(digits)} ${unit}`)
  }
  add('净空', cur.min_clearance, prev.clearance, 'm', 2)
  add('路径', cur.path_length, prev.path, 'm', 1)
  add('时间', cur.flight_time, prev.time, 's', 1)
  add('能耗', cur.energy, prev.energy, 'Wh', 2)
  add('电量', cur.battery_pct, prev.battery, '%', 1)
  return parts.length ? parts.join(' · ') : null
})

const canReplay = computed(() => {
  const d = data.value
  return !!(d && d.outcome === 'COMPLETE' && Array.isArray(d.timeline) && d.timeline.length > 1)
})

const replayState = computed(() => {
  if (!replay.active) return 'idle'
  if (replay.playing) return 'playing'
  return playT.value >= replay.duration - 0.05 ? 'done' : 'paused'
})

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

const BEHAVIOR_CN = { CRUISE: '巡航', DETOUR: '绕行', CLIMB: '爬升', HOVER: '悬停', RETURN: '返航 / 中止' }
const REASON_CN = {
  'clearance below safety distance': '净空低于安全距离',
  'danger-level risk': '危险级风险（TTC 或净空超限）',
  'warning-level risk': '警告级风险（接近安全阈值）',
  'clearance ok': '净空充足',
  'no safe plan': '无可行航路',
}

function fmt(v, unit = '') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return unit ? `${v} ${unit}` : String(v)
}

function fmtBool(v) {
  if (v === null || v === undefined) return '—'
  return v ? '是' : '否'
}

function behaviorCn(b) {
  return BEHAVIOR_CN[b] || b
}

function reasonCn(r) {
  return REASON_CN[r] || r || ''
}

function segTime(s) {
  if (!s || s[0] === s[1]) return '未执行'
  return `${s[0].toFixed(1)} → ${s[1].toFixed(1)} s`
}

function coords(p) {
  if (!p) return '未设置'
  return `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`
}

function makeLabel(text, x, y, z, color = '#122631') {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  // light pill label so map annotations match the bright UI
  ctx.save()
  ctx.shadowColor = 'rgba(10, 30, 45, 0.28)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 2
  ctx.beginPath()
  ctx.roundRect(4, 8, 248, 48, 16)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.fill()
  ctx.restore()
  ctx.beginPath()
  ctx.roundRect(4, 8, 248, 48, 16)
  ctx.strokeStyle = 'rgba(20, 48, 65, 0.26)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  // Auto-shrink long captions so titles like "最小净空 9.19 m · 树 #3" never clip
  // in the fixed 256 px pill; short labels keep the original 31 px weight.
  const chars = [...String(text)].length
  const fontSize = chars <= 7 ? 31 : Math.max(15, Math.floor((31 * 7) / chars))
  ctx.font = `bold ${fontSize}px Microsoft YaHei`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // stroke + fill keeps small labels legible after mip-downsampling
  ctx.strokeText(text, 128, 33)
  ctx.fillText(text, 128, 33)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  const sp = new THREE.Sprite(mat)
  sp.position.set(x, y, z)
  sp.scale.set(28, 7, 1)
  sp.renderOrder = 40
  sp.userData.labelSprite = true
  return sp
}

function initScene() {
  const host = stageRef.value
  scene = new THREE.Scene()
  scene.background = makeAlpineSky()
  scene.fog = new THREE.Fog(0xb4cbdc, 720, 1950)

  camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 1, 3000)
  camera.position.set(430, 390, 470)

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // Sun + shadow camera are fixed: cache the shadow map and refresh it on
  // demand (scene rebuilds) or at ~11 Hz during replay for the moving drone.
  // Rendering terrain/trees into the shadow map every frame was the single
  // biggest frame-time cost in the overview/chase views.
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06
  // Render at >=1.5x even on 1x displays: big win for thin branches, shadows
  // and foliage edges (the "mosaic" look at native 1x resolution). While an
  // opaque 2D overlay (top/profile) covers the 3D stage we drop the internal
  // resolution: the 3D frame underneath is only seen during the cross-fade,
  // and the saved fill-rate keeps the replay at 40-60 fps in dense forest.
  const renderBaseScale = Math.min(2.4, Math.max(window.devicePixelRatio || 1, 1.5))
  let renderCurrentScale = renderBaseScale
  let overlayCovering = false
  renderer.setPixelRatio(renderBaseScale)
  renderer.setSize(host.clientWidth, host.clientHeight)
  host.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 60, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  controls.maxPolarAngle = Math.PI * 0.49

  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x3d4a38, 1.15))
  const sun = new THREE.DirectionalLight(0xfff3df, 2.6)
  sun.position.set(-120, 360, 90)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.5
  sun.shadow.camera.left = -280
  sun.shadow.camera.right = 280
  sun.shadow.camera.top = 280
  sun.shadow.camera.bottom = -280
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 900
  scene.add(sun)

  raycaster = new THREE.Raycaster()

  // 20 m scale bar, reference grid and axis triad are builder/debug aids;
  // they are hidden during the cinematic replay so nothing reads as a HUD
  // gizmo planted in the forest.
  sceneDecor = new THREE.Group()
  const barGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-86, 8, -86),
    new THREE.Vector3(-66, 8, -86),
  ])
  const bar = new THREE.Line(barGeo, new THREE.LineBasicMaterial({ color: 0xc8d8e2, depthTest: false }))
  bar.renderOrder = 35
  sceneDecor.add(bar)
  sceneDecor.add(makeLabel('20 m', -76, 18, -86, '#223c4c'))
  const gridHelper = new THREE.GridHelper(400, 8, 0x2a3a48, 0x18242e)
  gridHelper.position.y = 0.6
  sceneDecor.add(gridHelper)
  const axes = new THREE.AxesHelper(60)
  axes.position.set(-200, 1, 200)
  sceneDecor.add(axes)
  scene.add(sceneDecor)

  renderer.domElement.addEventListener('click', onCanvasClick)

  // CC0 rock model (Poly Haven boulder_01)
  new GLTFLoader().load('/models/boulder_01/boulder_01.gltf', (gltf) => {
    rockProto = gltf.scene
    rockProto.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    scatterRocks()
  })

  // procedural 3-D conifer forest (bough cards + trunks + core)
  loadTreeModel()
  treeRetryOnFocus = () => {
    if (treeLoadState.value === 'fallback' && document.visibilityState === 'visible') retryTreeAssets()
  }
  window.addEventListener('focus', treeRetryOnFocus)
  document.addEventListener('visibilitychange', treeRetryOnFocus)
  buildDrone()
  dust = createDustSystem()
  scene.add(dust.points)

  observer = new ResizeObserver(() => {
    if (!renderer) return
    const w = host.clientWidth, h = host.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  })
  observer.observe(host)

  let lastFrame = performance.now()
  let shadowLastAt = 0
  const loop = () => {
    animId = requestAnimationFrame(loop)
    const now = performance.now()
    const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000))
    lastFrame = now
    if (planning.active) {
      advancePlanning()
    } else if (replay.active) {
      advanceReplay(dt)
    } else {
      controls.update()
      if (dust) dust.update(dt, { active: false })
    }
    // moving drone/birds need fresh shadows; paused/static frames reuse the cache
    const covering = replay.active && (replay.view === 'top' || replay.view === 'profile')
    if (covering !== overlayCovering) {
      overlayCovering = covering
      renderCurrentScale = covering ? 1.0 : renderBaseScale
      renderer.setPixelRatio(renderCurrentScale)
      renderer.setSize(host.clientWidth, host.clientHeight)
    }
    setWindTime(now / 1000)
    updateNfzFade()
    updateDynamicLabelScale()
    // moving drone/birds need fresh shadows; paused/static frames and frames
    // hidden under the opaque top/profile overlay reuse the cached shadow map
    if (replay.active && replay.playing && !covering && now - shadowLastAt > 90) {
      renderer.shadowMap.needsUpdate = true
      shadowLastAt = now
    }
    renderer.render(scene, camera)
  }
  window.__uavDebug = debugState
  window.__uavToggle = debugToggle
  loop()
}

function debugState() {
  return {
    mode: mode.value,
    replay: replay.active,
    replayView: replay.view,
    tour: tour.active,
    loading: loading.value,
    dataScenario: data.value?.scenario?.id || null,
    dataOutcome: data.value?.outcome || null,
    dataSeed: data.value?.seed ?? null,
    selectedSegment: selectedSegment.value,
    selectedFinding: selectedFinding.value?.title || null,
    explain: !!explainModel.value,
    compareRows: compare.rows.length,
    path: pathGroup ? pathGroup.children.map((c) => ({ t: c.type, mesh: !!c.isMesh, vis: c.visible, geo: c.geometry?.type || '' })) : null,
    pathVis: pathGroup ? !!pathGroup.visible : null,
    searchBase: searchGroup ? !!searchGroup.visible : null,
    direct: !!directGroup?.visible,
    marker: !!markerGroup?.visible,
    trail: !!droneTrail?.visible,
    birdOps: birdOpsGroup ? !!birdOpsGroup.visible : null,
    birdTracks: birdOps.threat.length,
    birdTether: birdOps.tether ? !!birdOps.tether.visible : null,
    birdHalo: birdOps.halo ? !!birdOps.halo.visible : null,
    birdAlert: replayAlert.value?.text || null,
    watchBird: replayFlight.watchId ?? null,
    sightBird: (() => {
      if (!camera || !replay.active || replayFlight.watchId == null) return null
      const list = birdMotion ? birdMotion.at(playT.value) : birdsAt(data.value, playT.value)
      const b = list.find((x) => x.id === replayFlight.watchId)
      return b ? sightLineClear(camera.position.x, camera.position.y, camera.position.z, b.x, b.y, b.z) : null
    })(),
    planning: planning.active,
    cam: camera && replay.active ? [camera.position.x, camera.position.y, camera.position.z].map((v) => Math.round(v)) : null,
    camPose: replayFlight.poseX != null ? [replayFlight.poseX, replayFlight.poseY, replayFlight.poseZ].map((v) => Math.round(v)) : null,
    poseWatch: !!replayFlight.poseWatch,
    snaps: replayFlight.snaps || 0,
    camAz: Number(replayFlight.camAz) || 0,
    camTerrain: camera && replay.active ? Math.round(terrainAt(camera.position.x, camera.position.z)) : null,
    sample: replay.active && playSample.value ? [playSample.value.x, playSample.value.y, playSample.value.z].map((v) => Math.round(v)) : null,
    sight: camera && replay.active && playSample.value
      ? sightLineClear(camera.position.x, camera.position.y, camera.position.z, playSample.value.x, playSample.value.y + 2.2, playSample.value.z)
      : null,
    xray: xrayCtl
      ? Object.fromEntries(Object.entries(xrayCtl.groups).map(([k, g]) => [k, !!g.visible]))
      : null,
    xraySel: xrayCtl?.groups?.selection ? xrayCtl.groups.selection.children.map((c) => c.type) : null,
  }
}
function debugToggle(name) {
  const map = {
    path: pathGroup, trail: droneTrail, direct: directGroup, marker: markerGroup,
    xrayroot: xrayCtl?.root, corridor: xrayCtl?.groups?.corridor, selection: xrayCtl?.groups?.selection,
    rings: xrayCtl?.groups?.rings, contours: xrayCtl?.groups?.contours, landmarks: xrayCtl?.groups?.landmarks,
  }
  const g = map[name]
  if (g) g.visible = !g.visible
  return g ? g.visible : null
}

function markShadowsDirty() {
  if (renderer) renderer.shadowMap.needsUpdate = true
}

function disposeGroup(group) {
  if (!group) return
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose()
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
      else o.material.dispose()
    }
    if (o.customDepthMaterial) o.customDepthMaterial.dispose()
  })
  scene.remove(group)
}

function buildTerrain(grid) {
  if (terrainMesh) disposeGroup(terrainMesh)
  for (const t of terrainTextures) t.dispose()
  terrainTextures = []
  const N = grid.length
  const extent = data.value?.terrain?.extent || 200
  // 1.5x visual mesh (~1.3 m) keeps ridge silhouettes smooth; simulation grid stays 2 m
  const geo = buildTerrainGeometry(grid, extent, 1.5)
  const { map, bump } = makeTerrainTextures(grid, extent)
  map.anisotropy = 8
  bump.anisotropy = 4
  terrainTextures = [map, bump]

  const mat = new THREE.MeshStandardMaterial({
    map,
    bumpMap: bump,
    bumpScale: 1.7,
    roughness: 0.96,
    metalness: 0.0,
  })
  terrainMesh = new THREE.Mesh(geo, mat)
  terrainMesh.name = 'terrain'
  terrainMesh.receiveShadow = true
  terrainMesh.castShadow = true
  scene.add(terrainMesh)
}

function scheduleTreeRetry(delay = 5000) {
  if (treeRetryTimer) clearTimeout(treeRetryTimer)
  treeRetryTimer = window.setTimeout(() => {
    treeRetryTimer = 0
    if (treeLoadState.value === 'fallback' && data.value?.trees) retryTreeAssets()
  }, delay)
}

function buildTrees(trees) {
  if (treeMesh) {
    disposeGroup(treeMesh)
    treeMesh = null
  }
  if (!trees || !trees.length) return

  // Detailed 3-D conifer forest: bark trunks + layered needle boughs + dark
  // core, built from /models/tree_foliage/* (scripts/make_tree_assets.py).
  if (treeProto && treeProto.boughs) {
    try {
      treeMesh = buildConiferForest(trees, treeProto)
      scene.add(treeMesh)
      treeLoadState.value = 'ok'
      markShadowsDirty()
      return
    } catch (e) {
      console.warn('[trees] conifer build failed; using simplified fallback:', e)
      treeProto = null
      treeLoadState.value = 'fallback'
      scheduleTreeRetry(5000)
    }
  }

  // While the fine assets are still being fetched, keep the stage clean rather
  // than flashing a visibly different low-poly forest for a fraction of a
  // second. The fallback is only for the genuine "assets unavailable" case.
  if (treeLoadState.value === 'loading') return

  // Layered-cone fallback (last resort): three stacked crowns per tree with
  // per-tree green tint variation — clearly stylised, but still a forest.
  const dummy = new THREE.Object3D()
  const rng = (seed) => {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.36, 0.58, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x4a3a28 }),
    trees.length,
  )
  trunk.castShadow = true
  const tiers = [
    { y: 0.36, h: 0.52, r: 1.0, color: 0x3a623e },
    { y: 0.61, h: 0.44, r: 0.74, color: 0x467248 },
    { y: 0.82, h: 0.38, r: 0.48, color: 0x527f50 },
  ]
  const crowns = tiers.map((tier, ti) => {
    const m = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1, 1, 8),
      new THREE.MeshLambertMaterial({ color: tier.color }),
      trees.length,
    )
    m.castShadow = true
    m.userData.tier = ti
    return m
  })
  const tint = new THREE.Color()
  trees.forEach((t, i) => {
    const [x, z, ground, radius, height] = t
    const r = rng((i + 1) * 9176 + 13)
    const yaw = r() * Math.PI * 2
    const rw = radius * (0.94 + r() * 0.14)
    dummy.rotation.set(0, yaw, 0)
    dummy.position.set(x, ground + height * 0.19, z)
    dummy.scale.set(rw * 0.13, height * 0.38, rw * 0.13)
    dummy.updateMatrix()
    trunk.setMatrixAt(i, dummy.matrix)
    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti]
      dummy.position.set(x, ground + height * tier.y, z)
      dummy.scale.set(rw * tier.r, height * tier.h, rw * tier.r)
      dummy.updateMatrix()
      crowns[ti].setMatrixAt(i, dummy.matrix)
      const shade = 0.82 + r() * 0.32
      tint.setRGB(shade * 0.96, shade, shade * 0.92)
      crowns[ti].setColorAt(i, tint)
    }
  })
  trunk.instanceMatrix.needsUpdate = true
  treeMesh = new THREE.Group()
  treeMesh.add(trunk)
  for (const m of crowns) {
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    treeMesh.add(m)
  }
  scene.add(treeMesh)
  markShadowsDirty()
}

function buildSearch(search) {
  if (searchGroup) {
    disposeGroup(searchGroup)
    searchGroup = null
  }
  if (searchAnim) {
    clearTimeout(searchAnim)
    searchAnim = 0
  }
  const order = search?.order ?? []
  if (!order.length) return

  const is3d = search?.mode === '3d'
  const pos = new Float32Array(order.length * 3)
  order.forEach((p, i) => {
    if (is3d) {
      pos[i * 3] = p[0]
      pos[i * 3 + 1] = p[1]
      pos[i * 3 + 2] = p[2]
    } else {
      pos[i * 3] = p[0]
      pos[i * 3 + 1] = heightAt(p[0], p[1]) + 1.5
      pos[i * 3 + 2] = p[1]
    }
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setDrawRange(0, 0)

  const mat = new THREE.PointsMaterial({
    color: 0x2fbfb1,
    size: is3d ? 2.2 : 2.0,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.8,
  })
  searchGroup = new THREE.Points(geo, mat)
  searchGroup.renderOrder = 6
  scene.add(searchGroup)

  const total = order.length
  let shown = 0
  const perFrame = Math.max(1, Math.ceil(total / 100))
  const tick = () => {
    shown = Math.min(total, shown + perFrame)
    geo.setDrawRange(0, shown)
    if (shown < total) searchAnim = setTimeout(tick, 16)
    else searchAnim = 0
  }
  tick()
}

function buildBuildings(buildings) {
  if (buildingMesh) {
    disposeGroup(buildingMesh)
    buildingMesh = null
  }
  if (!buildings || !buildings.length) return
  buildingMesh = buildVillage(buildings)
  scene.add(buildingMesh)
}

function ensureBirdMotion(json = data.value) {
  birdMotion = null
  if (!json?.birds?.length || !json?.timeline?.length) return null
  try {
    const pb = buildPlayback(json)
    birdMotion = buildBirdMotion({
      result: json,
      terrainAt,
      trees: json.trees || [],
      buildings: json.buildings || [],
      droneAt: (t) => sampleFlightAt(pb, t),
      headingAt: (t) => sampleFlightAt(pb, t).heading,
      duration: pb.duration,
    })
  } catch (e) {
    birdMotion = null
    console.warn('[replay] bird motion fallback:', e)
  }
  return birdMotion
}

function buildBirds(birds) {
  if (birdGroup) disposeGroup(birdGroup)
  birdGroup = new THREE.Group()
  birdObjects = []
  if (!birds || !birds.length) {
    scene.add(birdGroup)
    return
  }
  birds.forEach((b, idx) => {
    // Natural raptor / corvid / gull variants; size varies a little per bird.
    let made
    try {
      made = makeBird({ variant: idx % 4 })
    } catch {
      made = makeBird()
    }
    const g = made.group
    g.rotation.order = 'YXZ'
    const scale = 0.92 + ((Number(b.id) * 37) % 7) * 0.035
    g.scale.setScalar(scale)
    const lb = makeLabel(`鸟 #${b.id}`, 0, 8.5, 0, '#7e1f2f')
    lb.scale.set(23, 5.75, 1)
    g.add(lb)

    const spawn = birdMotion?.spawnPosition(b.id)
    const pos = spawn || { x: b.x0, y: b.y0, z: b.z0 }
    const yaw0 = Math.atan2(b.vx || 0, b.vz || 0)
    g.position.set(pos.x, pos.y, pos.z)
    g.rotation.y = yaw0
    birdGroup.add(g)
    birdObjects.push({
      group: g,
      bird: b,
      label: lb,
      wingL: made.wingL,
      wingR: made.wingR,
      wingL2: made.wingL2,
      wingR2: made.wingR2,
      tail: made.tail,
      head: made.head,
      variant: made.variant,
      scale,
      yaw: yaw0,
      bank: 0,
      pitch: 0,
      initialized: false,
    })
  })
  scene.add(birdGroup)
}

function resetBirds() {
  for (const obj of birdObjects) {
    const { group, bird, label, wingL, wingR } = obj
    group.visible = true
    group.scale.setScalar(obj.scale || 1)
    if (label) label.visible = true
    if (wingL) wingL.rotation.z = -0.1
    if (wingR) wingR.rotation.z = 0.1
    if (obj.wingL2) obj.wingL2.rotation.z = -0.06
    if (obj.wingR2) obj.wingR2.rotation.z = 0.06
    if (obj.tail) obj.tail.rotation.x = 0
    if (obj.head) obj.head.rotation.x = 0
    const spawn = birdMotion?.spawnPosition(bird.id)
    const p = spawn || { x: bird.x0, y: bird.y0, z: bird.z0 }
    obj.yaw = Math.atan2(bird.vx || 0, bird.vz || 0)
    obj.bank = 0
    obj.pitch = 0
    obj.initialized = false
    group.position.set(p.x, p.y, p.z)
    group.rotation.set(0, obj.yaw, 0)
  }
}

function syncReplayBirds(t, info = {}) {
  const { dt = 0.016, snap = false } = info
  const list = birdMotion ? birdMotion.at(t) : birdsAt(data.value, t)
  const alive = new Map(list.map((b) => [b.id, b]))
  let ahead = null
  let behind = null
  if (birdMotion && !snap) {
    ahead = new Map(birdMotion.at(t + 0.14).map((b) => [b.id, b]))
    behind = new Map(birdMotion.at(t - 0.14).map((b) => [b.id, b]))
  }
  for (const obj of birdObjects) {
    const { group, bird, label, wingL, wingR } = obj
    const cur = alive.get(bird.id)
    if (!cur) {
      group.visible = false
      if (label) label.visible = false
      continue
    }
    group.visible = true
    if (label) label.visible = false
    const vx = cur.vx || 0
    const vy = cur.vy || 0
    const vz = cur.vz || 0
    const speedH = Math.hypot(vx, vz)
    const yawT = speedH > 0.35 ? Math.atan2(vx, vz) : obj.yaw
    let yawRate = 0
    if (ahead && behind) {
      const a = ahead.get(bird.id)
      const b = behind.get(bird.id)
      if (a && b) {
        const ha = Math.atan2(a.vx || 0, a.vz || 0)
        const hb = Math.atan2(b.vx || 0, b.vz || 0)
        yawRate = angleDelta(ha, hb) / 0.28
      }
    }
    // Bank into the turn like a real bird; pitch from climb/descent.
    const bankT = clampNum(-Math.atan2(yawRate * speedH, 9.81) * 1.35, -0.62, 0.62)
    const pitchT = clampNum(-Math.atan2(vy, Math.max(2.2, speedH)) * 0.85 + 0.05, -0.4, 0.4)
    if (snap || !obj.initialized) {
      obj.yaw = yawT
      obj.bank = bankT
      obj.pitch = pitchT
      obj.initialized = true
    } else {
      obj.yaw = dampAngle(obj.yaw, yawT, 6.5, dt)
      obj.bank = damp(obj.bank, bankT, 4.6, dt)
      obj.pitch = damp(obj.pitch, pitchT, 4.6, dt)
    }

    // Flap bursts alternating with soaring glides; outer feathers lag the
    // inner wing like a real wing beat, and the tail stabilises pitch.
    const seed = Number(bird.id) * 1.37
    const glideCycle = 0.5 + 0.5 * Math.sin(t * 0.52 + seed * 1.9)
    let glide = 0
    if (glideCycle > 0.58) glide = Math.min(1, (glideCycle - 0.58) / 0.22)
    glide = glide * glide * (3 - 2 * glide)
    const freq = 2.1 + (Number(bird.id) % 4) * 0.24
    const ph = t * Math.PI * 2 * freq + seed
    const amp = 0.68 * (1 - 0.78 * glide)
    const flap = Math.sin(ph) * amp
    const up = 0.1 + flap
    if (wingL) wingL.rotation.z = -0.1 - up
    if (wingR) wingR.rotation.z = 0.1 + up
    if (obj.wingL2) obj.wingL2.rotation.z = -0.14 - Math.sin(ph - 0.55) * amp * 0.85
    if (obj.wingR2) obj.wingR2.rotation.z = 0.14 + Math.sin(ph - 0.55) * amp * 0.85
    if (obj.tail) obj.tail.rotation.x = 0.08 + Math.sin(ph + 0.8) * (0.05 + 0.06 * amp)
    if (obj.head) obj.head.rotation.x = -0.04 + Math.sin(ph * 0.5) * 0.025

    group.position.set(cur.x, cur.y, cur.z)
    group.rotation.set(obj.pitch, obj.yaw, obj.bank)
    group.scale.setScalar(obj.scale)
  }
}

function buildPath(path) {
  if (pathGroup) disposeGroup(pathGroup)
  pathGroup = new THREE.Group()
  if (path && path.length > 1) {
    const pts = path.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    const curve = new THREE.CatmullRomCurve3(pts)
    const geo = new THREE.TubeGeometry(curve, Math.max(40, pts.length * 2), 1.1, 8, false)
    const mat = new THREE.MeshBasicMaterial({ color: 0x38e2d0 })
    pathGroup.add(new THREE.Mesh(geo, mat))
  }
  scene.add(pathGroup)
}

const BEHAVIOR_COLORS = {
  CRUISE: 0x38e2d0,
  DETOUR: 0xffd166,
  HOVER: 0xff5d73,
  CLIMB: 0x5aa9e6,
  RETURN: 0xff8a7a,
}

function behaviorAt(t, segments) {
  for (const s of segments || []) {
    if (t >= s[0] && t <= s[1]) return s[2]
  }
  return 'CRUISE'
}

function buildTrajectory(timeline, segments) {
  if (!timeline || timeline.length < 2) return
  const positions = []
  const colors = []
  const tmp = new THREE.Color()
  for (let i = 0; i < timeline.length - 1; i++) {
    const a = timeline[i]
    const b = timeline[i + 1]
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2])
    tmp.setHex(BEHAVIOR_COLORS[behaviorAt(a[3], segments)] ?? 0x38e2d0)
    colors.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })
  pathGroup.add(new THREE.LineSegments(geo, mat))
}

function terrainAt(x, z) {
  const grid = data.value?.terrain?.heights
  if (!grid) return 0
  const N = grid.length
  const extent = data.value.terrain.extent
  const gi = Math.min(N - 1, Math.max(0, Math.round(((x + extent) / (2 * extent)) * (N - 1))))
  const gj = Math.min(N - 1, Math.max(0, Math.round(((z + extent) / (2 * extent)) * (N - 1))))
  return grid[gi][gj]
}

function heightAt(x, z) {
  return terrainAt(x, z) + 3
}

const sleepMs = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))

// Load one fine-tree texture as a blob first: this gives us an explicit abort
// timeout, an HTTP status check and a retry loop. The old direct
// TextureLoader/Promise.all path had no timeout and no retry — a single stalled
// PNG left the console on the low-poly cone fallback for the whole session.
async function loadTreeTextureOnce(path, attempt) {
  let lastErr = null
  for (let k = 0; k < 2; k++) {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), TREE_TEXTURE_TIMEOUT_MS)
    try {
      const res = await fetch(`${path}?attempt=${attempt}-${k}`, {
        cache: 'no-store',
        signal: ctrl.signal,
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      if (blob.size < 2048) throw new Error('empty texture')
      const objUrl = URL.createObjectURL(blob)
      try {
        return await new THREE.TextureLoader().loadAsync(objUrl)
      } finally {
        URL.revokeObjectURL(objUrl)
      }
    } catch (e) {
      lastErr = e
      await sleepMs(320 * (k + 1))
    } finally {
      window.clearTimeout(timer)
    }
  }
  throw lastErr || new Error('tree texture failed')
}

async function loadTreeModel() {
  if (treeLoading || treeProto) return
  treeLoading = true
  if (treeRetryTimer) {
    window.clearTimeout(treeRetryTimer)
    treeRetryTimer = 0
  }
  const attempt = ++treeLoadAttempt
  treeLoadState.value = 'loading'
  try {
    const texs = await Promise.all(TREE_ASSET_PATHS.map((path) => loadTreeTextureOnce(path, attempt)))
    texs.forEach((t) => {
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 8
    })
    const bark = texs[3]
    bark.wrapS = THREE.RepeatWrapping
    bark.wrapT = THREE.RepeatWrapping
    bark.repeat.set(2, 2)
    treeProto = { boughs: texs.slice(0, 3), bark }
    treeLoadState.value = 'ok'
    if (data.value?.trees) buildTrees(data.value.trees)
    markShadowsDirty()
  } catch (e) {
    console.warn('[trees] fine conifer assets unavailable; keeping simplified fallback:', e?.message || e)
    treeLoadState.value = 'fallback'
    if (data.value?.trees) buildTrees(data.value.trees)
    scheduleTreeRetry(8000)
  } finally {
    treeLoading = false
  }
}

function retryTreeAssets() {
  if (treeLoading) return
  treeProto = null
  treeLoadState.value = 'loading'
  loadTreeModel()
}

function scatterRocks() {
  if (!rockProto || !data.value) return
  if (rockGroup) disposeGroup(rockGroup)
  rockGroup = new THREE.Group()

  const placed = []
  for (let i = 0; i < 64 && placed.length < 44; i++) {
    const x = ((i * 97 + 31) % 380) - 190
    const z = ((i * 151 + 17) % 380) - 190
    const y = terrainAt(x, z)
    if (y < 20) continue
    // keep boulders off the village footprints and the NFZ clearances
    if (placed.some(([px, pz]) => Math.hypot(x - px, z - pz) < 16)) continue
    const hitBuilding = (data.value.buildings || []).some(
      (b) => Math.hypot(x - b[0], z - b[1]) < b[3] * 2.2,
    )
    if (hitBuilding) continue
    const hitNfz = (data.value.nfz || []).some(
      (n) => Math.hypot(x - n[0], z - n[1]) < n[2] + 6,
    )
    if (hitNfz) continue
    placed.push([x, z])
    const rock = rockProto.clone(true)
    const s = 2.0 + ((i * 3) % 7) * 0.85
    rock.position.set(x, y + 0.45, z)
    rock.scale.set(s, s * (0.8 + ((i * 5) % 3) * 0.12), s)
    rock.rotation.set(0, i * 1.31, ((i % 5) - 2) * 0.04)
    rock.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    rockGroup.add(rock)
  }
  scene.add(rockGroup)
  markShadowsDirty()
}

function makeNfzWallTexture() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 256
  const ctx = cv.getContext('2d')
  const g = ctx.createLinearGradient(0, 256, 0, 0)
  g.addColorStop(0, 'rgba(255,110,110,0.24)')
  g.addColorStop(0.35, 'rgba(255,110,110,0.10)')
  g.addColorStop(1, 'rgba(255,130,130,0.02)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 256)
  // horizontal scan bands
  for (let y = 10; y < 256; y += 26) {
    ctx.fillStyle = `rgba(255,170,160,${y < 100 ? 0.13 : 0.06})`
    ctx.fillRect(0, y, 512, 2)
  }
  // vertical fence posts / dashed grid
  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = 'rgba(255,130,120,0.24)'
    ctx.fillRect(x, 0, 2, 256)
    for (let y = 22; y < 360; y += 48) ctx.fillRect(x - 2, y, 6, 20)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  return tex
}

// In close replay shots, world-scaled sprite pills (map labels, X-ray pins,
// direct-conflict markers) would fill the screen. Scale them to a constant
// on-screen size while replaying in X-ray; restore their design size elsewhere.
function updateDynamicLabelScale() {
  if (!camera) return
  // Every replay close-up (flight AND X-ray) needs constant-screen-size pills;
  // flight replay used to keep world-size labels, so the new bird/hover tags
  // rendered 200+ px wide in the bird-watch camera.
  const replayClose = replay.active
  const active = replayClose || mode.value === 'xray' || mode.value === 'compare'
  // Close chase: constant ~30 px pills. Scenario overview/compare camera: scale
  // with distance (smaller than the design size) so dense level annotations do
  // not pile up. Flight mode keeps the original cartographic label sizes.
  const k = replayClose ? 0.024 : 0.0115
  const lo = replayClose ? 0.6 : 1.0
  const hi = replayClose ? 6.5 : 4.4
  // Narrow stages (phone / tablet / drawer layout) need larger world-space
  // label pills for the same apparent size; desktop stays unchanged.
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1600
  const boost = vw < 700 ? 1.34 : vw < 1100 ? 1.16 : 1
  const roots = [xrayCtl?.root, directGroup, markerGroup, compareGroup, nfzGroup, birdOpsGroup]
  // Natural bird model labels ("鸟 #1") duplicate the X-ray prediction tags and
  // stack up in the narrow corridor; hide them in X-ray/compare overview. In
  // flight replay syncReplayBirds owns their visibility, so leave that path alone.
  if (birdGroup && !replay.active) {
    birdGroup.traverse((o) => {
      if (o.isSprite && o.userData.labelSprite) o.visible = !active
      else if (o.isSprite && !o.userData.labelSprite) o.visible = !active
    })
  }
  for (const root of roots) {
    if (!root) continue
    root.traverse((o) => {
      if (!o.isSprite || !o.userData.labelSprite) return
      if (!o.userData.baseScale) o.userData.baseScale = [o.scale.x, o.scale.y]
      if (active) {
        const d = camera.position.distanceTo(o.position)
        const h = clampNum(d * k, lo, hi) * boost
        o.scale.set(h * 4, h, 1)
        o.userData.dynamicLabel = true
      } else if (o.userData.dynamicLabel) {
        const [bx, by] = o.userData.baseScale
        o.scale.set(bx, by, 1)
        o.userData.dynamicLabel = false
      }
    })
  }
}

function buildNFZ(zones) {
  if (nfzGroup) {
    nfzGroup.userData?.wallTex?.dispose()
    disposeGroup(nfzGroup)
    nfzGroup = null
  }
  nfzFadeItems = []
  if (!zones || !zones.length || !scene) return
  nfzGroup = new THREE.Group()
  const wallTex = makeNfzWallTexture()
  nfzGroup.userData.wallTex = wallTex
  // v4.9: a no-fly zone should read as a boundary + ground footprint, not a
  // giant red column swallowing the route. Walls are low-opacity and fade with
  // camera distance; the ground fill/ring carries the semantic.
  const NFZ_H = 54
  for (const [x, z, r] of zones) {
    const y = terrainAt(x, z)
    const wallMat = new THREE.MeshBasicMaterial({
      map: wallTex,
      color: 0xffb3aa,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, NFZ_H, 48, 1, true), wallMat)
    cyl.position.set(x, y + NFZ_H / 2, z)
    cyl.renderOrder = 2
    nfzGroup.add(cyl)
    nfzFadeItems.push({ mat: wallMat, base: 0.48, pos: new THREE.Vector3(x, y + NFZ_H / 2, z) })

    // ground footprint: soft fill + crisp boundary ring
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xff9b90, side: THREE.DoubleSide, transparent: true, opacity: 0.07, depthWrite: false,
    })
    const fill = new THREE.Mesh(new THREE.CircleGeometry(Math.max(1, r), 64), fillMat)
    fill.rotation.x = -Math.PI / 2
    fill.position.set(x, y + 0.85, z)
    fill.renderOrder = 2
    nfzGroup.add(fill)
    nfzFadeItems.push({ mat: fillMat, base: 0.07, pos: new THREE.Vector3(x, y, z) })

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf06f68, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
    const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(1, r - 0.9), r, 64), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, y + 1.0, z)
    ring.renderOrder = 3
    nfzGroup.add(ring)
    nfzFadeItems.push({ mat: ringMat, base: 0.72, pos: new THREE.Vector3(x, y, z) })

    const innerMat = new THREE.MeshBasicMaterial({ color: 0xff9b8d, side: THREE.DoubleSide, transparent: true, opacity: 0.26, depthWrite: false })
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.5, r - 2.0), Math.max(0.8, r - 1.4), 64),
      innerMat,
    )
    inner.rotation.x = -Math.PI / 2
    inner.position.set(x, y + 1.0, z)
    nfzGroup.add(inner)

    // thin top rim keeps the volume readable without a solid wall of red
    const topMat = new THREE.MeshBasicMaterial({ color: 0xff9b90, side: THREE.DoubleSide, transparent: true, opacity: 0.18, depthWrite: false })
    const top = new THREE.Mesh(new THREE.RingGeometry(Math.max(1, r - 0.9), r, 64), topMat)
    top.rotation.x = -Math.PI / 2
    top.position.set(x, y + NFZ_H, z)
    nfzGroup.add(top)
    nfzFadeItems.push({ mat: topMat, base: 0.18, pos: new THREE.Vector3(x, y + NFZ_H, z) })

    const lb = makeLabel('禁飞区', x, y + NFZ_H + 4, z, '#8a3434')
    lb.scale.set(18, 4.5, 1)
    nfzGroup.add(lb)
  }
  scene.add(nfzGroup)
}

function updateNfzFade() {
  if (!nfzFadeItems.length || !camera) return
  const boost = mode.value === 'xray' ? 1.15 : 1
  for (const it of nfzFadeItems) {
    const d = camera.position.distanceTo(it.pos)
    const f = clampNum(1.35 - (d - 70) / 220, 0.44, 1)
    it.mat.opacity = it.base * boost * f
  }
}

function hitsStaticObstacle(x, y, z) {
  for (const t of data.value?.trees || []) {
    const [ox, oz, ground, radius, height] = t
    if (Math.hypot(x - ox, z - oz) < radius && y > ground && y < ground + height) return true
  }
  for (const b of data.value?.buildings || []) {
    const [ox, oz, ground, radius, height] = b
    if (Math.hypot(x - ox, z - oz) < radius && y > ground && y < ground + height) return true
  }
  for (const n of data.value?.nfz || []) {
    if (Math.hypot(x - n[0], z - n[1]) < n[2]) return true
  }
  return false
}

function buildDirect() {
  if (directGroup) disposeGroup(directGroup)
  directGroup = new THREE.Group()
  const s = start.value
  const g = goal.value
  if (!s || !g) return

  const sy = terrainAt(s[0], s[1]) + form.agl
  const gy = terrainAt(g[0], g[1]) + form.agl

  // sample the straight line for terrain / tree / building / NFZ collisions
  let hit = null
  for (let i = 0; i <= 300; i++) {
    const t = i / 300
    const x = s[0] + (g[0] - s[0]) * t
    const z = s[1] + (g[1] - s[1]) * t
    const y = sy + (gy - sy) * t
    if (y < terrainAt(x, z) || hitsStaticObstacle(x, y, z)) {
      hit = [x, y, z]
      break
    }
  }
  const ex = explainModel.value?.direct
  if (ex) hit = ex.hit || null

  const geo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(s[0], sy, s[1]),
    new THREE.Vector3(g[0], gy, g[1]),
  ])
  const mat = new THREE.LineDashedMaterial({
    color: 0xff5d73, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.85, depthTest: false,
  })
  const line = new THREE.Line(geo, mat)
  line.computeLineDistances()
  line.renderOrder = 12
  directGroup.add(line)

  if (hit) {
    const hgeo = new THREE.SphereGeometry(2.4, 12, 12)
    const hmat = new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false })
    const hm = new THREE.Mesh(hgeo, hmat)
    hm.position.set(hit[0], hit[1], hit[2])
    hm.renderOrder = 16
    directGroup.add(hm)
    let text = '直飞会撞'
    if (ex) {
      if (ex.blockedBy === 'NFZ') text = '直飞穿越禁飞区'
      else if (ex.blockedBy === 'TERRAIN') text = '直飞撞山'
      else if (ex.blockedBy === 'TREE' || ex.blockedBy === 'BUILDING') {
        const mc = Number(ex.minClearance)
        text = Number.isFinite(mc) ? `直飞冲突 · 净空 ${mc.toFixed(1)} m` : '直飞会撞'
      } else if (Number.isFinite(Number(ex.minClearance))) {
        text = `直飞冲突 · 净空 ${Number(ex.minClearance).toFixed(1)} m`
      }
    }
    const label = makeLabel(text, hit[0], hit[1] + 9, hit[2], '#7e1f2f')
    label.scale.set(32, 8, 1)
    directGroup.add(label)
  }

  scene.add(directGroup)
}

function buildMarkers() {
  if (markerGroup) disposeGroup(markerGroup)
  markerGroup = new THREE.Group()
  const make = (p, color, y) => {
    if (!p) return
    const geo = new THREE.SphereGeometry(3.4, 16, 16)
    const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false })
    const m = new THREE.Mesh(geo, mat)
    m.renderOrder = 20
    m.position.set(p[0], y ?? heightAt(p[0], p[1]), p[1])
    markerGroup.add(m)
  }
  const pathPts = data.value?.path ?? []
  const sy = pathPts.length ? pathPts[0][1] : undefined
  const gy = pathPts.length ? pathPts[pathPts.length - 1][1] : undefined
  make(start.value, 0x3ddc97, sy)
  make(goal.value, 0xff5d73, gy)
  if (start.value) markerGroup.add(makeLabel('起点/Home', start.value[0] - 8, (sy ?? heightAt(...start.value)) + 14, start.value[1], '#05543a'))
  if (goal.value) markerGroup.add(makeLabel('终点', goal.value[0] + 8, (gy ?? heightAt(...goal.value)) + 14, goal.value[1], '#8a2323'))

  const traj = data.value?.trajectory ?? []
  if (traj.length) {
    let top = traj[0]
    for (const p of traj) if (p[1] > top[1]) top = p
    markerGroup.add(makeLabel(`最高 ${top[1].toFixed(0)} m`, top[0] + 18, top[1] + 20, top[2], '#5e3b00'))
  }
  scene.add(markerGroup)
}

function hazardAt(x, z) {
  for (const t of data.value?.trees || []) {
    if (Math.hypot(x - t[0], z - t[1]) < t[3] + 1) return '树冠'
  }
  for (const b of data.value?.buildings || []) {
    if (Math.hypot(x - b[0], z - b[1]) < b[3] + 1) return '建筑'
  }
  for (const n of data.value?.nfz || []) {
    if (Math.hypot(x - n[0], z - n[1]) < n[2]) return '禁飞区'
  }
  return ''
}

function onCanvasClick(event) {
  if (!pickMode.value || !terrainMesh) return
  const rect = renderer.domElement.getBoundingClientRect()
  const mouse = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  )
  raycaster.setFromCamera(mouse, camera)
  const hits = raycaster.intersectObject(terrainMesh)
  if (!hits.length) return
  const p = hits[0].point
  const hazard = hazardAt(p.x, p.z)
  if (hazard) {
    error.value = `所选点位于${hazard}内，请换一个位置（起点同时是 Home/返航点）。`
    return
  }
  error.value = ''
  if (pickMode.value === 'start') start.value = [p.x, p.z]
  else goal.value = [p.x, p.z]
  pickMode.value = null
  buildMarkers()
}

function buildDrone() {
  if (droneGroup) {
    scene.remove(droneGroup)
    disposeGroup(droneGroup)
  }
  droneRig = buildQuadrotor()
  droneGroup = droneRig.group
  droneGroup.visible = false
  scene.add(droneGroup)
}

// Height above the terrain / tree canopy that keeps the chase camera out of
// geometry while it swings around the UAV.
function cameraClearY(x, z, baseY) {
  let y = Math.max(baseY, terrainAt(x, z) + 6.5)
  for (const t of data.value?.trees || []) {
    const [tx, tz, ground, radius, height] = t
    if (Math.hypot(x - tx, z - tz) < radius + 2.2) {
      y = Math.max(y, ground + height + 3.5)
    }
  }
  for (const b of data.value?.buildings || []) {
    const [bx, bz, ground, radius, height] = b
    if (Math.hypot(x - bx, z - bz) < radius + 2.2) {
      y = Math.max(y, ground + height + 3.5)
    }
  }
  return y
}

function disposeReplayTrail() {
  if (!droneTrail) return
  scene.remove(droneTrail)
  droneTrail.geometry.dispose()
  droneTrail.material.dispose()
  droneTrail = null
}

function buildReplayTrail() {
  disposeReplayTrail()
  const tl = data.value?.timeline || []
  if (tl.length < 2) return
  const arr = new Float32Array(tl.length * 3)
  for (let i = 0; i < tl.length; i++) {
    arr[i * 3] = tl[i][0]
    arr[i * 3 + 1] = tl[i][1]
    arr[i * 3 + 2] = tl[i][2]
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
  geo.setDrawRange(0, 0)
  const mat = new THREE.LineBasicMaterial({ color: 0x6ff0e2, transparent: true, opacity: 0.8 })
  droneTrail = new THREE.Line(geo, mat)
  droneTrail.renderOrder = 16
  droneTrail.frustumCulled = false
  scene.add(droneTrail)
}

// ---------------------------------------------------------------------------
// Replay bird-ops layer: forecast tracks, closest-pass pins, hover markers and
// a live drone↔bird tether. This is what makes "bird blocks the route / drone
// waits to let it pass" readable in the 3D replay (the old replay only showed
// tiny raven meshes and a cut to a small 2D map at hover).
// ---------------------------------------------------------------------------
function disposeBirdOps() {
  if (!birdOpsGroup) return
  scene.remove(birdOpsGroup)
  birdOpsGroup.traverse((o) => {
    if (o.geometry) o.geometry.dispose?.()
    if (o.material) {
      if (o.material.map) o.material.map.dispose?.()
      o.material.dispose?.()
    }
  })
  birdOpsGroup = null
  birdOps.tether = null
  birdOps.halo = null
  birdOps.tags = new Map()
  birdOps.threat = []
  birdOps.hotspots = []
}

function buildBirdOps() {
  disposeBirdOps()
  const birds = data.value?.birds || []
  const tl = data.value?.timeline || []
  const duration = tl.length ? Number(tl[tl.length - 1][3]) : playbackModel?.duration || 0
  if (!birds.length || !tl.length || !playbackModel || duration <= 0) return
  const g = new THREE.Group()
  g.name = 'birdOps'
  birdOpsGroup = g
  const hoverBirdIds = new Set((data.value?.dynamic?.hover_log || []).map((h) => Number(h.bird_id)))
  const birdsAtT = (tt) => (birdMotion ? birdMotion.at(tt) : birdsAt(data.value, tt))
  const sampleDrone = (t) => {
    if (t <= tl[0][3]) return tl[0]
    for (let i = 1; i < tl.length; i++) {
      if (tl[i][3] >= t) {
        const a = tl[i - 1]
        const b = tl[i]
        const f = b[3] > a[3] ? (t - a[3]) / (b[3] - a[3]) : 0
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, t]
      }
    }
    return tl[tl.length - 1]
  }
  for (const b of birds) {
    const t0 = Math.max(0, Number(b.spawn_t) || 0)
    if (t0 >= duration) continue
    // Actual visual track (birdMotion) and its closest approach to the real
    // route — this is the same path the raven models fly in replay.
    let best = { d: Infinity }
    const trackPts = []
    for (let t = Math.max(0, t0 - 1); t <= duration; t += 0.4) {
      const cur = birdsAtT(t).find((x) => x.id === b.id)
      if (!cur) continue
      trackPts.push(new THREE.Vector3(cur.x, cur.y, cur.z))
      if (t < t0) continue
      const u = sampleDrone(t)
      const d = Math.hypot(cur.x - u[0], cur.y - u[1], cur.z - u[2])
      if (d < best.d) best = { d, t, x: cur.x, y: cur.y, z: cur.z }
    }
    if (trackPts.length < 2 || !Number.isFinite(best.d)) continue
    const threat = best.d < 34 || hoverBirdIds.has(Number(b.id))
    if (!threat) continue
    const threatRec = { id: b.id, best, track: null, pin: null, label: null, ring: null }
    birdOps.threat.push(threatRec)
    // forecast track (the bird's real motion, including its evasion orbit)
    const trackGeo = new THREE.BufferGeometry().setFromPoints(trackPts)
    const track = new THREE.Line(trackGeo, new THREE.LineDashedMaterial({
      color: 0xff9a3c, dashSize: 4.5, gapSize: 3, transparent: true, opacity: 0.72, depthWrite: false,
    }))
    track.computeLineDistances()
    track.renderOrder = 24
    g.add(track)
    threatRec.track = track
    // closest-approach pin + label (small: the live halo + tether carry the focus)
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false, transparent: true, opacity: 0.82 }),
    )
    dot.position.set(best.x, best.y, best.z)
    dot.renderOrder = 32
    g.add(dot)
    threatRec.pin = dot
    const pinLabel = makeLabel(`鸟#${b.id} 最近 ${best.d.toFixed(1)} m`, best.x, best.y + 6.5, best.z, '#8a2323')
    pinLabel.scale.set(24, 6, 1)
    g.add(pinLabel)
    threatRec.label = pinLabel
    // conflict hotspot on the ground under the closest pass (makes the "route
    // is blocked here" spot readable from a high/3rd-person angle)
    const ringGeo = new THREE.RingGeometry(6.4, 7.8, 40)
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xff9a3c, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    }))
    ring.rotation.x = -Math.PI / 2
    ring.position.set(best.x, terrainAt(best.x, best.z) + 1.4, best.z)
    ring.renderOrder = 21
    g.add(ring)
    threatRec.ring = ring
    // live "飞鸟 #N" tag, shown only for the currently watched bird
    const tag = makeLabel(`飞鸟 #${b.id}`, best.x, best.y + 8, best.z, '#7e1f2f')
    tag.scale.set(22, 5.5, 1)
    tag.visible = false
    g.add(tag)
    birdOps.tags.set(b.id, tag)
  }
  // hover "wait for the bird" rings + duration tags
  for (const h of playbackModel.hovers || []) {
    const p = sampleDrone(h.t_hover)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.15, 6, 30),
      new THREE.MeshBasicMaterial({ color: 0xffb23e, transparent: true, opacity: 0.9, depthTest: false }),
    )
    ring.rotation.x = Math.PI / 2
    ring.position.set(p[0], p[1] + 0.6, p[2])
    ring.renderOrder = 33
    g.add(ring)
    const dur = Math.max(1, Math.round(h.t1 - h.t_hover))
    const lb = makeLabel(`悬停让行 ${dur} s`, p[0], p[1] + 9, p[2], '#8a4b0c')
    lb.scale.set(26, 6.5, 1)
    g.add(lb)
    birdOps.hotspots.push({ t: h.t_hover, t0: h.t_hover, t1: h.t1, ring, label: lb })
  }
  // live tether drone ↔ nearest bird
  const tGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
  const tether = new THREE.Line(tGeo, new THREE.LineBasicMaterial({
    color: 0xffb054, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false,
  }))
  tether.frustumCulled = false
  tether.renderOrder = 33
  tether.visible = false
  g.add(tether)
  // billboard ring around the threatened bird (reads through trees/terrain)
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(1.55, 2.15, 28),
    new THREE.MeshBasicMaterial({ color: 0xffa63d, transparent: true, opacity: 0.92, depthTest: false, side: THREE.DoubleSide, depthWrite: false }),
  )
  halo.visible = false
  halo.renderOrder = 34
  g.add(halo)
  birdOps.tether = tether
  birdOps.halo = halo
  scene.add(g)
}

function updateBirdOps(f, t, birdsNow, hoverBird, nearest, activeHover) {
  if (!birdOpsGroup) return
  birdOpsGroup.visible = replay.active
  if (!replay.active) return
  const target = hoverBird || (nearest && nearest.d < 34 ? nearest : null)
  const targetId = target ? target.id : null
  // Closest-pass pins / "最近 X m" labels / ground hotspot rings only for the
  // bird currently in focus; the other forecast tracks stay as faint context.
  // (Showing every threat pin + every hover tag at once buried the drone.)
  for (const th of birdOps.threat) {
    const isTarget = targetId === th.id
    if (th.pin) th.pin.visible = isTarget
    if (th.label) th.label.visible = isTarget
    if (th.ring) th.ring.visible = isTarget
    if (th.track) th.track.material.opacity = isTarget ? 0.9 : 0.36
  }
  if (target) {
    const dist = Math.hypot(target.x - f.x, target.y - f.y, target.z - f.z)
    const arr = birdOps.tether.geometry.attributes.position.array
    arr[0] = f.x; arr[1] = f.y + 0.9; arr[2] = f.z
    arr[3] = target.x; arr[4] = target.y; arr[5] = target.z
    birdOps.tether.geometry.attributes.position.needsUpdate = true
    const hot = dist < 12
    birdOps.tether.material.color.setHex(hot ? 0xff4d5e : 0xffb054)
    birdOps.tether.material.opacity = hot ? 0.95 : 0.82
    birdOps.tether.visible = true
    birdOps.halo.visible = true
    birdOps.halo.position.set(target.x, target.y, target.z)
    if (camera) birdOps.halo.quaternion.copy(camera.quaternion)
    const s = 1 + 0.12 * Math.sin(t * 5.2)
    birdOps.halo.scale.set(s, s, 1)
    birdOps.halo.material.color.setHex(hot ? 0xff4d5e : 0xffa63d)
    for (const [id, tag] of birdOps.tags) {
      tag.visible = id === target.id
      if (tag.visible) tag.position.set(target.x, target.y + 7.6, target.z)
    }
  } else {
    birdOps.tether.visible = false
    birdOps.halo.visible = false
    for (const tag of birdOps.tags.values()) tag.visible = false
  }
  for (const hs of birdOps.hotspots) {
    // Only the hover that is active (or about to start / just finished) shows
    // its ring + "悬停让行 X s" tag; otherwise 3 hovers stack on top of each other.
    const near = t >= (hs.t0 ?? hs.t) - 6 && t <= (hs.t1 ?? hs.t + 6) + 3
    hs.ring.visible = near
    hs.label.visible = near
    if (!near) continue
    const active = activeHover && Math.abs(hs.t - activeHover.t_hover) < 0.01
    const s = active ? 1 + 0.16 * Math.sin(t * 6.2) : 1
    hs.ring.scale.set(s, s, 1)
    hs.ring.material.opacity = active ? 0.95 : 0.55
  }
}

const clampNum = (v, a, b) => Math.min(b, Math.max(a, v))
function angleDelta(target, current) {
  let d = target - current
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}
function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt))
}
function dampAngle(current, target, rate, dt) {
  return current + angleDelta(target, current) * (1 - Math.exp(-rate * dt))
}

// True when the straight camera→drone sight line stays above terrain. A ridge
// between camera and UAV is what "camera blocked by the mountain" really is —
// raising only the camera position above its own xz (cameraClearY) cannot fix
// that, the sight line still cuts through the slope.
function sightLineClear(camX, camY, camZ, tx, ty, tz, margin = 1.6) {
  const steps = 16
  for (let i = 1; i < steps; i++) {
    const u = i / steps
    const x = camX + (tx - camX) * u
    const z = camZ + (tz - camZ) * u
    const y = camY + (ty - camY) * u
    if (terrainAt(x, z) + margin > y) return false
  }
  return true
}

function chasePoseAt(f, info, az = 0, lift = 0) {
  // Three-quarter chase camera behind and above the drone, with a lower,
  // closer approach for take-off/landing and a slow orbit while hovering.
  // `az` rotates the whole rig around the drone (radians) so an opening beside
  // a peak can swing to the valley side instead of sitting behind the ridge.
  const { agl, hovering, takeoff, landing, t, speedH } = info
  const ch = replayFlight.camHeading + az
  const hx = Math.sin(ch)
  const hz = Math.cos(ch)
  const rx = hz
  const rz = -hx
  let behind, side, camH, lookAhead, lookY
  if (landing) {
    const k = clampNum(agl / 12, 0, 1)
    behind = 16.5 + 5.5 * k
    side = 6.5
    camH = Math.max(4.8, 4.8 + agl * 0.9)
    lookAhead = 0
    lookY = 0.9 - 0.25 * k
  } else if (takeoff) {
    // Stay above the canopy for the opening climb so the camera reads the
    // valley instead of sitting inside the nearest spruce crown.
    behind = 24 + Math.min(agl, 18) * 0.35
    side = 9.5
    camH = 24 + agl * 0.9
    lookAhead = 3
    lookY = 1.5
  } else if (hovering) {
    behind = 25
    side = 12
    camH = 14 + Math.min(agl, 40) * 0.25
    lookAhead = 0
    lookY = 1.0
  } else {
    const sp = clampNum(speedH, 0, 14)
    behind = 24 + sp * 0.95
    side = 10.5 + Math.min(2.5, sp * 0.18)
    camH = 12 + Math.min(agl, 40) * 0.34 + Math.max(0, 24 - agl) * 1.9
    lookAhead = 9 + sp * 1.35
    lookY = 1.5
  }
  /// A big side/front swing should keep the UAV closer to frame centre.
  lookAhead *= Math.max(0.25, 1 - Math.abs(az) / 1.9)
  const camX = f.x - hx * behind + rx * side
  const camZ = f.z - hz * behind + rz * side
  let camY = cameraClearY(camX, camZ, f.y + camH + lift)
  // small wind/handheld breathing so the shot never feels locked to a rail
  camY += (Math.sin(t * 1.15 + 0.4) * 0.16 + Math.sin(t * 2.6 + 1.1) * 0.06) * (landing ? 0.35 : 1)
  camY = Math.max(camY, terrainAt(camX, camZ) + 5.2)
  return {
    camX,
    camY,
    camZ,
    lx: f.x + hx * lookAhead,
    ly: f.y + lookY,
    lz: f.z + hz * lookAhead,
    elev: f.y + camH,
  }
}

// Side-on "bird watch" rig: frames the UAV and the threatened bird together
// (the old auto director cut to a small 2D top map at hover). Candidates orbit
// the UAV↔bird midpoint starting from the side nearest the current camera, so
// the move is a smooth pan around the pair; falls back to the normal chase if
// no clear sight line exists.
function birdWatchPose(f, info, bird) {
  if (!bird || !camera) return null
  const mx = f.x * 0.55 + bird.x * 0.45
  const my = (f.y + 1.5) * 0.55 + (bird.y + 1.0) * 0.45 + 1.6
  const mz = f.z * 0.55 + bird.z * 0.45
  const dist = Math.hypot(bird.x - f.x, bird.y - f.y, bird.z - f.z)
  const R = clampNum(23 + dist * 1.65, 27, 56)
  const camH = 9 + Math.min(info.agl || 12, 40) * 0.22
  const brg = Math.atan2(bird.x - f.x, bird.z - f.z)
  const curAng = Math.atan2(camera.position.x - mx, camera.position.z - mz)
  // Always look from the side of the UAV↔bird pair (perpendicular to their
  // bearing) so the two never overlap along the view axis; keep the previous
  // side as long as it is clear to avoid a 180° flip.
  const sideA = brg + Math.PI / 2
  const sideB = brg - Math.PI / 2
  const ref = replayFlight.watchAng != null ? replayFlight.watchAng : curAng
  const firstSide = Math.abs(angleDelta(sideA, ref)) <= Math.abs(angleDelta(sideB, ref)) ? sideA : sideB
  const secondSide = firstSide === sideA ? sideB : sideA
  const cand = [
    { a: firstSide }, { a: secondSide },
    { a: firstSide + 0.45 }, { a: firstSide - 0.45 },
    { a: secondSide + 0.45 }, { a: secondSide - 0.45 },
    { a: brg + Math.PI }, { a: brg }, { a: brg + 2.35 }, { a: brg - 2.35 },
  ]
  for (const { a } of cand) {
    const camX = mx + Math.sin(a) * R
    const camZ = mz + Math.cos(a) * R
    let camY = cameraClearY(camX, camZ, my + camH)
    camY = Math.max(camY, terrainAt(camX, camZ) + 5.2)
    if (!sightLineClear(camX, camY, camZ, f.x, f.y + 1.6, f.z)) continue
    if (!sightLineClear(camX, camY, camZ, bird.x, bird.y, bird.z)) continue
    if (!sightLineClear(camX, camY, camZ, mx, my, mz, 0.8)) continue
    replayFlight.camAz = 0
    replayFlight.watchAng = a
    return { camX, camY, camZ, lx: mx, ly: my, lz: mz, elev: my + camH, watch: true }
  }
  replayFlight.watchAng = null
  return null
}

function chasePose(f, info) {
  const targetY = f.y + 2.2
  // Auto bird-watch framing takes priority while a threatened bird is near;
  // manual 3D view keeps the classic behind-the-UAV rig.
  if (info.birdFocus) {
    const w = birdWatchPose(f, info, info.birdFocus)
    if (w) return w
  }
  const prevAz = Number(replayFlight.camAz) || 0
  // Candidate rig azimuths: nominal behind-the-UAV shot first, then swing
  // around to either side. Among clear candidates prefer the smallest swing and
  // the lowest camera (a side that sits on the valley floor beats one that has
  // to climb the mountain shoulder), with hysteresis on the previous choice.
  const seen = new Set()
  const base = chasePoseAt(f, info, 0)
  // Fast path: the nominal behind-the-UAV shot is clear (most of the flight).
  // Checking 10 candidates every frame would multiply terrain/canopy sampling.
  if (sightLineClear(base.camX, base.camY, base.camZ, f.x, targetY, f.z)) {
    replayFlight.camAz = 0
    return base
  }
  const offsets = [
    0.45, -0.45, 0.85, -0.85, 1.25, -1.25, 1.6, -1.6, prevAz,
  ]
  let best = null
  for (const az of offsets) {
    const key = az.toFixed(3)
    if (seen.has(key)) continue
    seen.add(key)
    const p = az === 0 ? base : chasePoseAt(f, info, az)
    if (!sightLineClear(p.camX, p.camY, p.camZ, f.x, targetY, f.z)) continue
    const lift = Math.max(0, p.camY - (p.elev || f.y + 24)) / 7
    let score = Math.abs(az) * 2.2 + lift
    if (az === prevAz) score -= 0.9
    if (!best || score < best.score) best = { p, az, score }
  }
  if (best) {
    replayFlight.camAz = best.az
    return best.p
  }
  // Boxed in on every side (e.g. a start in a bowl): lift the nominal camera
  // until the ridge between camera and UAV falls below the sight line.
  let p = base
  for (let i = 0; i < 18; i++) {
    const u = (i + 1) / 20
    const x = p.camX + (f.x - p.camX) * u
    const z = p.camZ + (f.z - p.camZ) * u
    const need = (terrainAt(x, z) + 2.4 - targetY * (1 - u)) / u
    if (need > p.camY) p.camY = need
  }
  p.camY = Math.min(Math.max(p.camY, terrainAt(p.camX, p.camZ) + 6.5), f.y + 260)
  replayFlight.camAz = 0
  return p
}

function applyReplayFrame(dt, snap = false, forceUi = false) {
  if (!replay.active || !playbackModel) return
  const t = Math.min(Math.max(replayTime, 0), playbackModel.duration)
  const f = sampleFlightAt(playbackModel, t)
  const phase = playbackPhaseAt(playbackModel, t)
  const takeoff = phase === 'TAKEOFF'
  const landing = phase === 'LANDING'
  const hovering = playbackModel.hovers.some((h) => t >= h.t_hover && t <= h.t1)
  const agl = Math.max(0, f.y - terrainAt(f.x, f.z))
  const dtEff = Math.min(Math.max(dt, 0), 0.1) || 0.016
  const snapFlight = snap || replaySnapCam || !replayFlight.initialized

  // ---- bird situation for this frame --------------------------------------
  // Live bird positions (constant velocity, matching the backend), the nearest
  // threat, the active hover bird and the auto bird-watch focus. The same data
  // drives the 3D ops layer, the alert pill and the camera, so the visuals,
  // HUD and the actual avoidance behaviour cannot drift apart.
  // Visual birds follow birdMotion (deflection + 7.5 m orbit around the UAV),
  // not the backend's constant-velocity forecast. All replay overlays, the
  // alert and camera focus must use the same positions the models show.
  const birdsNow = birdMotion ? birdMotion.at(t) : data.value?.birds?.length ? birdsAt(data.value, t) : []
  let nearest = null
  for (const b of birdsNow) {
    const d = Math.hypot(b.x - f.x, b.y - (f.y + 1.0), b.z - f.z)
    if (!nearest || d < nearest.d) nearest = { ...b, d }
  }
  const activeHover = (playbackModel.hovers || []).find((h) => t >= h.t_hover - 0.15 && t <= h.t1 + 0.15) || null
  const hoverBird = activeHover ? birdsNow.find((b) => b.id === activeHover.bird_id) || null : null
  let focusBird = null
  if (replay.auto && mode.value !== 'xray' && !landing && !takeoff) {
    const prev = replayFlight.watchId != null ? birdsNow.find((b) => b.id === replayFlight.watchId) : null
    const prevD = prev ? Math.hypot(prev.x - f.x, prev.y - f.y, prev.z - f.z) : Infinity
    if (hoverBird) focusBird = hoverBird
    else if (prev && prevD < 38) focusBird = { ...prev, d: prevD }
    else if (nearest && nearest.d < 30) focusBird = nearest
  }
  replayFlight.watchId = focusBird ? focusBird.id : null
  if (!focusBird) replayFlight.watchAng = null

  // ---- attitude targets from the smooth flight state --------------------
  const speedH = Math.max(0, f.speedH)
  const fwdx = f.heading.x
  const fwdz = f.heading.z
  const yawT = Math.atan2(fwdx, fwdz)
  const aF = f.ax * fwdx + f.az * fwdz
  const aLat = f.ax * fwdz - f.az * fwdx
  const yawRate = f.yawRate || 0
  const hoverW = hovering ? 1 : Math.max(0, 1 - speedH / 1.6)
  const wob = Math.sin(t * 1.7 + 0.6) * 0.5 + Math.sin(t * 2.9 + 1.4) * 0.5
  let pitchT, rollT
  if (landing) {
    pitchT = clampNum(0.018 * aF - 0.02 * f.verticalSpeed, -0.12, 0.16)
    rollT = clampNum(-0.6 * Math.atan2(yawRate * speedH + aLat * 0.5, 9.81), -0.28, 0.28)
  } else {
    // Nose-down with forward speed/acceleration; bank into turns from the
    // lateral acceleration required to hold the turn; small hover wind wobble.
    pitchT = clampNum(0.013 * speedH + 0.055 * aF - 0.026 * f.verticalSpeed + 0.016 * wob * hoverW, -0.2, 0.32)
    rollT = clampNum(-1.15 * Math.atan2(yawRate * speedH + aLat * 0.55, 9.81) + 0.018 * wob * hoverW, -0.42, 0.42)
  }
  const groundFade = clampNum(agl / 6, 0, 1)
  const bobY = hoverW * groundFade * (0.06 * Math.sin(t * 2.05 + 0.4) + 0.028 * Math.sin(t * 3.3 + 1.2))
  const swayX = hoverW * groundFade * 0.055 * Math.sin(t * 1.32 + 0.5)
  const swayZ = hoverW * groundFade * 0.045 * Math.cos(t * 1.14 + 0.9)
  const landFrac = landing ? clampNum((t - playbackModel.landingStart) / Math.max(1, playbackModel.duration - playbackModel.landingStart), 0, 1) : 0
  const takeFrac = takeoff ? clampNum(t / Math.max(1, playbackModel.takeoffEnd), 0, 1) : 1
  const rpmT = landing
    ? 0.88 - 0.42 * landFrac
    : takeoff
      ? 0.56 + 0.32 * takeFrac
      : hovering ? 0.8 : 0.86 + 0.12 * Math.min(1, speedH / 12)

  if (snapFlight) {
    replayFlight.yaw = yawT
    replayFlight.pitch = pitchT
    replayFlight.roll = rollT
    replayFlight.rotorRpm = rpmT
    replayFlight.camHeading = hovering ? yawT + 0.35 : yawT
    replayFlight.initialized = true
  } else {
    replayFlight.yaw = dampAngle(replayFlight.yaw, yawT, 4.2, dtEff)
    replayFlight.pitch = damp(replayFlight.pitch, pitchT, 6.2, dtEff)
    replayFlight.roll = damp(replayFlight.roll, rollT, 5.2, dtEff)
    replayFlight.rotorRpm = damp(replayFlight.rotorRpm, rpmT, 2.2, dtEff)
    replayFlight.camHeading = hovering
      ? replayFlight.camHeading + 0.14 * dtEff
      : dampAngle(replayFlight.camHeading, yawT, 1.9, dtEff)
  }

  if (droneGroup) {
    droneGroup.position.set(f.x + swayX, f.y + DRONE_Y_OFFSET + bobY, f.z + swayZ)
    droneGroup.rotation.set(replayFlight.pitch, replayFlight.yaw, replayFlight.roll)
  }
  if (droneRig) {
    animateQuadrotor(droneRig, replay.playing ? dtEff : 0, {
      playing: replay.playing,
      rpm: replayFlight.rotorRpm,
      pitch: replayFlight.pitch,
      roll: replayFlight.roll,
      time: t,
    })
  }
  if (dust) {
    const endedNow = t >= playbackModel.duration - 0.001
    dust.update(replay.playing || endedNow ? dtEff : 0, {
      active: true,
      playing: replay.playing,
      x: f.x,
      y: terrainAt(f.x, f.z) + 0.2,
      z: f.z,
      agl,
      verticalSpeed: f.verticalSpeed,
      phase,
    })
  }
  if (droneTrail) {
    // only a recent wake in the close-up 3D view; the full route lives in the
    // mini-map / top view. Drawing from the ground take-off in a chase camera
    // turns the vertical leg into a huge distracting diagonal.
    const n = playbackModel.points.length
    const endIdx = Math.min(n, f.index + 2)
    const back = sampleFlightAt(playbackModel, Math.max(0, t - 3))
    const startIdx = Math.min(back.index, Math.max(0, endIdx - 2))
    droneTrail.geometry.setDrawRange(startIdx, Math.max(0, endIdx - startIdx))
  }
  syncReplayBirds(t, { dt: dtEff, snap: snapFlight })
  updateBirdOps(f, t, birdsNow, hoverBird, nearest, activeHover)

  if (replay.auto && replayCues.length && mode.value !== 'xray') {
    const cue = cueAt(replayCues, t)
    if (cue && replay.view !== cue.view) replay.view = cue.view
  }

  // ---- chase / bird-watch camera + FOV ------------------------------------
  const pose = chasePose(f, { agl, hovering, takeoff, landing, t, speedH, birdFocus: focusBird })
  replayFlight.poseX = pose.camX; replayFlight.poseY = pose.camY; replayFlight.poseZ = pose.camZ
  replayFlight.poseWatch = !!pose.watch
  if (snapFlight) replayFlight.snaps = (replayFlight.snaps || 0) + 1
  const fovT = pose.watch ? 46 : landing ? 40.5 : hovering ? 39.5 : 40 + Math.min(9.5, speedH * 0.95)
  // Ease the camera a little more when entering/leaving bird-watch so a rig
  // change reads as a smooth pan, not a jump.
  const smoothCam = !!pose.watch || !!replayFlight.watchPose
  replayFlight.watchPose = !!pose.watch
  if (snapFlight) {
    camera.position.set(pose.camX, pose.camY, pose.camZ)
    camLook.set(pose.lx, pose.ly, pose.lz)
    replayCamFov = fovT
    replaySnapCam = false
  } else if (dtEff > 0) {
    const oldX = camera.position.x
    const oldY = camera.position.y
    const oldZ = camera.position.z
    const k = 1 - Math.exp(-dtEff * (smoothCam ? 2.3 : 3.4))
    const ky = 1 - Math.exp(-dtEff * (smoothCam ? 3.2 : 4.8))
    camera.position.x += (pose.camX - oldX) * k
    camera.position.y += (pose.camY - oldY) * ky
    camera.position.z += (pose.camZ - oldZ) * k
    camera.position.y = Math.max(camera.position.y, cameraClearY(camera.position.x, camera.position.z, terrainAt(camera.position.x, camera.position.z) + 4.5))
    // Speed-limit the rig so a bird-watch target/focus change becomes a smooth
    // pan instead of a visible teleport (normal chase is effectively unclamped).
    const mx = camera.position.x - oldX
    const my = camera.position.y - oldY
    const mz = camera.position.z - oldZ
    const md = Math.hypot(mx, my, mz)
    const maxStep = dtEff * (smoothCam ? 32 : 90)
    if (md > maxStep && md > 1e-6) {
      const f = maxStep / md
      camera.position.set(oldX + mx * f, oldY + my * f, oldZ + mz * f)
    }
    const kl = 1 - Math.exp(-dtEff * (smoothCam ? 4.2 : 5.6))
    camLook.x += (pose.lx - camLook.x) * kl
    camLook.y += (pose.ly - camLook.y) * kl
    camLook.z += (pose.lz - camLook.z) * kl
    replayCamFov = damp(replayCamFov, fovT, 1.6, dtEff)
  }
  if (Math.abs(camera.fov - replayCamFov) > 0.01) {
    camera.fov = replayCamFov
    camera.updateProjectionMatrix()
  }
  camera.lookAt(camLook)

  const now = performance.now()
  // 15 Hz HUD/mini-map updates: keeps the 3D camera smooth while the clock,
  // slider and mini-map still feel live (updating the whole console at 30 Hz
  // roughly halved the frame rate on integrated GPUs).
  if (forceUi || now - replayLastUi > 65) {
    replayLastUi = now
    playT.value = t
    playSample.value = { x: f.x, y: f.y, z: f.z, heading: f.heading, t, speed: f.speed }
    replayBirds.value = (birdMotion ? birdMotion.at(t) : birdsAt(data.value, t)).map((b) => ({ x: b.x, y: b.y, z: b.z, vx: b.vx || 0, vz: b.vz || 0 }))
    replayAgl.value = Math.max(0, agl + (bobY || 0))
    replaySpeed.value = f.speed
    if (hoverBird && activeHover) {
      const d = Math.hypot(hoverBird.x - f.x, hoverBird.y - f.y, hoverBird.z - f.z)
      const remain = Math.max(0, activeHover.t1 - t)
      replayAlert.value = {
        kind: 'hover', id: hoverBird.id, dist: d, remain, hot: d < 12,
        text: `悬停让行 ${Math.max(1, Math.ceil(remain))} s · 飞鸟 #${hoverBird.id} ${d.toFixed(1)} m`,
      }
    } else if (nearest && nearest.d < 32) {
      replayAlert.value = {
        kind: 'near', id: nearest.id, dist: nearest.d, remain: 0, hot: nearest.d < 12,
        text: `飞鸟 #${nearest.id} 接近 · ${nearest.d.toFixed(1)} m`,
      }
    } else {
      replayAlert.value = null
    }
    replayBehavior.value =
      phase === 'TAKEOFF' ? '起飞'
        : phase === 'LANDING' ? '降落'
          : behaviorCn(playbackBehaviorAt(playbackModel, t))
  }
}

function advanceReplay(dtRaw) {
  if (!replay.active || !playbackModel) return
  const dt = Math.min(dtRaw, 0.1)
  let ended = false
  if (replay.playing) {
    replayTime += dt * replay.speed
    if (replayTime >= playbackModel.duration) {
      replayTime = playbackModel.duration
      replay.playing = false
      ended = true
    }
  }
  applyReplayFrame(dt, ended, ended)
}

function shouldShowPlanning() {
  const d = data.value
  const s = d?.search
  // Show the planning process whenever a plan + search trace exist, even if
  // the mission ends in RETURN/HOVER (2.5D comparison / battery protection):
  // the search stage still explains how the route was found, then the console
  // restores the static result instead of entering replay.
  const hasPlan = !!(d?.plan?.success && s && (s.order?.length || s.trace?.length))
  return !!(
    hasPlan &&
    AUTO_REPLAY &&
    !PLANNING_OFF &&
    !REDUCED_MOTION &&
    INITIAL_REPLAY_T === null &&
    !INITIAL_REPLAY_VIEW
  )
}

function beginPlanningShowcase() {
  if (!shouldShowPlanning()) {
    startReplay()
    return
  }
  const search = data.value?.search || {}
  if (!(search.order?.length || search.trace?.length)) {
    startReplay()
    return
  }
  planShow = buildPlanShow({
    search,
    rawPath: data.value?.path || [],
    terrainAt,
    agl: Number(form.agl) || 12,
  })
  if (!planShow.totalSamples) {
    planShow.dispose()
    planShow = null
    startReplay()
    return
  }
  // Remember the user's pre-run view so exiting the replay returns there.
  savedViewMode = viewMode.value
  savedCamera = { pos: camera.position.clone(), target: controls.target.clone() }
  if (pickMode.value) pickMode.value = null
  if (pathRevealTimer) {
    clearTimeout(pathRevealTimer)
    pathRevealTimer = 0
  }
  viewMode.value = 'global'
  if (pathGroup) pathGroup.visible = false
  if (searchGroup) searchGroup.visible = false
  if (directGroup) directGroup.visible = false
  if (markerGroup) markerGroup.visible = true
  setCamera('iso')
  // slightly tighter than the overview iso so search nodes/edges read clearly
  camera.position.set(330, 305, 380)
  controls.target.set(0, 100, 0)
  controls.update()
  controls.enabled = false
  planShow.group.visible = true
  scene.add(planShow.group)
  planning.active = true
  planning.phase = 'search'
  planning.mode = planShow.mode
  planning.total = planShow.expanded || planShow.totalSamples
  planning.samples = planShow.totalSamples
  planning.openPeak = planShow.openPeak
  planning.expanded = 0
  planning.progress = 0
  planElapsed = 0
  planStartedAt = performance.now()
  planLastUi = 0
  planSmoothShown = false
  planShow.update({ expand: 0, back: 0, smooth: 0, pulse: 0 })
  // Drop the static X-ray overlays (corridor/rings/labels/direct) during the
  // search takeover so only terrain + search wave + start/goal pins remain.
  applyXrayVisibility()
}

function cancelPlanning() {
  if (!planning.active) return
  planning.active = false
  if (planShow) {
    planShow.dispose()
    planShow = null
  }
  planElapsed = 0
  planSmoothShown = false
  controls.enabled = true
  if (savedCamera) {
    camera.position.copy(savedCamera.pos)
    controls.target.copy(savedCamera.target)
    controls.update()
  }
  viewMode.value = savedViewMode || 'global'
  applyXrayVisibility()
  markShadowsDirty()
}

function restorePlanningStatic() {
  controls.enabled = true
  if (savedCamera) {
    camera.position.copy(savedCamera.pos)
    controls.target.copy(savedCamera.target)
    controls.update()
  }
  viewMode.value = savedViewMode || 'global'
  applyXrayVisibility()
  markShadowsDirty()
}

function advancePlanning() {
  if (!planning.active || !planShow) return
  // Wall-clock driven: low frame rates / throttled tabs must not stretch the
  // planning stage to a crawl. All plan timings are in milliseconds.
  planElapsed = Math.min(
    PLAN_TOTAL_MS,
    Math.max(0, performance.now() - planStartedAt),
  )
  const searchU = Math.min(1, planElapsed / PLAN_SEARCH_MS)
  const backU = planElapsed <= PLAN_SEARCH_MS
    ? 0
    : Math.min(1, (planElapsed - PLAN_SEARCH_MS) / PLAN_BACK_MS)
  const smoothU = planElapsed <= PLAN_SEARCH_MS + PLAN_BACK_MS
    ? 0
    : Math.min(1, (planElapsed - PLAN_SEARCH_MS - PLAN_BACK_MS) / PLAN_SMOOTH_MS)
  const phase = planElapsed < PLAN_SEARCH_MS
    ? 'search'
    : planElapsed < PLAN_SEARCH_MS + PLAN_BACK_MS
      ? 'backtrace'
      : 'smooth'
  if (phase === 'smooth' && !planSmoothShown) {
    planSmoothShown = true
    if (pathGroup) pathGroup.visible = true
  }
  planShow.update({ expand: searchU, back: backU, smooth: smoothU, pulse: planElapsed / 1000 })
  const now = performance.now()
  if (now - planLastUi > 60 || planElapsed >= PLAN_TOTAL_MS) {
    planLastUi = now
    planning.phase = phase
    planning.progress = Math.min(1, planElapsed / PLAN_TOTAL_MS)
    planning.expanded = Math.round((phase === 'search' ? searchU : 1) * planning.total)
  }
  if (planElapsed >= PLAN_TOTAL_MS) finishPlanning()
}

function finishPlanning() {
  if (!planning.active) return
  planning.active = false
  if (planShow) {
    planShow.dispose()
    planShow = null
  }
  planElapsed = 0
  planSmoothShown = false
  markShadowsDirty()
  if (canReplay.value) {
    startReplay({ preserveSaved: true })
  } else {
    restorePlanningStatic()
  }
}

function skipPlanning() {
  if (planning.active) finishPlanning()
}

function startReplay({ t = 0, playing = true, view = null, preserveSaved = false, selectAt = null } = {}) {
  if (!canReplay.value) return
  if (replay.active) stopReplay()
  playbackModel = buildPlayback(data.value)
  if (!playbackModel.points.length || playbackModel.duration <= 0) return
  if (!birdMotion && data.value?.birds?.length) {
    ensureBirdMotion(data.value)
    if (birdMotion) {
      for (const obj of birdObjects) {
        const sp = birdMotion.spawnPosition(obj.bird.id)
        if (sp) { obj.group.position.set(sp.x, sp.y, sp.z) }
      }
    }
  }
  replay.duration = playbackModel.duration
  replayCues = buildCues(playbackModel)
  const startT = Math.min(Math.max(Number(t) || 0, 0), replay.duration)
  replayTime = startT
  replay.speed = 1
  replayFlight.initialized = false
  replayFlight.camHeading = 0
  replayCamFov = 42
  const xrayNow = mode.value === 'xray'
  replay.auto = !xrayNow && !view && !REDUCED_MOTION
  replay.view = view || (xrayNow ? 'chase' : replay.auto ? (cueAt(replayCues, startT)?.view ?? 'chase') : 'chase')
  replay.playing = playing && startT < replay.duration - 0.01
  if (!preserveSaved) {
    savedViewMode = viewMode.value
    savedCamera = { pos: camera.position.clone(), target: controls.target.clone() }
  }
  if (pickMode.value) pickMode.value = null
  if (pathRevealTimer) {
    clearTimeout(pathRevealTimer)
    pathRevealTimer = 0
  }
  viewMode.value = 'global'
  controls.enabled = false
  replay.active = true
  buildReplayTrail()
  buildBirdOps()
  replayAlert.value = null
  replayFlight.watchId = null
  replayFlight.watchAng = null
  replayFlight.watchPose = false
  // Flight replay shows the behaviour-coloured route line (tube mesh hidden) so
  // the drone's wait/detour reads against the route the bird is crossing.
  if (pathGroup) pathGroup.visible = true
  if (sceneDecor) sceneDecor.visible = false
  if (searchGroup) searchGroup.visible = false
  if (directGroup) directGroup.visible = false
  if (markerGroup) markerGroup.visible = false
  if (droneGroup) droneGroup.visible = true
  if (droneTrail) droneTrail.visible = true
  if (xrayNow) syncReplayGroups()
  else applyXrayVisibility()
  if (xrayNow && selectAt !== null && selectAt !== undefined) applyDefaultSelection({ atTime: startT })
  replaySnapCam = true
  replayFlight.camAz = 0
  replayLastUi = 0
  applyReplayFrame(0, true, true)
  markShadowsDirty()
}

function stopReplay() {
  if (!replay.active) return
  if (tour.active) stopTour()
  replay.active = false
  replay.playing = false
  if (droneGroup) droneGroup.visible = false
  if (droneTrail) droneTrail.visible = false
  if (pathGroup) pathGroup.visible = true
  if (searchGroup) searchGroup.visible = true
  if (directGroup) directGroup.visible = true
  if (markerGroup) markerGroup.visible = true
  resetBirds()
  controls.enabled = true
  if (savedCamera) {
    camera.position.copy(savedCamera.pos)
    controls.target.copy(savedCamera.target)
    controls.update()
  }
  viewMode.value = savedViewMode || 'global'
  playSample.value = null
  replayBirds.value = []
  replaySpeed.value = 0
  if (dust) dust.reset()
  if (sceneDecor) sceneDecor.visible = true
  disposeBirdOps()
  replayAlert.value = null
  replayFlight.watchId = null
  replayFlight.watchAng = null
  replayFlight.watchPose = false
  replayFlight.initialized = false
  replayFlight.camAz = 0
  replaySnapCam = true
  applyXrayVisibility()
  markShadowsDirty()
}

function toggleReplayPlay() {
  if (!replay.active) return
  if (replay.playing) {
    replay.playing = false
    return
  }
  if (replayTime >= replay.duration - 0.02) {
    replayTime = 0
    replaySnapCam = true
    replayFlight.initialized = false
    replayFlight.camAz = 0
    replayFlight.watchId = null
  replayFlight.watchAng = null
  replayFlight.watchPose = false
    if (replay.auto && replayCues.length && mode.value !== 'xray') {
      const cue = cueAt(replayCues, 0)
      if (cue) replay.view = cue.view
    }
    markShadowsDirty()
  }
  replay.playing = true
}

function seekReplay(t) {
  if (!replay.active || !playbackModel) return
  replayTime = Math.min(Math.max(Number(t) || 0, 0), playbackModel.duration)
  replay.playing = false
  replaySnapCam = true
  replayFlight.initialized = false
  replayFlight.camAz = 0
  replayFlight.watchId = null
  replayFlight.watchAng = null
  replayFlight.watchPose = false
  if (replay.auto && replayCues.length && mode.value !== 'xray') {
    const cue = cueAt(replayCues, replayTime)
    if (cue) replay.view = cue.view
  }
  applyReplayFrame(0, true, true)
  markShadowsDirty()
}

function onReplayScrub(ev) {
  seekReplay(Number(ev.target.value))
}

function setReplaySpeed(s) {
  replay.speed = s
}

function setReplayView(v) {
  if (!replay.active) return
  replay.auto = false
  replay.view = v
}

function setReplayAuto() {
  if (!replay.active) return
  replay.auto = true
  replayFlight.watchId = null
  replayFlight.watchAng = null
  replayFlight.watchPose = false
  if (replayCues.length) {
    const cue = cueAt(replayCues, replayTime)
    if (cue) replay.view = cue.view
  }
}

function setCamera(kind) {
  if (!camera || !controls) return
  if (kind === 'top') camera.position.set(0, 700, 0.01)
  else if (kind === 'side') camera.position.set(700, 150, 0.01)
  else camera.position.set(430, 390, 470)
  camera.lookAt(0, 60, 0)
  controls.target.set(0, 60, 0)
  controls.update()
}

function syncScenarioResult(json) {
  if (json?.scenario?.id) scenarioId.value = json.scenario.id
  const p = json?.params
  if (!p) return
  if (Number.isFinite(Number(p.seed))) form.seed = Number(p.seed)
  if (Number.isFinite(Number(p.trees))) form.trees = Number(p.trees)
  if (Number.isFinite(Number(p.buildings))) form.buildings = Number(p.buildings)
  if (Number.isFinite(Number(p.birds))) form.birds = Number(p.birds)
  if (p.planner === '3d' || p.planner === '2.5d') form.planner = p.planner
  if (Number.isFinite(Number(p.safety))) form.safety = Number(p.safety)
  if (Number.isFinite(Number(p.agl))) form.agl = Number(p.agl)
  if (Number.isFinite(Number(p.wind_speed))) form.wind = Number(p.wind_speed)
  if (Number.isFinite(Number(p.wind_dir))) form.windDir = Number(p.wind_dir)
  if (Number.isFinite(Number(p.battery_soc))) form.battery = Math.round(Number(p.battery_soc) * 100)
  if (Number.isFinite(Number(p.perception_range))) form.perception = Number(p.perception_range)
  if (Array.isArray(p.nfz)) {
    form.nfz = p.nfz.map(([x, z, r]) => ({ x: Number(x), z: Number(z), r: Number(r) }))
    form.nfzOn = form.nfz.length > 0
  }
  const cam = json?.scenario?.camera
  if (cam && Array.isArray(cam.pos) && Array.isArray(cam.target) && camera && controls) {
    // Scenario cameras are authored for a close hero shot (village is only 85 m
    // from its target — inside the houses). Static review needs an overview of
    // the whole obstacle structure, so keep the viewing direction but pull the
    // camera out to at least 270 m from the target.
    const tx = Number(cam.target[0])
    const ty = Number(cam.target[1])
    const tz = Number(cam.target[2])
    let px = Number(cam.pos[0])
    let py = Number(cam.pos[1])
    let pz = Number(cam.pos[2])
    if ([tx, ty, tz, px, py, pz].every(Number.isFinite)) {
      const dx = px - tx
      const dy = py - ty
      const dz = pz - tz
      const d = Math.hypot(dx, dy, dz) || 1
      const minD = 270
      if (d < minD) {
        const k = minD / d
        px = tx + dx * k
        py = ty + dy * k + (minD - d) * 0.22
        pz = tz + dz * k
      }
      camera.position.set(px, py, pz)
      controls.target.set(tx, ty, tz)
      camera.lookAt(controls.target)
      controls.update()
    }
  }
}

function buildExplainModel(json) {
  stopTour()
  selectedSegment.value = null
  selectedFinding.value = null
  activeEventId.value = null
  xray.error = ''
  try {
    const threshold = Number(json?.safety?.effective ?? (Number(json?.params?.safety ?? form.safety) + 0.5))
    const agl = Number(json?.params?.agl ?? form.agl)
    explainModel.value = buildExplain(json, { safetyThreshold: threshold, agl })
  } catch (e) {
    console.warn('[explain] analysis build failed:', e)
    explainModel.value = null
    xray.error = String(e?.message || e)
  }
}

function rebuildXray() {
  if (xrayCtl) {
    xrayCtl.dispose()
    xrayCtl = null
  }
  xray.ready = false
  if (!scene || !data.value || !explainModel.value) return
  try {
    xrayCtl = createXrayLayers({
      scene,
      result: data.value,
      explain: explainModel.value,
      terrainAt,
      makeLabel,
      safetyThreshold: Number(explainModel.value.threshold ?? (Number(form.safety) + 0.5)),
    })
    xray.ready = true
    applyXrayVisibility()
    xrayCtl.setSelectedSegment(selectedSegment.value)
  } catch (e) {
    console.warn('[xray] overlay build failed:', e)
    xray.error = String(e?.message || e)
    xrayCtl = null
  }
}

function applyXrayVisibility() {
  const on = mode.value === 'xray' && !planning.active
  const cmp = mode.value === 'compare' && !planning.active
  const closeReplay = on && replay.active
  // In the close chase camera the 5.5 m safety tube would wrap the camera, the
  // danger field would tint the ground and pins/search would clutter the frame;
  // these overview layers are shown in static review and the tour's overview
  // steps instead. Contours, obstacle rings, landmark tags and bird predictions
  // remain in close replay (labels auto-scale below).
  const closeHidden = closeReplay ? new Set(['corridor', 'field', 'pins', 'search', 'birds', 'landmarks']) : null
  // The route tube is 1.1 m wide and the chase camera sits on the route, so in
  // close X-ray replay it would wrap the lens; keep only the thin behaviour-
  // coloured trajectory line there (full tube returns in overview).
  if (pathGroup) {
    pathGroup.traverse((o) => {
      if (o.isMesh) o.visible = !replay.active
    })
  }
  if (xrayCtl) {
    xrayCtl.root.visible = on
    for (const k of Object.keys(xrayLayers)) {
      const visible = on && !!xrayLayers[k] && !(closeHidden && closeHidden.has(k))
      xrayCtl.setLayer(k, visible)
    }
    xrayCtl.setLayer('selection', on)
  }
  if (compareGroup) compareGroup.visible = cmp
  if (!replay.active) {
    if (pathGroup) pathGroup.visible = !cmp && !planning.active
    // In X-ray the base planning search cloud would always show; the 搜索采样
    // layer in xray.js is the explicit, toggleable/tour-controlled version.
    if (searchGroup) searchGroup.visible = !cmp && mode.value !== 'xray' && !planning.active
    if (markerGroup) markerGroup.visible = true
  }
  if (directGroup) directGroup.visible = !planning.active && !cmp && (mode.value === 'xray' || !replay.active)
}

function renderResult(json) {
  syncScenarioResult(json)
  buildTerrain(json.terrain.heights)
  buildTrees(json.trees)
  buildBuildings(json.buildings)
  buildNFZ(json.nfz)
  ensureBirdMotion(json)
  buildBirds(json.birds)
  buildPath(json.path)
  buildTrajectory(json.timeline, json.decision?.segments)
  buildMarkers()
  buildSearch(json.search)
  buildExplainModel(json)
  buildDirect()
  if (rockProto) scatterRocks()
  markShadowsDirty()
  rebuildXray()
  compare.rows = []
  compare.summary = null
  clearCompareGroup()
  applyXrayVisibility()
  if (mode.value === 'xray' && selectedSegment.value == null && selectedFinding.value == null) {
    applyDefaultSelection()
  }

  // reveal the final path after the search animation (unless replay took over)
  if (pathGroup) {
    pathGroup.visible = false
    if (pathRevealTimer) clearTimeout(pathRevealTimer)
    pathRevealTimer = setTimeout(() => {
      pathRevealTimer = 0
      if (pathGroup && !replay.active) pathGroup.visible = mode.value !== 'compare'
    }, 1500)
  }
}

function isEventNow(ev) {
  if (!ev) return false
  const t = Number(playT.value) || 0
  const t0 = Number(ev.t) || 0
  const t1 = ev.tEnd != null ? Number(ev.tEnd) : t0 + 1.6
  return t >= t0 - 0.8 && t <= Math.max(t1, t0) + 0.8
}

// ---------------------------------------------------------------------------
// Review / X-ray / compare / tour orchestration
// ---------------------------------------------------------------------------
function clearSelection() {
  selectedSegment.value = null
  selectedFinding.value = null
  activeEventId.value = null
  if (xrayCtl) xrayCtl.setSelectedSegment(null)
}

function pickDefaultSegment() {
  const segs = explainModel.value?.segments || []
  if (!segs.length) return null
  const s = segs.find((x) => ['DETOUR', 'CLIMB', 'RETURN'].includes(x.behavior)) || segs[0]
  return s.index ?? segs.indexOf(s)
}

function pickSegmentAt(t) {
  const segs = explainModel.value?.segments || []
  if (!segs.length) return null
  const s = segs.find((x) => t >= x.t0 - 0.3 && t <= x.t1 + 0.3)
  if (s) return s.index ?? segs.indexOf(s)
  return pickDefaultSegment()
}

function applyDefaultSelection({ atTime = null } = {}) {
  const ex = explainModel.value
  if (!ex) return
  // A RETURN / unresolved HOVER outcome is explained best by its failure/hover
  // finding, not by the first detour segment along the nominal route.
  if (ex.outcome === 'RETURN') {
    const f = (ex.findings || []).find((x) => x.kind === 'failure')
    if (f) {
      selectedSegment.value = null
      selectedFinding.value = f
      activeEventId.value = null
      if (xrayCtl) xrayCtl.setSelectedSegment(null)
      return
    }
  }
  if (ex.outcome === 'HOVER') {
    const f = (ex.findings || []).find((x) => x.kind === 'hover')
    if (f) {
      selectedSegment.value = null
      selectedFinding.value = f
      activeEventId.value = null
      if (xrayCtl) xrayCtl.setSelectedSegment(null)
      return
    }
  }
  const idx = atTime != null ? pickSegmentAt(atTime) : pickDefaultSegment()
  if (idx != null) selectSegment(idx)
}

function selectSegment(i) {
  if (i == null) return
  if (tour.active) stopTour()
  selectedSegment.value = Number(i)
  selectedFinding.value = null
  activeEventId.value = null
  if (xrayCtl) xrayCtl.setSelectedSegment(selectedSegment.value)
}

function selectEvent(ev) {
  if (!ev) return
  if (tour.active) stopTour()
  activeEventId.value = ev.id || null
  if (ev.segmentIndex != null) {
    selectedSegment.value = Number(ev.segmentIndex)
    selectedFinding.value = null
    if (xrayCtl) xrayCtl.setSelectedSegment(selectedSegment.value)
  } else {
    selectedSegment.value = null
    selectedFinding.value = {
      id: ev.id,
      title: ev.title || ev.short || '事件',
      detail: ev.short || ev.title || '',
      kind: ev.kind || 'default',
      strength: ev.importance || 'mid',
      anchor: ev.anchor || { t: ev.t },
    }
    if (xrayCtl) xrayCtl.setSelectedSegment(null)
  }
  if (mode.value === 'xray' && replay.active && Number.isFinite(Number(ev.t))) {
    if (ev.tEnd != null && replaysHoverWindow(ev)) {
      // hover events: jump to the middle so the bird pass is visible
      seekReplay((Number(ev.t) + Number(ev.tEnd)) / 2)
    } else {
      seekReplay(Number(ev.t))
    }
  }
}

function replaysHoverWindow(ev) {
  return ev.kind === 'hover' && Number.isFinite(Number(ev.tEnd)) && Number(ev.tEnd) > Number(ev.t)
}

function selectFinding(f) {
  if (!f) return
  if (tour.active) stopTour()
  selectedFinding.value = f
  selectedSegment.value = null
  activeEventId.value = null
  if (xrayCtl) xrayCtl.setSelectedSegment(null)
  if (mode.value === 'xray' && replay.active) {
    const t = f.anchor?.t ?? f.t
    if (Number.isFinite(Number(t))) seekReplay(Number(t))
  }
}

function toggleXrayLayer(key) {
  if (!(key in xrayLayers)) return
  xrayLayers[key] = !xrayLayers[key]
  applyXrayVisibility()
}

function syncReplayGroups() {
  if (!replay.active) return
  const xr = mode.value === 'xray'
  if (xr) {
    replay.auto = false
    replay.view = 'chase'
  }
  if (pathGroup) pathGroup.visible = xr
  if (directGroup) directGroup.visible = xr
  // Start/goal beacons are 3.4 m opaque spheres with depthTest off; at the
  // 20–25 m chase distance they fill the frame (and hide the drone at take-off
  // / landing). In close X-ray replay the drone + route already mark position.
  if (markerGroup) markerGroup.visible = false
  if (searchGroup) searchGroup.visible = false
  if (sceneDecor) sceneDecor.visible = false
  applyXrayVisibility()
}

function setMode(next) {
  if (planning.active || next === mode.value) return
  if (next === 'compare') {
    if (!data.value) return
    stopTour()
    clearSelection()
    if (replay.active) stopReplay()
    viewMode.value = 'global'
    mode.value = 'compare'
    clearCompareGroup()
    applyXrayVisibility()
    runCompare()
    return
  }
  if (next === 'xray') {
    if (mode.value === 'compare') clearCompareGroup()
    if (!replay.active) viewMode.value = 'global'
    mode.value = 'xray'
    if (replay.active) {
      syncReplayGroups()
    }
    if (explainModel.value && selectedSegment.value == null && selectedFinding.value == null) {
      applyDefaultSelection({ atTime: replay.active ? replayTime : null })
    }
    applyXrayVisibility()
    return
  }
  // back to realistic flight mode
  if (mode.value === 'compare') clearCompareGroup()
  stopTour()
  mode.value = 'flight'
  applyXrayVisibility()
  if (replay.active) {
    replay.auto = !REDUCED_MOTION
    if (replay.auto && replayCues.length) {
      const cue = cueAt(replayCues, replayTime)
      if (cue) replay.view = cue.view
    }
    syncReplayGroups()
    if (pathGroup) pathGroup.visible = false
    if (directGroup) directGroup.visible = false
    if (markerGroup) markerGroup.visible = false
    if (searchGroup) searchGroup.visible = false
    if (sceneDecor) sceneDecor.visible = false
  }
}

// ---- guided 30 s tour ------------------------------------------------------
function clearTourTimer() {
  if (tour.timer) {
    clearTimeout(tour.timer)
    tour.timer = 0
  }
}

function stopTour() {
  clearTourTimer()
  tour.active = false
  tour.index = 0
}

function enterTourStep(i) {
  clearTourTimer()
  if (!tour.steps.length) return
  const idx = Math.max(0, Math.min(tour.steps.length - 1, i))
  const step = tour.steps[idx]
  const wasActive = tour.active
  if (mode.value !== 'xray') mode.value = 'xray'
  const t = Math.max(0, Number(step.t) || 0)
  const stepId = String(step.id || '')
  // Overview steps (environment / direct line / search) are shown as a static
  // panorama with all X-ray layers (field, corridor, pins, search, direct).
  // From the route step onward the close replay camera takes over.
  const replayStep = canReplay.value && t > 0.5
  // The tour doubles as a layer story: environment adds contours, the search
  // step adds samples + clearance field, then close replay returns to "simple".
  if (replayStep) applyXrayPreset('simple')
  else if (/environment/.test(stepId)) applyXrayPreset('env')
  else if (/search/.test(stepId)) applyXrayPreset('algo')
  else applyXrayPreset('simple')
  const fs = explainModel.value?.findings || []
  if (replayStep) {
    if (!replay.active) startReplay({ t, playing: false, view: 'chase' })
    replay.auto = false
    replay.playing = false
    if (replay.active) seekReplay(t)
    const segs = explainModel.value?.segments || []
    let best = null
    for (const s of segs) {
      const dist = t < s.t0 ? s.t0 - t : t > s.t1 ? t - s.t1 : 0
      if (!best || dist < best.dist) best = { seg: s, dist }
    }
    // The route step sits at the start of the avoidance episode while the
    // decision list still reports CRUISE there; prefer the upcoming detour/climb.
    if (stepId === 'route') {
      const ep = segs.find(
        (s) => s.t0 >= t - 2.5 && s.t0 <= t + 12 && ['DETOUR', 'CLIMB'].includes(s.behavior),
      )
      if (ep) best = { seg: ep, dist: 0 }
    }
    const findingFocus = /hover|clearance/.test(stepId) || stepId === 'trajectory-end'
    if (findingFocus) {
      const f = /clearance/.test(stepId)
        ? fs.find((x) => x.kind === 'clearance') || fs.find((x) => x.kind === 'hover')
        : fs.find((x) => x.kind === 'hover') || fs.find((x) => x.kind === 'clearance')
      if (f) {
        selectedSegment.value = null
        selectedFinding.value = f
        activeEventId.value = null
        if (xrayCtl) xrayCtl.setSelectedSegment(null)
      }
    // The route tour step sits at the episode start (up to ~8 s before the
// detected detour segment), so allow a wider window than a manual event jump.
    } else if (best && best.dist <= 8.0) {
      selectedSegment.value = best.seg.index ?? segs.indexOf(best.seg)
      selectedFinding.value = null
      activeEventId.value = null
      if (xrayCtl) xrayCtl.setSelectedSegment(selectedSegment.value)
    }
  } else {
    if (replay.active) {
      // stopReplay() clears an active tour; call it while suspended, then restore.
      tour.active = false
      stopReplay()
    }
    selectedSegment.value = null
    activeEventId.value = null
    if (xrayCtl) xrayCtl.setSelectedSegment(null)
    let f = null
    if (/direct|environment/.test(stepId)) f = fs.find((x) => x.kind === 'direct') || fs[0] || null
    else if (/clearance/.test(stepId)) f = fs.find((x) => x.kind === 'clearance') || null
    else if (/hover/.test(stepId)) f = fs.find((x) => x.kind === 'hover') || null
    else if (/failure/.test(stepId)) f = fs.find((x) => x.kind === 'failure') || null
    else f = fs[0] || null
    selectedFinding.value = f
  }
  if (wasActive) tour.active = true
  tour.index = idx
  applyXrayVisibility()
  const raw = Number(step.duration)
  const ms = Number.isFinite(raw) && raw > 0 ? (raw > 60 ? raw : raw * 1000) : 5000
  tour.timer = window.setTimeout(() => {
    tour.timer = 0
    if (!tour.active) return
    if (tour.index + 1 < tour.steps.length) enterTourStep(tour.index + 1)
    else stopTour()
  }, ms)
}

function startTour() {
  const ex = explainModel.value
  if (!ex) return
  stopTour()
  clearCompareGroup()
  mode.value = 'xray'
  const steps = buildTour(ex, data.value || {})
  tour.steps = Array.isArray(steps) ? steps.filter((s) => s && (s.title || s.text)) : []
  if (!tour.steps.length) {
    tour.steps = [{ id: 'overview', title: '算法复盘', text: '当前场景没有可用的导览步骤。', t: 0, duration: 5 }]
  }
  tour.active = true
  tour.index = 0
  enterTourStep(0)
}

function nextTour() {
  if (!tour.active) return
  if (tour.index + 1 < tour.steps.length) enterTourStep(tour.index + 1)
  else stopTour()
}

function prevTour() {
  if (!tour.active) return
  if (tour.index > 0) enterTourStep(tour.index - 1)
}

// ---- compare mode ----------------------------------------------------------
function compareBasePayload() {
  if (scenarioId.value) return { scenario: scenarioId.value }
  const d = data.value
  return {
    seed: d?.seed ?? form.seed,
    trees: d ? (d.trees?.length ?? form.trees) : form.trees,
    buildings: d ? (d.building_count ?? d.buildings?.length ?? form.buildings) : form.buildings,
    birds: d ? (d.bird_count ?? d.birds?.length ?? form.birds) : form.birds,
    safety: form.safety,
    agl: form.agl,
    wind_speed: form.wind,
    wind_dir: form.windDir,
    battery_soc: form.battery / 100,
    perception_range: form.perception,
    nfz: form.nfzOn ? form.nfz.map((z) => [z.x, z.z, z.r]) : [],
    start: d?.start || start.value || null,
    goal: d?.goal || goal.value || null,
  }
}

async function postPlan(payload) {
  const res = await fetch('/api/plan', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    let msg = 'HTTP ' + res.status
    try {
      const body = await res.json()
      if (body?.detail) msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {}
    throw new Error(msg)
  }
  return res.json()
}

function clearCompareGroup() {
  if (compareGroup) {
    disposeGroup(compareGroup)
    compareGroup = null
  }
}

function buildCompareScene(rows) {
  clearCompareGroup()
  if (!scene) return
  const g = new THREE.Group()
  g.name = 'compare-paths'
  const agl = Number(form.agl) || 12
  for (const row of rows) {
    if (!row?.result || row.error) continue
    let pts = pathPoints(row.result)
    if (pts.length < 2) continue
    // Pure APF returns 6001-point partial loops; decimate for a lighter overlay
    // while keeping the shape (dashed red path).
    if (pts.length > 1200) {
      const stepN = Math.ceil(pts.length / 900)
      pts = pts.filter((_, i) => i % stepN === 0 || i === pts.length - 1)
    }
    const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y == null || !Number.isFinite(y) ? terrainAt(x, z) + agl : y, z))
    const geo = new THREE.BufferGeometry().setFromPoints(vecs)
    let mat
    if (row.dashed) {
      mat = new THREE.LineDashedMaterial({
        color: row.color, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.95, depthTest: false,
      })
    } else {
      mat = new THREE.LineBasicMaterial({ color: row.color, transparent: true, opacity: 0.98, depthTest: false })
    }
    const line = new THREE.Line(geo, mat)
    if (row.dashed) line.computeLineDistances()
    line.renderOrder = 24
    g.add(line)
    if (row.kind === 'planner' && row.outcome !== '') {
      const end = vecs[vecs.length - 1]
      const lb = makeLabel(row.label, end.x, end.y + 9 + (row.key === '2.5d' ? 6 : 0), end.z, hexColor(row.color))
      lb.scale.set(20, 5, 1)
      g.add(lb)
    }
  }
  compareGroup = g
  scene.add(g)
  compareGroup.visible = mode.value === 'compare'
}

function hexColor(c) {
  return '#' + Number(c || 0x0b9b93).toString(16).padStart(6, '0')
}

let compareRunSeq = 0
async function runCompare() {
  if (!data.value) {
    compare.error = '请先运行一次规划'
    return
  }
  const seq = ++compareRunSeq
  compare.loading = true
  compare.error = ''
  compare.rows = []
  compare.summary = null
  clearCompareGroup()
  try {
    const base = compareBasePayload()
    const tasks = buildCompareTasks(base, compare.activeFactors)
    let cursor = 0
    const results = new Array(tasks.length)
    const worker = async () => {
      while (cursor < tasks.length) {
        const k = cursor++
        try {
          results[k] = { ok: true, result: await postPlan(tasks[k].payload) }
        } catch (e) {
          results[k] = { ok: false, error: String(e?.message || e) }
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (seq !== compareRunSeq || mode.value !== 'compare') return
    compare.rows = tasks.map((t, i) => {
      if (results[i]?.ok) return rowFromResult(t, results[i].result)
      return {
        key: t.key, label: t.label, planner: t.planner, kind: t.kind, factor: t.factor || null,
        color: t.color, dashed: t.dashed, result: null,
        error: results[i]?.error || '请求失败', outcome: '', outcomeLabel: '请求失败',
        failureCode: '', failureReason: results[i]?.error || '请求失败',
        success: false, feasible: false, minClearance: null, pathLength: null,
        flightTime: null, energy: null, batteryPct: null, expanded: null, elapsedMs: null, hoverCount: 0,
      }
    })
    compare.summary = summarizeCompare(compare.rows)
    buildCompareScene(compare.rows)
  } catch (e) {
    if (seq === compareRunSeq) compare.error = '对比失败：' + (e?.message || e)
  } finally {
    if (seq === compareRunSeq) compare.loading = false
  }
}

function toggleCompareFactor(key) {
  const i = compare.activeFactors.indexOf(key)
  if (i >= 0) compare.activeFactors.splice(i, 1)
  else compare.activeFactors.push(key)
  runCompare()
}

function snapshotForm() {
  return JSON.parse(JSON.stringify({
    seed: form.seed, trees: form.trees, buildings: form.buildings, birds: form.birds,
    safety: form.safety, agl: form.agl, planner: form.planner, wind: form.wind,
    windDir: form.windDir, battery: form.battery, perception: form.perception,
    nfzOn: form.nfzOn, nfz: form.nfz,
  }))
}

function applyParams(params) {
  if (!params) return
  Object.assign(form, params)
  if (!Array.isArray(form.nfz)) form.nfz = DEFAULT_NFZ()
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    const valid = Array.isArray(parsed)
      ? parsed.filter((h) => h && h.params && Array.isArray(h.start) && Array.isArray(h.goal) && (h.outcome || h.outcomeLabel))
      : []
    history.value = valid.slice(0, 8)
    if (Array.isArray(parsed) && valid.length !== parsed.length) {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value))
    }
  } catch {
    history.value = []
    try { localStorage.removeItem(HISTORY_KEY) } catch {}
  }
}

function pushHistory(json, params, s, g) {
  const m = json.metrics || {}
  history.value.unshift({
    savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    seed: json.seed,
    planner: json.planner === '3d' ? '3D A*' : '2.5D+APF',
    outcome: json.outcome,
    outcomeLabel: json.outcome_label || json.outcome,
    clearance: m.min_clearance,
    path: m.path_length,
    time: m.flight_time,
    energy: m.energy,
    battery: m.battery_pct,
    hover: (json.dynamic?.hover_log || []).length,
    params,
    start: s,
    goal: g,
    scenario: scenarioId.value || null,
  })
  history.value = history.value.slice(0, 8)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value))
  } catch {}
}

function validCachedResult(r) {
  return !!(r && typeof r === 'object' && r.metrics && r.plan
    && r.terrain && Array.isArray(r.terrain.heights) && r.terrain.heights.length
    && Array.isArray(r.trees) && Array.isArray(r.buildings) && Array.isArray(r.birds) && Array.isArray(r.nfz)
    && Array.isArray(r.path) && Array.isArray(r.timeline) && r.search && typeof r.search === 'object')
}

function resetConsoleState() {
  Object.assign(form, DEFAULTS)
  form.nfz = DEFAULT_NFZ()
  start.value = null
  goal.value = null
  data.value = null
  scenarioId.value = null
  mode.value = 'flight'
  clearSelection()
  clearCompareGroup()
  stopTour()
  if (explainModel.value) explainModel.value = null
  if (xrayCtl) {
    xrayCtl.dispose()
    xrayCtl = null
  }
  xray.ready = false
}

function saveLast(json) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({
      v: LAST_SCHEMA,
      savedAt: Date.now(),
      form: snapshotForm(),
      start: start.value,
      goal: goal.value,
      scenario: scenarioId.value || null,
      result: json,
    }))
  } catch {
    // Quota exceeded / storage disabled: keep running, just skip this cache write.
  }
}

function restoreLast() {
  let saved = null
  try {
    const raw = localStorage.getItem(LAST_KEY)
    if (!raw) return false
    saved = JSON.parse(raw)
    if (!saved || saved.v !== LAST_SCHEMA || !saved.form || !validCachedResult(saved.result)) {
      localStorage.removeItem(LAST_KEY)
      return false
    }
    const s = Array.isArray(saved.start) ? saved.start.map(Number) : saved.result.start
    const g = Array.isArray(saved.goal) ? saved.goal.map(Number) : saved.result.goal
    if (!Array.isArray(s) || !Array.isArray(g) || s.length < 2 || g.length < 2) {
      localStorage.removeItem(LAST_KEY)
      return false
    }
    applyParams(saved.form)
    start.value = s
    goal.value = g
    const sc = saved.scenario || saved.result.scenario?.id || null
    scenarioId.value = SCENARIO_IDS.includes(sc) ? sc : null
    mode.value = scenarioId.value ? 'xray' : 'flight'
    data.value = saved.result
    renderResult(saved.result)
    restoredFromCache.value = true
    return true
  } catch {
    try { localStorage.removeItem(LAST_KEY) } catch {}
    resetConsoleState()
    restoredFromCache.value = false
    return false
  }
}

function clearCache() {
  if (!window.confirm('清除本机保存的上次结果、历史记录和缓存？')) return
  try {
    localStorage.removeItem(LAST_KEY)
    localStorage.removeItem(HISTORY_KEY)
    for (const k of LEGACY_LAST_KEYS) localStorage.removeItem(k)
  } catch {}
  history.value = []
  restoredFromCache.value = false
  runPlan()
}

async function runPlan() {
  loading.value = true
  error.value = ''
  restoredFromCache.value = false
  drawer.value = null
  if (tour.active) stopTour()
  if (mode.value !== 'flight') {
    // Drop the previous level's X-ray/explain while the new plan loads, so a
    // scenario chip switch never leaves the old "why" card or overlays on screen.
    if (xrayCtl) {
      xrayCtl.dispose()
      xrayCtl = null
    }
    xray.ready = false
    xray.error = ''
    explainModel.value = null
    selectedSegment.value = null
    selectedFinding.value = null
    activeEventId.value = null
    clearCompareGroup()
    compare.rows = []
    compare.summary = null
    compare.loading = false
    compare.error = ''
    compareRunSeq += 1
  }
  if (planning.active) cancelPlanning()
  if (replay.active) stopReplay()
  try {
    const payload = {
      seed: form.seed,
      trees: form.trees,
      buildings: form.buildings,
      birds: form.birds,
      planner: form.planner,
      safety: form.safety,
      agl: form.agl,
      wind_speed: form.wind,
      wind_dir: form.windDir,
      battery_soc: form.battery / 100,
      perception_range: form.perception,
      nfz: form.nfzOn ? form.nfz.map((z) => [z.x, z.z, z.r]) : [],
      start: start.value,
      goal: goal.value,
    }
    if (scenarioId.value) payload.scenario = scenarioId.value
    const params = { ...snapshotForm(), scenario: scenarioId.value }
    const res = await fetch('/api/plan', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      let msg = 'HTTP ' + res.status
      try {
        const body = await res.json()
        if (body?.detail) msg = body.detail
      } catch {}
      throw new Error(msg)
    }
    const json = await res.json()
    data.value = json
    start.value = json.start
    goal.value = json.goal
    renderResult(json)
    pushHistory(json, params, json.start, json.goal)
    saveLast(json)

    // Demo flow: search-process animation -> flight replay.
    // ?planning=0 skips the planning stage; ?replay=0 keeps the static console;
    // ?t=..&play=0 freezes a replay frame and skips the planning stage.
    if (mode.value === 'compare') {
      runCompare()
    } else if (AUTO_REPLAY) {
      if (INITIAL_REPLAY_T !== null) {
        startReplay({ t: INITIAL_REPLAY_T, playing: INITIAL_REPLAY_PLAY, view: INITIAL_REPLAY_VIEW, selectAt: INITIAL_REPLAY_T })
      } else if (!REDUCED_MOTION) {
        if (shouldShowPlanning()) beginPlanningShowcase()
        else if (canReplay.value) startReplay({ playing: INITIAL_REPLAY_PLAY, view: INITIAL_REPLAY_VIEW })
      }
    }
  } catch (e) {
    error.value = '规划失败：' + e.message
  } finally {
    loading.value = false
  }
}

function rerunHistory(h) {
  const raw = { ...(h.params || {}) }
  const sc = h.scenario || raw.scenario || null
  delete raw.scenario
  applyParams(raw)
  scenarioId.value = SCENARIO_IDS.includes(sc) ? sc : null
  mode.value = scenarioId.value ? 'xray' : 'flight'
  start.value = h.start ? [...h.start] : null
  goal.value = h.goal ? [...h.goal] : null
  runPlan()
}

function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function exportJson() {
  if (!data.value) return
  downloadText(`uav_plan_${data.value.seed}.json`, JSON.stringify({
    params: snapshotForm(), start: start.value, goal: goal.value, result: data.value,
  }, null, 2))
}

function exportCsv() {
  if (!data.value) return
  const m = data.value.metrics || {}
  const head = ['seed', 'planner', 'outcome', 'success', 'feasible', 'min_clearance_m', 'hull_clearance_m', 'path_length_m', 'flight_time_s', 'energy_wh', 'battery_pct', 'wind_max_ms', 'max_speed_ms']
  const row = [data.value.seed, data.value.planner, data.value.outcome, m.success, m.feasible, m.min_clearance, m.hull_clearance, m.path_length, m.flight_time, m.energy, m.battery_pct, m.wind_max, m.max_speed]
  const csv = '\uFEFF' + head.join(',') + '\n' + row.map((v) => (v === null || v === undefined ? '—' : v)).join(',') + '\n'
  downloadText(`uav_metrics_${data.value.seed}.csv`, csv, 'text/csv;charset=utf-8')
}

watch(pickMode, (v) => {
  if (v) error.value = ''
})

onMounted(() => {
  initScene()
  loadHistory()
  try { for (const k of LEGACY_LAST_KEYS) localStorage.removeItem(k) } catch {}
  const qp = new URLSearchParams(location.search)
  const hasOverride = ['preset', 'seed', 'trees', 'buildings', 'birds', 'safety', 'agl', 'planner', 'wind', 'windDir', 'battery', 'perception', 'nfzOn', 'replay', 'planning', 't', 'play', 'rview', 'scenario', 'mode']
    .some((k) => qp.has(k))
  if (hasOverride) {
    if (qp.get('preset')) loadPreset(qp.get('preset'))
    applyQueryOverrides(qp)
    runPlan()
  } else if (!restoreLast()) {
    runPlan()
  }
})

onBeforeUnmount(() => {
  if (treeRetryTimer) clearTimeout(treeRetryTimer)
  if (treeRetryOnFocus) {
    window.removeEventListener('focus', treeRetryOnFocus)
    document.removeEventListener('visibilitychange', treeRetryOnFocus)
  }
  if (planning.active) cancelPlanning()
  if (replay.active) stopReplay()
  cancelAnimationFrame(animId)
  if (searchAnim) clearTimeout(searchAnim)
  if (pathRevealTimer) clearTimeout(pathRevealTimer)
  if (observer) observer.disconnect()
  disposeReplayTrail()
  renderer?.domElement.removeEventListener('click', onCanvasClick)
  renderer?.dispose()
})
</script>

<style scoped>
.console {
  position: relative;
  display: grid;
  grid-template-columns: 256px 1fr 310px;
  grid-template-rows: 1fr 60px;
  gap: 12px;
  height: calc(100vh - 104px);
  height: calc(100dvh - 104px);
  min-height: 560px;
}
.console.focus-on {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr;
}
.console.focus-on .panel,
.console.focus-on .foot { display: none; }
.console.focus-on .stage {
  grid-column: 1; grid-row: 1;
  border-radius: 16px;
  box-shadow: 0 18px 44px rgba(20, 50, 72, 0.14);
}
/* Replay in X-ray mode keeps the explanation panel visible: stage + right panel. */
.console.replay-xray {
  grid-template-columns: 1fr 330px;
  grid-template-rows: 1fr;
}
.console.replay-xray .panel.left,
.console.replay-xray .foot { display: none; }
.console.replay-xray .stage { grid-column: 1; grid-row: 1; }
.console.replay-xray .panel.right { grid-column: 2; grid-row: 1; }
.console.xray-on { grid-template-columns: 256px 1fr 330px; }
.console.compare-on { grid-template-columns: 256px 1fr 300px; }
/* Planning is a full-stage takeover even when it was started from X-ray or
   Compare: without this, xray-on/compare-on (same specificity, declared later)
   kept the 3-column grid and squeezed the search stage into the left column. */
.console.focus-on, .console.focus-on.xray-on, .console.focus-on.compare-on, .console.focus-on.planning-on {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr;
}
.console.focus-on .stage, .console.focus-on.xray-on .stage, .console.focus-on.compare-on .stage {
  grid-column: 1; grid-row: 1;
}
.panel {
  background: #fff;
  border: 1px solid #dfe8ef;
  border-radius: 14px;
  padding: 16px;
  overflow-y: auto;
  box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
  scrollbar-color: #c9d8e2 transparent;
}
.panel-head {
  display: none; align-items: center; justify-content: space-between;
  margin: -2px 0 10px; padding-bottom: 8px; border-bottom: 1px solid #edf2f6;
  font-size: 12px; font-weight: 600; color: #3d5667;
}
.drawer-close {
  border: 1px solid #dbe6ee; background: #f7fafc; color: #4c6374;
  width: 28px; height: 28px; border-radius: 8px; font-size: 17px; line-height: 1; cursor: pointer;
}
.drawer-close:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.drawer-btn {
  display: none; position: absolute; top: 10px; z-index: 34;
  height: 34px; padding: 0 10px; border-radius: 9px;
  border: 1px solid rgba(20, 50, 70, 0.14); background: rgba(255, 255, 255, 0.95);
  color: #2f4b5c; font-size: 12px; font-weight: 600; cursor: pointer;
  box-shadow: 0 4px 14px rgba(20, 50, 70, 0.14); backdrop-filter: blur(8px);
}
.drawer-btn.left { left: 10px; }
.drawer-btn.right { right: 10px; }
.drawer-btn:hover { border-color: #0b9b93; color: #08736d; }
.drawer-mask {
  display: none; position: absolute; inset: 0; z-index: 40;
  background: rgba(10, 26, 40, 0.34); backdrop-filter: blur(2px);
}
/* left panel simplification */
.level-pick { margin-bottom: 10px; }
.level-pick > span { display: flex; align-items: baseline; justify-content: space-between; }
.level-pick > span small { font-size: 10px; font-weight: 400; color: #8a9ca9; }
.level-pick select { font-weight: 600; }
.scenario-tip {
  margin: 2px 0 4px; font-size: 11px; color: #4f6b6b; line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.scenario-meta .link-btn { margin: 2px 0 4px; }
.key-params label { margin-bottom: 11px; }
.fold {
  border: 1px solid #e1eaf0; border-radius: 9px; padding: 8px 10px;
  margin: 9px 0 4px; background: #f8fbfc;
}
.fold > summary { cursor: pointer; font-size: 12px; color: #3d5667; list-style: none; display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.fold > summary::-webkit-details-marker { display: none; }
.fold > summary::after { content: '▾'; flex: none; color: #8da0ad; font-size: 11px; transition: 0.15s; }
.fold[open] > summary::after { transform: rotate(180deg); }
.fold > summary small { font-weight: 400; font-size: 10px; color: #93a5b1; margin-left: auto; }
.fold label { margin: 10px 0 6px; font-size: 12px; }
.fold .preset-row { margin-top: 8px; margin-bottom: 2px; }
.fold .pick-row { margin-top: 8px; }
.sec-fold { margin-top: 12px; }
.sec-fold > summary { display: block; }
.sec-fold > summary small { display: block; margin: 2px 0 0; }
.sec-fold .dynamic { margin-top: 8px; }
.scenario-banner .sb-kicker { font-size: 9px; letter-spacing: 0.8px; color: #8a9ca9; }
.link-btn {
  border: none; background: transparent; color: #0b8079; font-size: 10px;
  padding: 2px 0; cursor: pointer; font-weight: 600;
}
.link-btn:hover { text-decoration: underline; }
.panel h3 {
  font-size: 12px;
  font-weight: 600;
  color: #6c8292;
  letter-spacing: 1px;
  margin: 4px 0 12px;
}
.panel h3 + label { margin-top: 0; }
label { display: block; margin-bottom: 14px; font-size: 13px; color: #31495a; }
label span { display: flex; justify-content: space-between; margin-bottom: 6px; }
label b { color: #0b8d85; font-weight: 600; }
label b.bad { color: #c04444; }
input[type="number"] {
  width: 100%;
  background: #f7fafc;
  border: 1px solid #cfdce5;
  color: #142633;
  padding: 8px;
  border-radius: 7px;
  font-size: 13px;
  transition: 0.14s;
}
input[type="number"]:focus,
select:focus {
  outline: none;
  border-color: #0b9b93;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(11, 155, 147, 0.14);
}
input[type="range"] { width: 100%; accent-color: #0b9b93; }
select {
  width: 100%;
  background: #f7fafc;
  border: 1px solid #cfdce5;
  color: #142633;
  padding: 8px;
  border-radius: 7px;
  font-size: 13px;
}
input[type="checkbox"] { accent-color: #0b9b93; }

.pick-row { display: flex; gap: 8px; margin-bottom: 8px; }
.pick-row button {
  flex: 1;
  background: #f7fafc;
  border: 1px solid #cfdce5;
  color: #39505f;
  padding: 8px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  transition: 0.14s;
}
.pick-row button:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.pick-row button.active { border-color: #0b9b93; color: #08736d; background: #e9f8f6; font-weight: 600; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
.dot.green { background: #168f66; }
.dot.red { background: #d94f4f; }
.delta {
  background: #f7fafc; border: 1px solid #e1eaf0; border-radius: 7px;
  padding: 6px 8px; color: #5f7686; font-size: 12px; margin: 6px 0;
}
.empty { font-size: 12px; color: #7b8f9d; margin: 6px 0; }
.coords { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #41596a; margin: 8px 0; }

.run {
  width: 100%;
  padding: 11px;
  margin-top: 8px;
  background: linear-gradient(90deg, #0b9b93, #25b6aa);
  border: none;
  border-radius: 9px;
  color: #fff;
  font-weight: 700;
  font-size: 14px;
  cursor: pointer;
  box-shadow: 0 8px 18px rgba(11, 155, 147, 0.24);
  transition: 0.14s;
}
.run:hover { filter: brightness(1.04); }
.run:disabled { opacity: 0.5; cursor: wait; }
.error { color: #c04444; font-size: 12px; margin-top: 8px; }

.stage {
  position: relative;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid #dbe5ec;
  background: #eef4f9;
  box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
}
.view-tabs {
  position: absolute; top: 12px; right: 14px; z-index: 4;
  display: flex; gap: 4px;
  background: rgba(255, 255, 255, 0.92); padding: 4px; border-radius: 9px;
  border: 1px solid rgba(20, 50, 70, 0.1);
  box-shadow: 0 4px 14px rgba(20, 50, 70, 0.1);
  backdrop-filter: blur(8px);
}
.view-tabs button {
  background: transparent; border: none; color: #546c7c;
  font-size: 12px; padding: 5px 10px; border-radius: 6px; cursor: pointer;
  transition: 0.14s;
}
.view-tabs button:hover { color: #08736d; background: #f0f8f7; }
.view-tabs button.active { background: #e4f6f4; color: #08736d; font-weight: 600; }

.cam-tabs {
  position: absolute; top: 50px; right: 14px; z-index: 4;
  display: flex; gap: 4px;
  background: rgba(255, 255, 255, 0.92); padding: 4px; border-radius: 9px;
  border: 1px solid rgba(20, 50, 70, 0.1);
  box-shadow: 0 4px 14px rgba(20, 50, 70, 0.1);
  backdrop-filter: blur(8px);
}
.cam-tabs button {
  background: transparent; border: none; color: #546c7c;
  font-size: 12px; padding: 5px 10px; border-radius: 6px; cursor: pointer;
  transition: 0.14s;
}
.cam-tabs button:hover { color: #08736d; background: #f0f8f7; }
.mode-switch {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 16;
  display: flex; gap: 3px; padding: 4px;
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(20, 50, 70, 0.12);
  border-radius: 10px; box-shadow: 0 5px 16px rgba(20, 50, 70, 0.13);
  backdrop-filter: blur(10px);
}
.mode-switch button {
  border: none; background: transparent; color: #4f6676; cursor: pointer;
  font-size: 12px; padding: 5px 11px; border-radius: 7px; transition: 0.14s; white-space: nowrap;
}
.mode-switch button:hover { color: #08736d; background: #f0f8f7; }
.mode-switch button.active { background: #0b9b93; color: #fff; font-weight: 600; box-shadow: 0 3px 8px rgba(11, 155, 147, 0.25); }
.canvas-host { width: 100%; height: 100%; }
.pick-state {
  position: absolute; top: 54px; left: 50%; transform: translateX(-50%);
  background: rgba(231, 248, 246, 0.96);
  border: 1px solid #86d2ca;
  color: #08736d;
  padding: 6px 14px; border-radius: 20px; font-size: 12px; z-index: 3;
  box-shadow: 0 6px 16px rgba(11, 155, 147, 0.14);
}
.stage-badge {
  position: absolute; top: 14px; left: 14px; z-index: 3;
  display: flex; gap: 10px; font-size: 12px; color: #4d6575;
  background: rgba(255, 255, 255, 0.9); padding: 6px 10px; border-radius: 8px;
  border: 1px solid rgba(20, 50, 70, 0.1);
  box-shadow: 0 4px 14px rgba(20, 50, 70, 0.1);
  backdrop-filter: blur(8px);
}
.stage-badge .ok { color: #087b62; font-weight: 600; }
.stage-badge .bad { color: #c04444; font-weight: 600; }
.tree-retry {
  position: absolute; top: 54px; left: 14px; z-index: 15;
  padding: 5px 10px; border-radius: 8px; border: 1px solid #e8c98b;
  background: rgba(255, 251, 240, 0.94); color: #8a5c12;
  font-size: 11px; cursor: pointer;
  box-shadow: 0 4px 12px rgba(60, 40, 10, 0.1);
}
.tree-retry:hover { border-color: #d9a94a; background: #fff7e6; }

.fail-banner {
  background: #fff5f3;
  border: 1px solid #f0c9c4;
  border-left: 3px solid #d3554e;
  border-radius: 9px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.fail-banner b { display: block; font-size: 13px; color: #b83c36; margin-bottom: 4px; }
.fail-banner span { font-size: 11px; line-height: 1.55; color: #8a4d47; }

.metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 18px; }
.metric {
  background: #f7fafc;
  border: 1px solid #e1eaf0;
  border-radius: 9px;
  padding: 10px;
}
.metric span { display: block; font-size: 11px; color: #718796; margin-bottom: 4px; }
.metric b { font-size: 16px; color: #152b38; }
.metric.pass { border-color: #a9dfd9; background: #f4fbfa; }
.metric.pass b { color: #087b62; }
.metric.fail { border-color: #efc4c0; background: #fff8f7; }
.metric.fail b { color: #c04444; }

.segments { display: flex; flex-direction: column; gap: 6px; }
.seg { display: flex; justify-content: space-between; align-items: center; background: #f7fafc; padding: 8px 10px; border-radius: 7px; transition: 0.14s; }
.seg.clickable { cursor: pointer; }
.seg.clickable:hover { background: #f0faf9; }
.seg.active { background: #e7f8f6; box-shadow: inset 0 0 0 1px #8fd6cf; }
.seg-beh { font-size: 12px; font-weight: 700; }
.seg-beh.cruise { color: #087b73; }
.seg-beh.detour { color: #a56808; }
.seg-beh.hover { color: #c04444; }
.seg-time { font-size: 11px; color: #7b8f9d; font-variant-numeric: tabular-nums; }

.dynamic { display: flex; flex-direction: column; gap: 6px; }
.dyn-row {
  display: flex; justify-content: space-between; align-items: center;
  background: #f7fafc; padding: 8px 10px; border-radius: 7px; font-size: 12px;
}
.dyn-row span { color: #647b8b; }
.dyn-row b { color: #152b38; font-weight: 600; }
.dyn-row b.ok { color: #0b8a60; }
.dyn-row b.bad { color: #c04444; }

.foot {
  grid-column: 1 / 4;
  display: flex; align-items: center; justify-content: space-between;
  background: #fff; border: 1px solid #dfe8ef; border-radius: 14px;
  padding: 0 18px; font-size: 12px; color: #647b8b;
  box-shadow: 0 10px 26px rgba(26, 55, 75, 0.06);
}
.legend { display: flex; gap: 18px; flex-wrap: wrap; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: middle; }
.sw.path { background: #0b9b93; }
.sw.direct { background: #d3554e; }
.sw.search { background: #37b3ac; opacity: 0.65; }
.sw.tree { background: #5f9162; }
.sw.building { background: #93a2ae; }
.sw.bird { background: #d94a5c; }
.sw.start { background: #17966b; }
.sw.goal { background: #d94f4f; }
.sw.nfz { background: #e06060; opacity: 0.8; }

/* ---- controls: presets, sticky run bar ---------------------------------- */
.scenario-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.scenario-row button {
  background: #f2f9f8; border: 1px solid #bfe1de; color: #145a57;
  border-radius: 10px; padding: 5px 9px; font-size: 11px; font-weight: 600; cursor: pointer;
  transition: 0.14s;
}
.scenario-row button:hover { border-color: #0b9b93; background: #fff; }
.scenario-row button.active { background: #0b9b93; border-color: #0b9b93; color: #fff; box-shadow: 0 4px 10px rgba(11, 155, 147, 0.25); }
.scenario-meta {
  background: #f5fbfa; border: 1px solid #d3ebe8; border-radius: 9px;
  padding: 8px 9px; margin-bottom: 12px;
}
.scenario-meta-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; }
.scenario-meta-head b { font-size: 11px; color: #143f3d; }
.scenario-meta ul { margin: 0; padding-left: 15px; }
.scenario-meta li { font-size: 10px; color: #5a7372; line-height: 1.55; margin-bottom: 2px; }
.scenario-lock { margin: 4px 0 0; font-size: 10px; color: #7d9096; line-height: 1.5; }
.scenario-banner {
  display: flex; flex-direction: column; gap: 1px;
  background: #f3fbfa; border: 1px solid #cdeae7; border-radius: 9px;
  padding: 7px 9px; margin: 7px 0 0;
}
.scenario-banner b { font-size: 11px; color: #123f3d; }
.scenario-banner span { font-size: 10px; color: #63807f; line-height: 1.45; }
.kpi-strip {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 8px 0 2px;
}
.kpi-strip div {
  background: #f7fafc; border: 1px solid #e6edf2; border-radius: 7px;
  padding: 4px 5px; text-align: center; min-width: 0;
}
.kpi-strip span { display: block; font-size: 9px; color: #8a9ca9; }
.kpi-strip b { display: block; font-size: 11px; color: #16303f; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.preset-row button {
  background: #f7fafc; border: 1px solid #d5e1e9; color: #40596a;
  border-radius: 12px; padding: 4px 9px; font-size: 11px; cursor: pointer;
  transition: 0.14s;
}
.preset-row button:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.seed-row { display: flex; gap: 6px; }
.seed-row input { flex: 1; }
.mini {
  background: #f7fafc; border: 1px solid #d5e1e9; color: #40596a;
  border-radius: 7px; padding: 0 8px; font-size: 11px; cursor: pointer; white-space: nowrap;
  transition: 0.14s;
}
.mini:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.ghost {
  background: #f7fafc; border: 1px solid #d5e1e9; color: #324a5a;
  border-radius: 8px; padding: 8px 10px; font-size: 12px; cursor: pointer;
  transition: 0.14s;
}
.ghost:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.ghost:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-row { display: flex; gap: 8px; margin: 8px 0; }
.btn-row .ghost { flex: 1; }

.runbar {
  position: sticky; bottom: -16px; z-index: 5;
  display: flex; gap: 8px; align-items: stretch;
  margin: 10px -16px -16px; padding: 12px 16px 16px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0), #fff 35%);
}
.runbar .run { flex: 1; margin-top: 0; }
.runbar .ghost { padding: 0 10px; font-size: 11px; }

.adv {
  border: 1px solid #e1eaf0; border-radius: 9px; padding: 8px 10px;
  margin: 10px 0 6px; background: #f7fafc;
}
.adv summary { cursor: pointer; font-size: 12px; color: #3d5667; }
.adv label { margin: 10px 0 6px; font-size: 12px; }
.nfz-edit { margin-top: 8px; }
.nfz-head {
  display: grid; grid-template-columns: 34px 1fr 1fr 1fr; gap: 4px;
  font-size: 10px; color: #6f8494; text-align: center; margin-bottom: 2px;
}
.nfz-row {
  display: grid; grid-template-columns: 34px 1fr 1fr 1fr; gap: 4px;
  align-items: center; margin-bottom: 4px;
}
.nfz-row span { font-size: 10px; color: #647b8b; }
.nfz-row input { padding: 4px 2px; font-size: 11px; min-width: 0; }
.check-line { display: flex; align-items: center; gap: 6px; }
.check-line input { width: auto; }

.verdict {
  background: #f7fafc; border: 1px solid #e1eaf0; border-radius: 11px;
  padding: 10px 12px; margin-bottom: 10px;
}
.verdict span { display: block; font-size: 11px; color: #6c8292; letter-spacing: 1px; margin-bottom: 4px; }
.verdict b { font-size: 18px; color: #122a39; }
.verdict.ok { border-color: #a9dfd9; background: #f4fbfa; }
.verdict.ok b { color: #087b62; }
.verdict.bad { border-color: #efc4c0; background: #fff8f7; }
.verdict.bad b { color: #c04444; }
.verdict.warn { border-color: #ecd29a; background: #fffbef; }
.verdict.warn b { color: #a56808; }
.verdict-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.verdict-head span { display: inline; margin: 0; font-size: 11px; color: #6c8292; letter-spacing: 1px; }
.cache-tag {
  display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 999px;
  background: #e4f6f4; color: #08736d; font-size: 10px; font-style: normal; letter-spacing: 0;
}
.verdict-head .replay-open { padding: 2px 8px; }

.dyn-sub { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.dyn-sub .dyn-row { background: #f1f6f9; font-size: 11px; padding: 6px 10px; }

.seg-main { display: flex; flex-direction: column; gap: 2px; }
.seg-why { font-size: 10px; color: #7b8f9d; }
.seg-beh.return { color: #c04444; }
.seg-beh.climb { color: #2c78b6; }

.hist {
  margin-top: 8px; border: 1px solid #e1eaf0; border-radius: 9px;
  padding: 8px 10px; background: #f7fafc;
}
.hist summary { cursor: pointer; font-size: 12px; color: #3d5667; }
.hist-row {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 8px 0; border-top: 1px solid #e2ebf1;
}
.hist-main { flex: 1 1 100%; display: flex; gap: 8px; align-items: center; font-size: 11px; color: #647b8b; }
.hist-main b { font-size: 12px; }
.hist-main b.ok { color: #087b62; }
.hist-main b.bad { color: #c04444; }
.hist-meta { flex: 1; font-size: 10px; color: #7b8f9d; }
.hist-clear { margin-top: 8px; }
.legend { gap: 14px; }

/* ---- planning process --------------------------------------------------- */
.planning-hud {
  position: absolute; top: 14px; left: 14px; z-index: 16;
  min-width: 330px; max-width: min(560px, calc(100% - 110px));
  background: rgba(255, 255, 255, 0.93);
  border: 1px solid rgba(190, 132, 26, 0.32);
  border-radius: 11px; padding: 9px 12px 8px;
  box-shadow: 0 8px 24px rgba(20, 50, 70, 0.14);
  backdrop-filter: blur(9px);
}
.planning-top { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #40596a; }
.planning-top b { font-size: 13px; color: #122a39; font-weight: 700; }
.plan-steps { display: flex; align-items: center; gap: 5px; margin-left: 4px; font-size: 11px; color: #728797; white-space: nowrap; }
.plan-steps span.active { color: #a56808; font-weight: 700; }
.plan-steps span.done { color: #0b8a60; font-weight: 600; }
.plan-steps i { font-style: normal; color: #b3c1cb; }
.plan-bar { height: 4px; margin-top: 8px; background: #e3edf3; border-radius: 3px; overflow: hidden; }
.plan-bar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #0b9b93, #e3a72f); transition: width 0.12s linear; }
.plan-meta { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 6px; font-size: 10px; color: #647b8b; font-variant-numeric: tabular-nums; }
.plan-skip {
  position: absolute; top: 14px; right: 14px; z-index: 17;
  background: rgba(255, 255, 255, 0.94); border: 1px solid #d5e1e9; color: #31495a;
  border-radius: 8px; padding: 6px 12px; font-size: 11px; cursor: pointer;
  backdrop-filter: blur(8px); box-shadow: 0 4px 14px rgba(20, 50, 70, 0.12);
  transition: 0.14s;
}
.plan-skip:hover { border-color: #d9a13a; color: #a56808; background: #fff; }

/* ---- replay demo -------------------------------------------------------- */
.replay-hud {
  position: absolute; top: 14px; left: 14px; z-index: 12;
  display: flex; align-items: center; gap: 10px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(11, 155, 147, 0.32);
  border-radius: 10px; padding: 7px 12px;
  font-size: 12px; color: #40596a;
  box-shadow: 0 6px 18px rgba(20, 50, 70, 0.12);
  backdrop-filter: blur(8px);
}
.replay-hud b { font-size: 13px; color: #122a39; font-weight: 700; }
.replay-tag { color: #0b8d85; letter-spacing: 2px; font-size: 11px; font-weight: 600; }
.replay-bird-alert {
  position: absolute; top: 54px; left: 14px; z-index: 12;
  display: flex; align-items: center; gap: 6px;
  max-width: min(560px, calc(100% - 28px));
  padding: 5px 11px; border-radius: 999px;
  background: rgba(255, 247, 232, 0.96); border: 1px solid #ecc98f; color: #8a4b0c;
  font-size: 11px; font-weight: 600; line-height: 1.4;
  box-shadow: 0 5px 16px rgba(20, 50, 70, 0.14); backdrop-filter: blur(8px);
}
.replay-bird-alert .ba-icon { flex: none; font-size: 10px; color: #e08a1e; }
.replay-bird-alert .ba-text { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.replay-bird-alert .ba-mode { flex: none; font-style: normal; font-size: 9px; color: #7b8f9d; border-left: 1px solid #e5d2af; padding-left: 6px; margin-left: 2px; white-space: nowrap; }
.replay-bird-alert.near { background: rgba(255, 246, 229, 0.96); }
.replay-bird-alert.hot { background: rgba(255, 239, 238, 0.97); border-color: #eeaaa6; color: #b8372f; }
.replay-bird-alert.hot .ba-icon { color: #e24b4b; }
.replay-bird-alert.hot .ba-mode { border-left-color: #ecc4c0; }
.replay-overlay {
  position: absolute; inset: 0; z-index: 6;
  background: #f5f9fc;
}
.rv-fade-enter-active,
.rv-fade-leave-active {
  transition: opacity 0.44s ease, transform 0.44s ease;
}
.rv-fade-enter-from,
.rv-fade-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.985);
}
.rv-fade-leave-active { pointer-events: none; }
.replay-overlay :deep(.topview),
.replay-overlay :deep(.profile) { width: 100%; height: 100%; }
.replay-overlay.replay-top { padding: 68px 22px 88px; }
.replay-overlay.replay-profile { padding: 64px 28px 88px; }
.replay-mini {
  position: absolute; right: 16px; bottom: 94px; z-index: 8;
  width: 270px; height: 232px; padding: 0;
  border: 1px solid rgba(11, 155, 147, 0.35);
  border-radius: 11px; overflow: hidden;
  background: #f8fbfd; cursor: pointer;
  box-shadow: 0 10px 26px rgba(18, 45, 65, 0.16);
  transition: 0.14s;
}
.replay-mini:hover { border-color: #0b9b93; }
.replay-mini.rv-fade-enter-active,
.replay-mini.rv-fade-leave-active {
  transition: opacity 0.44s ease, transform 0.44s ease;
}
.replay-mini :deep(.topview) { width: 100%; height: 100%; }

/* X-ray: one compact tabbed 2D dock (top / profile) keeps 3D primary */
.xray-docks {
  position: absolute; right: 14px; bottom: 86px; z-index: 8;
  width: 226px;
}
.console.xray-on .xray-docks { bottom: 14px; }
.xdock {
  height: 196px; display: flex; flex-direction: column; overflow: hidden;
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(20, 50, 70, 0.14);
  border-radius: 10px; box-shadow: 0 8px 22px rgba(18, 45, 65, 0.16);
  backdrop-filter: blur(8px);
}
.xdock-head {
  flex: none; display: flex; align-items: center; justify-content: space-between;
  padding: 4px 5px 4px 6px;
}
.xdock-tabs { display: flex; gap: 2px; }
.xdock-tabs button {
  border: none; background: transparent; color: #6a7f8e; font-size: 10px;
  padding: 3px 7px; border-radius: 6px; cursor: pointer;
}
.xdock-tabs button.active { background: #e7f8f6; color: #08736d; font-weight: 600; }
.xdock-close {
  border: none; background: transparent; color: #8a9da9; font-size: 14px;
  width: 22px; height: 22px; line-height: 1; cursor: pointer; border-radius: 6px;
}
.xdock-close:hover { background: #eef6f8; color: #08736d; }
.xray-dock-open {
  position: absolute; right: 14px; bottom: 86px; z-index: 9;
  padding: 5px 9px; border-radius: 8px; border: 1px solid rgba(20, 50, 70, 0.14);
  background: rgba(255, 255, 255, 0.94); color: #335261; font-size: 10px; cursor: pointer;
  box-shadow: 0 4px 12px rgba(20, 50, 70, 0.12); backdrop-filter: blur(8px);
}
.console.xray-on .xray-dock-open { bottom: 14px; }
.xdock :deep(.topview),
.xdock :deep(.profile) { flex: 1; min-height: 0; width: 100%; height: auto; background: transparent; border: none; box-shadow: none; }
.xdock :deep(.topview) { border-radius: 0 0 10px 10px; }

/* X-ray replay event strip */
.event-strip {
  position: absolute; left: 14px; right: 274px; bottom: 78px; z-index: 9;
  display: flex; gap: 4px; overflow-x: auto; padding: 5px 6px;
  background: rgba(255, 255, 255, 0.93); border: 1px solid rgba(20, 50, 70, 0.12);
  border-radius: 9px; box-shadow: 0 6px 18px rgba(20, 50, 70, 0.12);
  backdrop-filter: blur(8px); scrollbar-width: thin;
}
.es-ev {
  flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: #4d6575; font-size: 10px; cursor: pointer; white-space: nowrap; transition: 0.14s;
}
.es-ev:hover { background: #f0f8f7; border-color: #cfe7e4; }
.es-ev i { width: 5px; height: 5px; border-radius: 50%; background: #9fb2bf; }
.es-ev.high i { background: #0b9b93; }
.es-ev.active { background: #e7f8f6; border-color: #8fd6cf; color: #08736d; }
.es-ev span { font-family: ui-monospace, Consolas, monospace; font-size: 9px; color: #8fa1ad; }
.es-ev b { font-weight: 600; }
.replay-bar {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%);
  z-index: 14; width: min(1180px, calc(100% - 28px));
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid rgba(20, 50, 70, 0.12);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(10px);
  box-shadow: 0 12px 32px rgba(18, 45, 65, 0.16);
}
.replay-bar button {
  background: #f7fafc; border: 1px solid #d5e1e9; color: #31495a;
  border-radius: 8px; padding: 5px 9px; font-size: 11px;
  cursor: pointer; white-space: nowrap; transition: 0.14s;
}
.replay-bar button:hover { border-color: #0b9b93; color: #08736d; background: #fff; }
.replay-bar button.active { background: #e4f6f4; color: #08736d; border-color: #8fd6cf; font-weight: 600; }
.replay-bar .rbtn.play {
  width: 34px; height: 32px; padding: 0; font-size: 12px;
  color: #fff; background: linear-gradient(180deg, #12a79e, #0b8d85); border-color: #0b8d85;
  box-shadow: 0 4px 10px rgba(11, 155, 147, 0.25);
}
.replay-bar .rbtn.play:hover { background: linear-gradient(180deg, #0e9a91, #087a73); color: #fff; }
.replay-bar .rbtn.exit { border-color: #f0cbc7; color: #b83c36; background: #fff7f6; }
.replay-bar .rbtn.exit:hover { border-color: #d3554e; color: #b83c36; background: #fff; }
.replay-bar .rscrub {
  flex: 1 1 180px; min-width: 120px; height: 20px;
  accent-color: #0b9b93; cursor: pointer;
}
.replay-bar .rtime {
  font-size: 11px; color: #5b7181; white-space: nowrap;
  min-width: 88px; text-align: center; font-variant-numeric: tabular-nums;
}
.replay-bar .rgroup {
  display: flex; gap: 4px; align-items: center;
  padding-left: 8px; border-left: 1px solid #e2ebf1;
}

/* ---------------- responsive / observation-first layout ---------------- */
@media (min-width: 1280px) and (max-width: 1439px) {
  .console { grid-template-columns: 236px 1fr 300px; }
  .console.xray-on { grid-template-columns: 236px 1fr 322px; }
  .console.compare-on { grid-template-columns: 236px 1fr 296px; }
  .console.replay-xray { grid-template-columns: 1fr 318px; }
  .panel { padding: 14px; }
  .xray-docks { width: 208px; }
  .xdock { height: 178px; }
  .runbar { margin: 10px -14px -14px; padding: 10px 14px 14px; }
}
@media (max-width: 1279px) {
  .console, .console.xray-on, .console.compare-on, .console.replay-xray {
    grid-template-columns: 1fr; grid-template-rows: 1fr;
    height: calc(100dvh - 88px); min-height: 420px; gap: 0;
  }
  .console .stage, .console.focus-on .stage, .console.replay-xray .stage { grid-column: 1; grid-row: 1; }
  .foot { display: none !important; }
  .drawer-btn { display: inline-flex; align-items: center; }
  .drawer-mask { display: block; }
  .panel {
    position: absolute; top: 0; bottom: 0; width: min(360px, 92vw); z-index: 45;
    display: none; border-radius: 14px; padding: 14px;
    box-shadow: 0 22px 54px rgba(12, 34, 52, 0.34);
  }
  .panel.left { left: 0; }
  .panel.right { right: 0; }
  .panel.open { display: block !important; }
  .console.focus-on .panel { display: none; }
  .console.replay-xray .panel.right { display: none; }
  .console.focus-on .panel.open, .console.replay-xray .panel.right.open { display: block !important; }
  .console.planning-on .panel, .console.planning-on .panel.open { display: none !important; }
  .console.planning-on .drawer-btn, .console.planning-on .drawer-mask { display: none !important; }
  .panel-head { display: flex; }
  .runbar { margin: 10px -14px -14px; padding: 10px 14px 14px; }
  .stage-badge, .view-tabs, .cam-tabs { display: none !important; }
  .mode-switch { top: 10px; }
  .pick-state { top: 52px; }
  .replay-hud { top: 56px; left: 10px; }
  .replay-bird-alert { top: 96px; left: 10px; max-width: calc(100% - 20px); }
  .replay-mini { width: 214px; height: 186px; right: 10px; bottom: 78px; }
  .replay-overlay.replay-top { padding: 54px 10px 80px; }
  .replay-overlay.replay-profile { padding: 54px 10px 80px; }
  .replay-bar { width: calc(100% - 16px); bottom: 8px; padding: 6px 8px; gap: 5px; }
  .replay-bar button { padding: 4px 7px; font-size: 10px; }
  .replay-bar .rgroup { padding-left: 5px; gap: 3px; }
  .replay-bar .rscrub { flex: 1 1 100px; min-width: 80px; }
  .replay-bar .rtime { min-width: 74px; font-size: 10px; }
  .event-strip { left: 8px; right: 232px; bottom: 70px; }
  .xray-docks { right: 10px; bottom: 74px; width: 208px; }
  .xdock { height: 178px; }
  .xray-dock-open { right: 10px; bottom: 74px; }
  .tour-card { left: 8px; right: 8px; transform: none; width: auto; bottom: 76px; }
  .compare-panel { top: 54px; left: 8px; right: 8px; width: auto; max-height: calc(100% - 64px); }
}
@media (max-width: 900px) {
  .xray-docks, .xray-dock-open { display: none !important; }
  .replay-mini { display: none; }
  .event-strip { right: 8px; bottom: 70px; }
  .replay-bar .rgroup[aria-label="回放速度"] { display: none; }
  /* planning HUD: leave the top-right corner for 跳过 and let the steps wrap */
  .planning-hud { left: 10px; top: 10px; right: 74px; min-width: 0; max-width: none; padding: 8px 10px 7px; }
  .planning-top { flex-wrap: wrap; row-gap: 2px; font-size: 11px; }
  .planning-top b { font-size: 12px; }
  .plan-steps { margin-left: 0; font-size: 10px; gap: 3px; }
  .plan-meta { gap: 8px; margin-top: 4px; }
  .plan-skip { top: 10px; right: 10px; padding: 5px 9px; font-size: 10px; }
}
@media (max-width: 700px) {
  .console, .console.xray-on, .console.compare-on, .console.replay-xray { height: calc(100dvh - 72px); }
  .replay-bar .rgroup[aria-label="回放视角"] { display: none; }
  .replay-bar .rtime { min-width: 64px; font-size: 9px; }
  .mode-switch { top: 8px; }
  .mode-switch button { font-size: 11px; padding: 5px 8px; }
  .drawer-btn { top: 8px; }
  .replay-hud { top: 52px; }
  .event-strip { bottom: 68px; }
  .tour-card { bottom: 74px; }
  .tour-hint { display: none; }
  .compare-panel { top: 52px; max-height: calc(100% - 60px); }
}
@media (max-width: 480px) {
  .mode-switch { left: 8px; right: 8px; transform: none; justify-content: center; }
  .mode-switch button { flex: 1; padding: 5px 4px; font-size: 10px; }
  .drawer-btn { top: 50px; height: 30px; padding: 0 8px; font-size: 11px; }
  .replay-hud { top: 88px; }
  .replay-bird-alert { top: 128px; left: 8px; font-size: 10px; padding: 4px 8px; }
  .replay-bird-alert .ba-mode { display: none; }
  .pick-state { top: 88px; }
  .panel { width: 94vw; padding: 12px; }
  .replay-bar { bottom: 6px; width: calc(100% - 8px); padding: 5px 6px; }
  .replay-bar .rbtn.exit { padding: 4px 6px; }
  .event-strip { bottom: 64px; left: 6px; right: 6px; }
  .tour-card { left: 6px; right: 6px; bottom: 68px; }
  .compare-panel { top: 88px; left: 6px; right: 6px; max-height: calc(100% - 96px); }
  .replay-overlay.replay-top, .replay-overlay.replay-profile { padding: 100px 8px 76px; }
}
@keyframes replayFade {
  from { opacity: 0; }
  to { opacity: 1; }
}
</style>