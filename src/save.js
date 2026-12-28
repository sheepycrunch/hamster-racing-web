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

// Cached clients write a 7-, 11- or 12-stage projection. Preserve the
// vault across every projection. Only a 13-stage record can clear the dojo.
const expand12 = c => (c & 0x7ff) | ((c & 0x800) << 1);
const project12 = c => (c & 0x7ff) | ((c & 0x1000) >>> 1);
const from12 = i => i === 11 || i === 12 ? i+1 : i;
const prev12 = i => i === 11 || i === 12 ? i-1 : i;
const to12 = [0,1,3,4,6,9,10,10,10,10,10,10,10,10,14,10];
const to7 = [0,1,1,2,3,3,4,4,4,5,6,6,6,6,14,6];
const fromW4 = [0,1,2,3,4,5,6,7,9,10,11,12,12,13,14,15];
const toW4 = [0,1,2,3,4,5,6,7,7,8,9,10,11,13,14,15];
const expandW4 = c => (c & 255) | ((c & 0x700) << 1);
const projectW4 = c => (c & 255) | ((c & 0xe00) >>> 1);
const flag = v => v === true || v === 1;
const uint = (x, max) => Number.isFinite(x) ? Math.max(0, Math.min(max, Math.trunc(x))) : 0;
function translate(bits, legacy) {
  let out = 0;
  for (let i = 0; i < 7; i++) {
    if (bits & (1 << (legacy ? i : to12[i]))) out |= 1 << (legacy ? to12[i] : i);
  }
  return out;
}

export function saveRecord(save) {
  const stage = uint(save.stage, BONUS_STAGE);
  const unlocked = save.unlocked === BOSS_STAGE ? BOSS_STAGE : uint(save.unlocked, 12);
  const clears = save.clears & 0x1fff;
  const clears12 = project12(clears), unlocked12 = prev12(unlocked), stage12 = prev12(stage);
  return { ...save, clears13: clears, unlocked13: unlocked, stage13: stage,
    clears12, unlocked12, stage12,
    clears11: projectW4(clears12), unlocked11: toW4[unlocked12], stage11: toW4[stage12],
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
  const mappedU = Math.max(to12[oldU], old & 64 ? 11 : 0);
  const w4 = [data.clears11, data.unlocked11, data.stage11].every(Number.isInteger);
  const modern = [data.clears12, data.unlocked12, data.stage12].every(Number.isInteger);
  const w5 = [data.clears13, data.unlocked13, data.stage13].every(Number.isInteger);
  const w4U = data.unlocked11 === BOSS_STAGE ? BOSS_STAGE : uint(data.unlocked11, 10);
  const w4Slot = uint(data.stage11, BONUS_STAGE);
  let stage, unlocked, clears, stale = false;
  if (modern || w4) {
    clears = modern ? data.clears12 & 0xfff : expandW4(data.clears11);
    unlocked = modern ? (data.unlocked12 === BOSS_STAGE ? BOSS_STAGE : uint(data.unlocked12, 11)) : fromW4[w4U];
    stage = modern ? uint(data.stage12, BONUS_STAGE) : fromW4[w4Slot];
    if (modern && w4) {
      if (projectW4(clears) !== data.clears11 || toW4[unlocked] !== w4U) {
        clears |= expandW4(data.clears11);
        unlocked = Math.max(unlocked, fromW4[w4U]);
        stale = true;
      }
      if (toW4[stage] !== w4Slot) {
        stage = fromW4[w4Slot];
        stale = true;
      }
    }
    // Only merge a seven-stage projection if an older tab changed it.
    const oldChanged = valid && translate(clears, false) !== old;
    if (oldChanged) clears |= translate(old, true);
    if (oldChanged || (Number.isInteger(data.unlocked) && oldU !== to7[unlocked])) {
      unlocked = Math.max(unlocked, mappedU);
      stale = true;
    }
    if (Number.isInteger(data.stage) && oldStage !== to7[stage]) {
      stage = Math.min(to12[oldStage], unlocked);
      stale = true;
    }
  } else {
    clears = translate(old, true);
    unlocked = mappedU;
    stage = Math.min(to12[oldStage], unlocked);
  }
  // Compare the merged older slots with the projection of the current
  // selection, so reloading a dojo save never sends the player to Base.
  if (w5) {
    const u = data.unlocked13 === BOSS_STAGE ? BOSS_STAGE : uint(data.unlocked13, 12);
    const slot = uint(data.stage13, BONUS_STAGE);
    const bits = data.clears13 & 0x1fff;
    const older = modern || w4 || valid;
    if (older && (stage !== prev12(slot) || unlocked !== prev12(u) || clears !== project12(bits))) stale = true;
    stage = older && stage !== prev12(slot) ? from12(stage) : slot;
    unlocked = older && unlocked !== prev12(u) ? Math.max(u, from12(unlocked)) : u;
    clears = bits | (older ? expand12(clears) : 0);
  } else {
    stage = from12(stage);
    unlocked = from12(unlocked);
    clears = expand12(clears);
  }
  const bonusUnlocked = unlocked === BOSS_STAGE && flag(data.bonusUnlocked);
  const save = {
    ...data, stage, unlocked, bonusUnlocked,
    stage13: stage, unlocked13: unlocked, clears13: clears,
    stage12: prev12(stage), unlocked12: prev12(unlocked), clears12: project12(clears),
    finalEndingSeen: (w5 || modern || w4) && flag(data.finalEndingSeen),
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
    value: stale || (!w5 && Object.keys(data).length > 0), writable: true,
  });
  return save;
}
