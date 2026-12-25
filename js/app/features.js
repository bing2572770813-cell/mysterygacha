/* 已下线功能的兼容常量：
   合成（synth）、稀有包（rarePack）、轮换货架（rotateShelf）、内部完整度排序（craftSort）
   已从界面移除；此处保留只读常量，供状态层与其它模块过滤历史委托/奖杯及保持导入兼容。 */
export const FEATURES = Object.freeze({
  synth: false,
  rarePack: false,
  rotateShelf: false,
  craftSort: false,
});

/* 过滤已移除的合成类每日委托与奖杯，避免旧存档或核心定义中残留不可完成项 */
export const OFF_QUESTS = Object.freeze(['synth1', 'synth2', 'synth3']);
export const OFF_TROPHIES = Object.freeze(['synth1', 'synth5']);

/* 兼容导出：里程碑规范配置已迁至 js/app/progression.js */
export { COLLECTION_MILESTONES as MILESTONES } from './progression.js';
