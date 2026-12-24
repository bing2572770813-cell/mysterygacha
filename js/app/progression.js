/* 收集进度共享常量：里程碑档位与成套卡包最小张数阈值。 */

/* 阶梯式收集里程碑（规范配置）：在保留既有 0.25/0.5/0.75/1 键值兼容旧存档的基础上，补齐前期 5%/10% 目标。 */
export const COLLECTION_MILESTONES = Object.freeze([
  Object.freeze({ at: 0.05, reward: 80, name: '初入秘库' }),
  Object.freeze({ at: 0.1, reward: 140, name: '十分之一' }),
  Object.freeze({ at: 0.25, reward: 240, name: '四分之一' }),
  Object.freeze({ at: 0.5, reward: 480, name: '过半' }),
  Object.freeze({ at: 0.75, reward: 900, name: '四分之三' }),
  Object.freeze({ at: 1, reward: 2000, name: '全收集' }),
]);

/* 集市成套卡包与成套保底徽章的最小套装张数阈值（排除 2 张的「散见符号」）。 */
export const PACK_SET_MIN_CARDS = 4;
