import { sound } from '../ui/sound.js';
/* 音效门面：委托至纯 Web Audio 程序化拟音引擎 js/ui/sound.js，零外部音频资源。 */
import { ctx } from './ctx.js';

function isAllowed() {
  if (sound.isMuted()) return false;
  if (ctx.save && ctx.save.sound === false && !sound.hasExplicitPreference()) return false;
  return true;
}

export const sfx = {
  isMuted: () => !isAllowed(),
  setMuted: (muted) => {
    const next = sound.setMuted(Boolean(muted), { persist: true });
    if (ctx.save) ctx.save.sound = !next;
    return next;
  },
  toggleMuted: () => {
    const next = sound.toggleMuted();
    if (ctx.save) ctx.save.sound = !next;
    return next;
  },
  unlock: () => sound.unlock(),
  tear: () => (isAllowed() ? sound.packTear() : false),
  flip: () => (isAllowed() ? sound.cardFlip() : false),
  reveal: (tier) => (isAllowed() ? sound.reveal(tier) : false),
  coin: () => (isAllowed() ? sound.chime('coin') : false),
  buy: () => (isAllowed() ? sound.chime('buy') : false),
  trophy: () => (isAllowed() ? sound.chime('trophy') : false),
  complete: () => (isAllowed() ? sound.chime('complete') : false),
  click: () => (isAllowed() ? sound.chime('click') : false),
  unmute: () => (isAllowed() ? sound.chime('unmute') : false),
};
