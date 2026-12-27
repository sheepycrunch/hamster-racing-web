// Keep v11's key. The survival record is a separate, integral 60 Hz count.
export const SAVE_KEY = 'hamster_dumpster_save_v11';
export const BOSS_STAGE = 14, BONUS_STAGE = 15;

export function currentStorage() {
  try {
    if (typeof window !== 'undefined') return window.localStorage;
    // Headless tests can supply a value. Avoid invoking Node's experimental
    // localStorage getter and touching the developer's browser save.
    return Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value;
  } catch { return null; }
}

// Legacy hats have two mutually exclusive top pieces.
export function loadSave(store) {
  let data;
  try { data = JSON.parse(store?.getItem(SAVE_KEY)) || {}; } catch { data = {}; }
  const uint = (x, max) => Number.isFinite(x) ? Math.max(0, Math.min(max, Math.trunc(x))) : 0;
  let unlocked = uint(data.unlocked, BOSS_STAGE);
  const epilogueSeen = data.epilogueSeen === true || data.epilogueSeen === 1;
  let clears = Number.isInteger(data.clears) ? data.clears & 127 : null;
  if (clears === null) {
    if (epilogueSeen && (unlocked === 3 || unlocked === 5)) unlocked++;
    clears = unlocked > 6 ? 0 : (1 << unlocked) - 1;
  }
  const bonusUnlocked = unlocked === BOSS_STAGE && (data.bonusUnlocked === true || data.bonusUnlocked === 1);
  const save = {
    ...data, stage: uint(data.stage, BONUS_STAGE), unlocked, bonusUnlocked,
    bonusBest: bonusUnlocked ? uint(data.bonusBest, 0xffffffff) : 0,
    tutDone: data.tutDone === true || data.tutDone === 1,
    introSeen: data.introSeen === true || data.introSeen === 1,
    epilogueSeen, clears,
    endingSeen: data.endingSeen === true || data.endingSeen === 1,
    sparTip: data.sparTip === true || data.sparTip === 1,
    lang: data.lang === 1 ? 1 : 0,
    seeds: uint(data.seeds, 0xffffffff), best: uint(data.best, 0xffffffff),
    skills: data.skills & 0xfd, owned: data.owned & 7, equip: data.equip & data.owned & 7,
  };
  if ((save.equip & 3) === 3) save.equip &= ~2;
  for (const [key, max] of [['coat', 16], ['costume', 10]]) {
    const id = save[key];
    const mask = save[key+'s'] = (save[key+'s'] & ((2 << max)-1)) | 1;
    if (!Number.isInteger(id) || id < 0 || id > max || !(mask & (1 << id))) save[key] = 0;
  }
  return save;
}
