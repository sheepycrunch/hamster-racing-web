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

// Keep the active fields in campaign order inside the application. Only
// the storage boundary sees the seven-stage projection used by cached tabs.
const to11 = [0,1,3,4,6,8,9,9,9,9,9,9,9,9,14,9];
const to7 = [0,1,1,2,3,3,4,4,5,6,6,6,6,6,14,6];
const flag = v => v === true || v === 1;
const uint = (x, max) => Number.isFinite(x) ? Math.max(0, Math.min(max, Math.trunc(x))) : 0;
function translate(bits, legacy) {
  let out = 0;
  for (let i = 0; i < 7; i++) {
    if (bits & (1 << (legacy ? i : to11[i]))) out |= 1 << (legacy ? to11[i] : i);
  }
  return out;
}

export function saveRecord(save) {
  const stage = uint(save.stage, BONUS_STAGE);
  const unlocked = save.unlocked === BOSS_STAGE ? BOSS_STAGE : uint(save.unlocked, 10);
  const clears = save.clears & 0x7ff;
  return { ...save, clears11: clears, unlocked11: unlocked, stage11: stage,
    finalEndingSeen: !!save.finalEndingSeen, clears: translate(clears, false),
    unlocked: to7[unlocked], stage: to7[stage] };
}

export function loadSave(store) {
  let data;
  try { data = JSON.parse(store?.getItem(SAVE_KEY)); } catch { data = null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  const epilogueSeen = flag(data.epilogueSeen);
  let oldU = uint(data.unlocked, 15);
  const valid = Number.isInteger(data.clears);
  if (!valid && epilogueSeen && (oldU === 3 || oldU === 5)) oldU++;
  const old = valid ? data.clears & 127 : oldU <= 6 ? (1 << oldU) - 1 : 0;
  const oldStage = uint(data.stage, BONUS_STAGE);
  const mappedU = Math.max(to11[oldU], old & 64 ? 10 : 0);
  const modern = [data.clears11, data.unlocked11, data.stage11].every(Number.isInteger);
  let stage, unlocked, clears, stale = false;
  if (modern) {
    clears = data.clears11 & 0x7ff;
    unlocked = data.unlocked11 === BOSS_STAGE ? BOSS_STAGE : uint(data.unlocked11, 10);
    stage = uint(data.stage11, BONUS_STAGE);
    // A cached v3 tab preserves unknown keys. Only merge if it actually
    // changed a projection: U11=9 plus a Base flag needn't imply U11=10.
    stale = valid && translate(clears, false) !== old;
    if (stale) clears |= translate(old, true);
    if (stale || (Number.isInteger(data.unlocked) && oldU !== to7[unlocked])) {
      unlocked = Math.max(unlocked, mappedU);
      stale = true;
    }
    if (Number.isInteger(data.stage) && oldStage !== to7[stage]) {
      stage = Math.min(to11[oldStage], unlocked);
      stale = true;
    }
  } else {
    clears = translate(old, true);
    unlocked = mappedU;
    stage = Math.min(to11[oldStage], unlocked);
  }
  const bonusUnlocked = unlocked === BOSS_STAGE && flag(data.bonusUnlocked);
  const save = {
    ...data, stage, unlocked, bonusUnlocked,
    stage11: stage, unlocked11: unlocked, clears11: clears,
    finalEndingSeen: modern && flag(data.finalEndingSeen),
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
  // Avoid touching storage on a fresh profile. A failed migration write
  // remains dirty and uses the host's ordinary retry path.
  Object.defineProperty(save, 'needsMigration', {
    value: stale || (!modern && Object.keys(data).length > 0), writable: true,
  });
  return save;
}
