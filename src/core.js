// Portable game_tick and raster_render_frame. Win32 presentation, input,
// persistence and audio output stay in the browser host. No renderer readback
// or native process is used by this module, including for headless captures.
import * as engineData from './engine_data.js?v=d1924672';
import { TOTAL_ASSETS } from './hpk.js?v=d1924672';

export const { abi } = engineData;
const { gs, fb, zb, heap, v37 } = engineData.layout;
const slots = [abi.GS_PTR_MESHES, abi.GS_PTR_TEXTURES, abi.GS_PTR_SFX];
const count = abi.FB_WIDTH * abi.FB_HEIGHT;
let modulePromise;

async function loadModule() {
  if (!modulePromise) {
    if (engineData.engine) {
      const bytes = Uint8Array.from(atob(engineData.engine), c => c.charCodeAt(0));
      modulePromise = WebAssembly.compile(bytes);
    } else if (engineData.engineUrl) {
      const url = new URL(engineData.engineUrl, import.meta.url);
      modulePromise = fetch(url).then(async res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        if (WebAssembly.compileStreaming && /wasm/i.test(res.headers.get('content-type') || '')) {
          return WebAssembly.compileStreaming(res);
        }
        return WebAssembly.compile(await res.arrayBuffer());
      });
    } else {
      throw new Error('Missing Wasm engine payload');
    }
    modulePromise.catch(() => { modulePromise = null; });
  }
  return modulePromise;
}

export async function prepareCore() {
  const module = await loadModule();
  return (pack, seed = () => Math.random() * 0x100000000) => {
    if (pack.loaded !== TOTAL_ASSETS || pack.errors.length) throw new Error('Incomplete v21 HPAK');
    const { exports } = new WebAssembly.Instance(module, {
      env: { sin: Math.sin, cos: Math.cos, atan2: Math.atan2, seed },
    });
    return new Core(exports, pack);
  };
}

export async function createCore(pack, seed = () => Math.random() * 0x100000000) {
  if (pack.loaded !== TOTAL_ASSETS || pack.errors.length) throw new Error('Incomplete v21 HPAK');
  const module = await loadModule();
  const { exports } = await WebAssembly.instantiate(module, {
    env: { sin: Math.sin, cos: Math.cos, atan2: Math.atan2, seed },
  });
  return new Core(exports, pack);
}

class Core {
  constructor(api, pack) {
    this.api = api;
    this.records = pack.records;
    const memory = api.memory;
    memory.grow(Math.ceil(pack.bytes.length / 65536));
    new Uint8Array(memory.buffer, heap, pack.bytes.length).set(pack.bytes);
    this.view = new DataView(memory.buffer, gs, abi.GAMESTATE_SIZE);
    this.state = new Uint8Array(memory.buffer, gs, abi.GAMESTATE_SIZE);
    this.v37 = v37 ? new DataView(memory.buffer, v37, abi.V37_STATE_SIZE) : null;
    this.xrgb = new Uint32Array(memory.buffer, fb, count);
    this.xrgbBytes = new Uint8Array(memory.buffer, fb, count * 4);
    this.depth = new Uint16Array(memory.buffer, zb, count);
    this.fb = new Uint32Array(count);
    this.bindPointers();
    api.game_init();
  }

  bindPointers() {
    this.view.setBigUint64(abi.GS_PTR_FB, BigInt(fb), true);
    this.view.setBigUint64(abi.GS_PTR_ZBUF, BigInt(zb), true);
    for (const { kind, slot, off } of this.records) {
      this.view.setBigUint64(slots[kind] + 8 * slot, BigInt(heap + off), true);
    }
  }

  // The DLL fixture writer clears all process-local pointers. Only structured
  // game state is transferred. Both renderers start from their own buffers.
  restore(snapshot) {
    if (snapshot.length !== this.state.length) throw new Error('GameState ABI mismatch');
    this.state.set(snapshot);
    this.bindPointers();
    this.view.setBigUint64(abi.GS_DIALOG_TEXT, 0n, true);
    if ([abi.STATE_SHOP, abi.STATE_ARENA_TALK].includes(this.u32(abi.GS_STATE)) &&
        this.u32(abi.GS_SHOP_MENU) === abi.SHOP_MENU_TALK) {
      this.api.story_bind();
      if (!this.u32(abi.GS_DIALOG_TEXT)) throw new Error('Invalid dialogue snapshot');
    }
  }

  u32(offset) { return this.view.getUint32(offset, true); }
  f32(offset) { return this.view.getFloat32(offset, true); }
  set(offset, x) { this.view.setUint32(offset, x, true); }
  setFloat(offset, x) { this.view.setFloat32(offset, x, true); }
  v37u32(offset) { return this.v37 ? this.v37.getUint32(offset, true) : 0; }
  v37f32(offset) { return this.v37 ? this.v37.getFloat32(offset, true) : 0; }
  setV37(offset, x) { if (this.v37) this.v37.setUint32(offset, x >>> 0, true); }
  setV37i32(offset, x) { if (this.v37) this.v37.setInt32(offset, x | 0, true); }

  step(held = 0, edge, rel) {
    const prev = this.u32(abi.GS_INPUT_FLAGS);
    this.set(abi.GS_INPUT_FLAGS, held);
    this.set(abi.GS_INPUT_EDGE, edge ?? (held & ~prev));
    this.set(abi.GS_INPUT_REL, rel ?? (prev & ~held));
    this.api.game_tick();
    this.set(abi.GS_FX_FLAGS, abi.FX_ALL_DEFAULT);
  }

  renderRaw() {
    this.api.raster_render_frame();
    if (this.xrgbBytes.buffer !== this.api.memory.buffer) {
      this.xrgb = new Uint32Array(this.api.memory.buffer, fb, count);
      this.xrgbBytes = new Uint8Array(this.api.memory.buffer, fb, count * 4);
    }
    return this.xrgbBytes;
  }

  render() {
    this.api.raster_render_frame();
    const src = this.xrgb, dst = this.fb;
    for (let i = 0; i < count; ++i) {
      const c = src[i];
      dst[i] = 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255);
    }
    return dst;
  }
}
