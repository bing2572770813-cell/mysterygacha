/* 发布守门：还没做好的功能先不露出，代码留着。
   改这里就够，视图、委托、奖杯都会跟着开关走。

   synth      合成。会消耗图鉴本体（只剩一张的材料直接消失），产出多半是已拥有的卡，
              30 条配方里大部分是「拿三张换一张你早就有的」。逻辑能跑，玩法没想清楚。
   rarePack   稀有包。250 星辰换一张 R+，回收期望约 6 星辰，又比成套包贵、还不能定向 —— 被完全支配。
   rotateShelf 轮换货架。和今日货架、卡详情里的定向兑换重复，只多一个六小时定时器。
   craftSort  图鉴里「按资料完整度」排序。作者的内部指标，玩家看不懂也不该看到。 */
export const FEATURES = {
  synth: false,
  rarePack: false,
  rotateShelf: false,
  craftSort: false,
};

/* 被关掉的功能会带走它的委托与奖杯，别让每日任务出现做不了的项目 */
export const OFF_QUESTS = FEATURES.synth ? [] : ['synth1', 'synth2', 'synth3'];
export const OFF_TROPHIES = FEATURES.synth ? [] : ['synth1', 'synth5'];
