/* 历史兼容常量：
   过滤已移除的合成类每日委托与奖杯，避免旧存档或核心定义中残留不可完成项；
   FEATURES 保留为空冻结对象以兼容路由层导入。 */
export const FEATURES = Object.freeze({});

export const OFF_QUESTS = Object.freeze(['synth1', 'synth2', 'synth3']);
export const OFF_TROPHIES = Object.freeze(['synth1', 'synth5']);

/* 兼容导出：里程碑规范配置已迁至 js/app/progression.js */
export { COLLECTION_MILESTONES as MILESTONES } from './progression.js';
