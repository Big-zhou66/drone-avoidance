<template>
  <div class="tour-card" v-if="step">
    <div class="tour-top">
      <span class="tour-kicker">30 s 答辩导览 · {{ index + 1 }} / {{ total }}</span>
      <span class="tour-title">{{ step.title }}</span>
    </div>
    <p class="tour-text">{{ step.text }}</p>
    <div class="tour-bar"><i :style="{ width: ((index + 1) / total) * 100 + '%' }"></i></div>
    <div class="tour-foot">
      <span class="tour-hint">自动推进中，可随时手动切换</span>
      <div class="tour-btns">
        <button type="button" @click="$emit('prev')" :disabled="index <= 0">上一步</button>
        <button type="button" class="primary" @click="$emit('next')">{{ index + 1 >= total ? '完成' : '下一步' }}</button>
        <button type="button" @click="$emit('exit')">退出导览</button>
      </div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  step: { type: Object, default: null },
  index: { type: Number, default: 0 },
  total: { type: Number, default: 1 },
})
defineEmits(['prev', 'next', 'exit'])
</script>

<style scoped>
.tour-card {
  position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); z-index: 19;
  width: min(680px, calc(100% - 330px));
  background: rgba(255, 255, 255, 0.96); border: 1px solid rgba(20, 50, 70, 0.14);
  border-radius: 12px; padding: 11px 14px 9px;
  box-shadow: 0 14px 36px rgba(20, 50, 70, 0.22); backdrop-filter: blur(12px);
}
.tour-top { display: flex; align-items: baseline; gap: 10px; }
.tour-kicker { flex: none; font-size: 10px; font-weight: 700; letter-spacing: 0.6px; color: #0b9b93; }
.tour-title { font-size: 14px; font-weight: 700; color: #14313f; }
.tour-text { margin: 6px 0 8px; font-size: 12px; line-height: 1.65; color: #3d5565; }
.tour-bar { height: 3px; border-radius: 3px; background: #e7f0f4; overflow: hidden; }
.tour-bar i { display: block; height: 100%; background: linear-gradient(90deg, #0b9b93, #38b8a9); transition: width 0.3s; }
.tour-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; gap: 8px; }
.tour-hint { font-size: 10px; color: #93a5b1; }
.tour-btns { display: flex; gap: 5px; }
.tour-btns button {
  padding: 4px 10px; border-radius: 6px; border: 1px solid #d8e3ea;
  background: #fff; color: #34505f; font-size: 11px; cursor: pointer;
}
.tour-btns button:hover { border-color: #9bcfca; color: #08736d; }
.tour-btns button.primary { background: #0b9b93; border-color: #0b9b93; color: #fff; }
.tour-btns button.primary:hover { background: #087f79; color: #fff; }
.tour-btns button:disabled { opacity: 0.45; cursor: default; }
@media (max-width: 1279px) {
  .tour-card { left: 8px; right: 8px; transform: none; width: auto; bottom: 76px; }
}
@media (max-width: 700px) {
  .tour-card { bottom: 74px; padding: 9px 10px 8px; }
  .tour-title { font-size: 13px; }
  .tour-text { font-size: 11px; line-height: 1.55; margin: 5px 0 7px; }
  .tour-hint { display: none; }
  .tour-foot { margin-top: 6px; }
}
@media (max-width: 480px) {
  .tour-card { left: 6px; right: 6px; bottom: 68px; }
  .tour-kicker { font-size: 9px; }
  .tour-title { font-size: 12px; }
  .tour-btns button { padding: 4px 8px; font-size: 10px; }
}
</style>