// v11 web saves store the common HDSV/HDS2 fields as JSON. Keep the
// legacy score and stage selection. GS_BEST_TIME belongs to this session.
export const SAVE_KEY = 'hamster_dumpster_save_v11';

export function currentStorage() {
  try {
    if (typeof window !== 'undefined') return window.localStorage;
    // Headless tests can supply a value. Avoid invoking Node's experimental
    // localStorage getter and touching the developer's browser save.
    return Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value;
  } catch { return null; }
}

// main.asm:1014-1058. Legacy hats have two mutually exclusive top pieces.
export function loadSave(store) {
  let data;
  try { data = JSON.parse(store?.getItem(SAVE_KEY)) || {}; } catch { data = {}; }
  const uint = (x, max) => Number.isFinite(x) ? Math.max(0, Math.min(max, Math.trunc(x))) : 0;
  const save = {
    ...data, stage: uint(data.stage, 7), unlocked: uint(data.unlocked, 7),
    tutDone: data.tutDone === true || data.tutDone === 1,
    kidnapSeen: data.kidnapSeen === true || data.kidnapSeen === 1,
    lang: data.lang === 1 ? 1 : 0,
    seeds: uint(data.seeds, 0xffffffff), best: uint(data.best, 0xffffffff),
    skills: data.skills & 0xfd, owned: data.owned & 7, equip: data.equip & data.owned & 7,
  };
  if ((save.equip & 3) === 3) save.equip &= ~2;
  for (const [key, max] of [['coat', 16], ['costume', 18]]) {
    const id = save[key];
    const mask = save[key+'s'] = (save[key+'s'] & ((2 << max)-1)) | 1;
    if (!Number.isInteger(id) || id < 0 || id > max || !(mask & (1 << id))) save[key] = 0;
  }
  return save;
}
