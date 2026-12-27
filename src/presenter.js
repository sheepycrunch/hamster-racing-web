// Low-latency presentation wrapper for the 320x240 CPU software framebuffer.
// Prefers a desynchronized WebGL2 1:1 physical-pixel GL_NEAREST blit so Windows
// DirectComposition overlays never reject `nearest_neighbor` (`kFailNearFilter`)
// or bilinear-blur the 320x240 pixel art. Falls back cleanly to Canvas 2D when
// WebGL2 is unavailable (e.g. headless `--disable-webgl` or legacy browsers).

const FB_WIDTH = 320;
const FB_HEIGHT = 240;

const VERT_SRC = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 c = texture(uTex, vUv);
  oColor = vec4(c.bgr, 1.0);
}`;

function probeDesynchronizedWebGL2() {
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const gl = probe.getContext('webgl2', {
      desynchronized: true,
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return { supported: false, desynchronized: false };
    const desynchronized = Boolean(gl.getContextAttributes?.()?.desynchronized);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { supported: true, desynchronized };
  } catch {
    return { supported: false, desynchronized: false };
  }
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('WebGL2 presenter shader compile failed: ' + log);
  }
  return shader;
}

function createWebGL2Presenter(canvas, wantDesync) {
  const gl = canvas.getContext('webgl2', {
    desynchronized: wantDesync,
    preserveDrawingBuffer: wantDesync,
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  let program = null;
  let texture = null;
  let vao = null;
  let hasFrame = false;
  let lastBytes = null;

  function initResources() {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      program = null;
      throw new Error('WebGL2 presenter link failed: ' + log);
    }

    vao = gl.createVertexArray();
    texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, FB_WIDTH, FB_HEIGHT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  try {
    initResources();
  } catch (err) {
    console.warn(err);
    return null;
  }

  // WebGL2 upscales 320x240 with GL_NEAREST into a 1:1 physical-pixel swapchain,
  // so CSS `image-rendering: auto` avoids Chromium `kFailNearFilter` overlay rejection.
  canvas.style.imageRendering = 'auto';

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    program = texture = vao = null;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      initResources();
      if (lastBytes) presentBytes(lastBytes);
    } catch (err) {
      console.warn(err);
    }
  });

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const cssW = rect.width || parseFloat(canvas.style.width) || FB_WIDTH;
    const cssH = rect.height || parseFloat(canvas.style.height) || FB_HEIGHT;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const pw = Math.max(FB_WIDTH, Math.round(cssW * dpr));
    const ph = Math.max(FB_HEIGHT, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      if (program && !gl.isContextLost()) {
        gl.viewport(0, 0, pw, ph);
        // Immediately redraw last frame after resize so the swapchain never flashes black.
        if (hasFrame) gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
  }

  function presentBytes(rawXrgbBytes) {
    lastBytes = rawXrgbBytes;
    if (!program || gl.isContextLost()) return;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FB_WIDTH, FB_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, rawXrgbBytes);
    // Atomic fullscreen overwrite without clearing the default framebuffer.
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    hasFrame = true;
  }

  const attrs = gl.getContextAttributes?.() || {};
  return {
    kind: 'webgl2',
    desynchronized: Boolean(attrs.desynchronized),
    preserveDrawingBuffer: Boolean(attrs.preserveDrawingBuffer),
    width: FB_WIDTH,
    height: FB_HEIGHT,
    resize,
    present(game) {
      presentBytes(game.renderRaw());
    },
  };
}

function create2DPresenter(canvas) {
  canvas.width = FB_WIDTH;
  canvas.height = FB_HEIGHT;
  const ctx2d = canvas.getContext('2d', { alpha: false, desynchronized: true });
  const image = ctx2d.createImageData(FB_WIDTH, FB_HEIGHT);
  const pixels = new Uint32Array(image.data.buffer);
  const attrs = ctx2d.getContextAttributes?.() || {};
  return {
    kind: '2d',
    desynchronized: Boolean(attrs.desynchronized),
    preserveDrawingBuffer: true,
    width: FB_WIDTH,
    height: FB_HEIGHT,
    resize() {},
    present(game) {
      pixels.set(game.render());
      ctx2d.putImageData(image, 0, 0);
    },
  };
}

export function createPresenter(canvas) {
  const probe = probeDesynchronizedWebGL2();
  if (probe.supported) {
    const glPresenter = createWebGL2Presenter(canvas, probe.desynchronized);
    if (glPresenter) return glPresenter;
  }
  return create2DPresenter(canvas);
}
