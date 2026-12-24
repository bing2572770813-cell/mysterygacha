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

/* 阶梯式收集里程碑（规范配置）：在保留既有 0.25/0.5/0.75/1 键值兼容旧存档的基础上，补齐前期 5%/10% 目标。 */
export const MILESTONES = Object.freeze([
  Object.freeze({ at: 0.05, reward: 80, name: '初入秘库' }),
  Object.freeze({ at: 0.1, reward: 140, name: '十分之一' }),
  Object.freeze({ at: 0.25, reward: 240, name: '四分之一' }),
  Object.freeze({ at: 0.5, reward: 480, name: '过半' }),
  Object.freeze({ at: 0.75, reward: 900, name: '四分之三' }),
  Object.freeze({ at: 1, reward: 2000, name: '全收集' }),
]);
