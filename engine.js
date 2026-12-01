(async function () {
  function getErrorOverlay() {
    let el = document.getElementById('error-overlay');
    if (!el && document.body) {
      el = document.createElement('div');
      el.id = 'error-overlay';
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        background: 'rgba(17, 17, 27, 0.94)',
        color: '#f38ba8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: '14px',
        lineHeight: '1.5',
        padding: '24px',
        whiteSpace: 'pre-wrap',
        overflowY: 'auto',
        display: 'none',
        zIndex: '9999'
      });
      document.body.appendChild(el);
    }
    return el;
  }

  function showError(err) {
    console.error(err);
    const el = getErrorOverlay();
    if (el) {
      el.style.display = 'block';
      el.textContent = String(err && err.stack ? err.stack : err);
    }
  }

  window.addEventListener('error', (e) => showError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => showError(e.reason));

  // ---------------------------------------------------------------------------
  // 1. Raw WebGL Context & Virtual Resolution Setup
  // ---------------------------------------------------------------------------
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);

  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: true,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false
  });

  if (!gl) {
    throw new Error('WebGL is not supported in this browser.');
  }

  let virtualWidth = null;
  let virtualHeight = null;
  let scaleMode = 'fit'; // 'fit' | 'fill' | 'stretch' | 'original'
  let canvasFilter = 'bilinear'; // 'bilinear' | 'nearest'

  function getVirtualWidth() {
    return virtualWidth !== null ? virtualWidth : window.innerWidth;
  }

  function getVirtualHeight() {
    return virtualHeight !== null ? virtualHeight : window.innerHeight;
  }

  function applyLayout() {
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const vW = getVirtualWidth();
    const vH = getVirtualHeight();
    const dpr = virtualWidth === null ? (window.devicePixelRatio || 1) : 1;

    canvas.width = Math.max(1, Math.floor(vW * dpr));
    canvas.height = Math.max(1, Math.floor(vH * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);

    canvas.style.imageRendering = canvasFilter === 'nearest' ? 'pixelated' : 'auto';

    if (virtualWidth === null || virtualHeight === null) {
      canvas.style.width = `${winW}px`;
      canvas.style.height = `${winH}px`;
      return;
    }

    if (scaleMode === 'stretch') {
      canvas.style.width = `${winW}px`;
      canvas.style.height = `${winH}px`;
    } else if (scaleMode === 'original') {
      canvas.style.width = `${vW}px`;
      canvas.style.height = `${vH}px`;
    } else if (scaleMode === 'fill') {
      const scale = Math.max(winW / vW, winH / vH);
      canvas.style.width = `${Math.floor(vW * scale)}px`;
      canvas.style.height = `${Math.floor(vH * scale)}px`;
    } else {
      const scale = Math.min(winW / vW, winH / vH);
      canvas.style.width = `${Math.floor(vW * scale)}px`;
      canvas.style.height = `${Math.floor(vH * scale)}px`;
    }
  }

  window.addEventListener('resize', applyLayout);
  applyLayout();

  // ---------------------------------------------------------------------------
  // 2. Unified WebGL Shader Program (Sprites, Text, Shapes, AA & Pixel Modes)
  // ---------------------------------------------------------------------------
  const VERT_SRC = `
    precision highp float;

    attribute vec2 a_pos;
    attribute vec2 a_uv;
    attribute vec4 a_uvBounds;
    attribute vec4 a_color;
    attribute vec2 a_local;
    attribute vec2 a_mode;

    uniform vec2 u_resolution;

    varying vec2 v_uv;
    varying vec4 v_uvBounds;
    varying vec4 v_color;
    varying vec2 v_local;
    varying vec2 v_mode;

    void main() {
      vec2 ndc = (a_pos / u_resolution) * 2.0 - 1.0;
      gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
      v_uv = a_uv;
      v_uvBounds = a_uvBounds;
      v_color = a_color;
      v_local = a_local;
      v_mode = a_mode;
    }
  `;

  // Modes (v_mode.x):
  // 0 = Nearest textured / solid quad
  // 1 = Bilinear textured quad (clamped to sub-rect bounds)
  // 2 = Smooth AA filled circle (v_mode.y = radius)
  // 3 = Smooth AA ring (v_mode.y = radius, v_uv.x = halfWidth)
  // 4 = Pixel-crisp filled circle (v_mode.y = radius)
  // 5 = Pixel-crisp ring (v_mode.y = radius, v_uv.x = halfWidth)
  // 6 = Smooth AA line segment (v_uv.x = halfLen, v_uv.y = halfWidth)
  const FRAG_SRC = `
    precision highp float;

    uniform sampler2D u_atlas;
    uniform float u_atlasSize;

    varying vec2 v_uv;
    varying vec4 v_uvBounds;
    varying vec4 v_color;
    varying vec2 v_local;
    varying vec2 v_mode;

    void main() {
      int mode = int(v_mode.x + 0.5);

      if (mode == 0) {
        vec2 uv = clamp(v_uv, v_uvBounds.xy, v_uvBounds.zw);
        vec2 texelUV = (floor(uv * u_atlasSize) + 0.5) / u_atlasSize;
        vec4 tex = texture2D(u_atlas, texelUV);
        vec4 outCol = tex * v_color;
        if (outCol.a <= 0.001) discard;
        gl_FragColor = outCol;
        return;
      }

      if (mode == 1) {
        vec2 uv = clamp(v_uv, v_uvBounds.xy, v_uvBounds.zw);
        vec4 tex = texture2D(u_atlas, uv);
        vec4 outCol = tex * v_color;
        if (outCol.a <= 0.001) discard;
        gl_FragColor = outCol;
        return;
      }

      if (mode == 2) {
        float dist = length(v_local);
        float alpha = 1.0 - smoothstep(v_mode.y - 0.5, v_mode.y + 0.5, dist);
        if (alpha <= 0.001) discard;
        gl_FragColor = vec4(v_color.rgb, v_color.a * alpha);
        return;
      }

      if (mode == 3) {
        float ringDist = abs(length(v_local) - v_mode.y);
        float alpha = 1.0 - smoothstep(v_uv.x - 0.5, v_uv.x + 0.5, ringDist);
        if (alpha <= 0.001) discard;
        gl_FragColor = vec4(v_color.rgb, v_color.a * alpha);
        return;
      }

      if (mode == 4) {
        vec2 p = floor(v_local + 0.5);
        if (length(p) > v_mode.y + 0.25) discard;
        gl_FragColor = v_color;
        return;
      }

      if (mode == 5) {
        vec2 p = floor(v_local + 0.5);
        float ringDist = abs(length(p) - v_mode.y);
        if (ringDist > v_uv.x + 0.25) discard;
        gl_FragColor = v_color;
        return;
      }

      // mode == 6: Smooth AA line segment
      float dx = abs(v_local.x) - v_uv.x;
      float dy = abs(v_local.y) - v_uv.y;
      float edgeDist = max(dx, dy);
      float alpha = 1.0 - smoothstep(-0.5, 0.5, edgeDist);
      if (alpha <= 0.001) discard;
      gl_FragColor = vec4(v_color.rgb, v_color.a * alpha);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`WebGL Shader Compile Error: ${info}`);
    }
    return shader;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, VERT_SRC));
  gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, FRAG_SRC));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL Program Link Error: ${gl.getProgramInfoLog(program)}`);
  }
  gl.useProgram(program);

  const uResolutionLoc = gl.getUniformLocation(program, 'u_resolution');
  const uAtlasLoc = gl.getUniformLocation(program, 'u_atlas');
  const uAtlasSizeLoc = gl.getUniformLocation(program, 'u_atlasSize');

  const aPosLoc = gl.getAttribLocation(program, 'a_pos');
  const aUvLoc = gl.getAttribLocation(program, 'a_uv');
  const aUvBoundsLoc = gl.getAttribLocation(program, 'a_uvBounds');
  const aColorLoc = gl.getAttribLocation(program, 'a_color');
  const aLocalLoc = gl.getAttribLocation(program, 'a_local');
  const aModeLoc = gl.getAttribLocation(program, 'a_mode');

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  // ---------------------------------------------------------------------------
  // 3. Dynamic Shelf-Packed WebGL Texture Atlas (Sprites + Text + Solid Pixel)
  // ---------------------------------------------------------------------------
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
  const ATLAS_SIZE = Math.min(2048, maxTexSize);

  const atlasTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    ATLAS_SIZE,
    ATLAS_SIZE,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4)
  );

  gl.uniform1i(uAtlasLoc, 0);
  gl.uniform1f(uAtlasSizeLoc, ATLAS_SIZE);

  let atlasCursorX = 0;
  let atlasCursorY = 0;
  let atlasShelfHeight = 0;
  let whiteUV = null;

  const spriteCache = new Map();    // id -> { img, filter, region }
  const fontCache = new Map();      // id -> { family, aa }
  const textAtlasCache = new Map(); // cacheKey -> { region, pad, w, h }

  function packSourceIntoAtlas(source, w, h) {
    const padW = w + 2;
    const padH = h + 2;
    if (padW > ATLAS_SIZE || padH > ATLAS_SIZE) {
      throw new Error(`Asset (${w}x${h}) exceeds WebGL atlas size (${ATLAS_SIZE}x${ATLAS_SIZE}).`);
    }

    if (atlasCursorX + padW > ATLAS_SIZE) {
      atlasCursorX = 0;
      atlasCursorY += atlasShelfHeight;
      atlasShelfHeight = 0;
    }

    if (atlasCursorY + padH > ATLAS_SIZE) {
      return null; // Atlas is full
    }

    const px = atlasCursorX;
    const py = atlasCursorY;
    atlasCursorX += padW;
    if (padH > atlasShelfHeight) atlasShelfHeight = padH;

    // Draw into a tiny 1px-extruded staging canvas so bilinear scaling never bleeds
    const stage = document.createElement('canvas');
    stage.width = padW;
    stage.height = padH;
    const sctx = stage.getContext('2d');
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(source, 1, 1, w, h);
    // Extrude 1px borders
    sctx.drawImage(stage, 1, 1, w, 1, 1, 0, w, 1);           // top
    sctx.drawImage(stage, 1, h, w, 1, 1, h + 1, w, 1);       // bottom
    sctx.drawImage(stage, 1, 0, 1, padH, 0, 0, 1, padH);     // left
    sctx.drawImage(stage, w, 0, 1, padH, w + 1, 0, 1, padH); // right

    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, px, py, gl.RGBA, gl.UNSIGNED_BYTE, stage);

    const inv = 1.0 / ATLAS_SIZE;
    return {
      u0: (px + 1) * inv,
      v0: (py + 1) * inv,
      u1: (px + 1 + w) * inv,
      v1: (py + 1 + h) * inv,
      minU: (px + 1.5) * inv,
      minV: (py + 1.5) * inv,
      maxU: (px + w + 0.5) * inv,
      maxV: (py + h + 0.5) * inv,
      w,
      h
    };
  }

  function resetAndRepackAtlas() {
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      ATLAS_SIZE,
      ATLAS_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4)
    );
    atlasCursorX = 0;
    atlasCursorY = 0;
    atlasShelfHeight = 0;
    textAtlasCache.clear();

    // Repack 2x2 solid white pixel block at (0, 0)
    const whiteCanvas = document.createElement('canvas');
    whiteCanvas.width = 2;
    whiteCanvas.height = 2;
    const wctx = whiteCanvas.getContext('2d');
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(0, 0, 2, 2);
    whiteUV = packSourceIntoAtlas(whiteCanvas, 2, 2);

    // Repack all persistent sprites in-place
    for (const entry of spriteCache.values()) {
      entry.region = packSourceIntoAtlas(entry.img, entry.img.width, entry.img.height);
    }
  }

  resetAndRepackAtlas();

  // ---------------------------------------------------------------------------
  // 4. Delta-Diffed GPU Vertex Streamer
  //    - Groups all draw calls into one flat typed buffer per frame
  //    - Uploads full buffer on frame 1, then ONLY sends changed word spans!
  // ---------------------------------------------------------------------------
  // Vertex layout (48 bytes = 12 32-bit words per vertex):
  //   0: pos.x (f32)
  //   1: pos.y (f32)
  //   2: uv.x  (f32)
  //   3: uv.y  (f32)
  //   4: uvBounds.x (f32)
  //   5: uvBounds.y (f32)
  //   6: uvBounds.z (f32)
  //   7: uvBounds.w (f32)
  //   8: color RGBA (4x u8 normalized)
  //   9: local.x (f32)
  //  10: local.y (f32)
  //  11: mode.x (f32)
  //  12: mode.y (f32) -> 13 words = 52 bytes per vertex
  const WORDS_PER_VERTEX = 13;
  const BYTES_PER_VERTEX = WORDS_PER_VERTEX * 4;
  const VERTS_PER_QUAD = 6;
  const WORDS_PER_QUAD = WORDS_PER_VERTEX * VERTS_PER_QUAD;

  let capacityQuads = 2048;
  let currArrayBuf = new ArrayBuffer(capacityQuads * WORDS_PER_QUAD * 4);
  let currF32 = new Float32Array(currArrayBuf);
  let currU32 = new Uint32Array(currArrayBuf);
  let currU8 = new Uint8Array(currArrayBuf);

  let prevArrayBuf = new ArrayBuffer(capacityQuads * WORDS_PER_QUAD * 4);
  let prevU32 = new Uint32Array(prevArrayBuf);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, currArrayBuf.byteLength, gl.DYNAMIC_DRAW);

  function bindVertexAttributes() {
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, 0);

    gl.enableVertexAttribArray(aUvLoc);
    gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, 8);

    gl.enableVertexAttribArray(aUvBoundsLoc);
    gl.vertexAttribPointer(aUvBoundsLoc, 4, gl.FLOAT, false, BYTES_PER_VERTEX, 16);

    gl.enableVertexAttribArray(aColorLoc);
    gl.vertexAttribPointer(aColorLoc, 4, gl.UNSIGNED_BYTE, true, BYTES_PER_VERTEX, 32);

    gl.enableVertexAttribArray(aLocalLoc);
    gl.vertexAttribPointer(aLocalLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, 36);

    gl.enableVertexAttribArray(aModeLoc);
    gl.vertexAttribPointer(aModeLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, 44);
  }
  bindVertexAttributes();

  let currentQuads = 0;
  let prevWords = 0;
  let clearR = 0x1a / 255;
  let clearG = 0x1b / 255;
  let clearB = 0x26 / 255;

  // Frame telemetry for gpu_stats()
  let statDrawCalls = 0;
  let statTotalBytes = 0;
  let statUploadedBytes = 0;
  let statQuadCount = 0;

  function ensureQuadCapacity(neededQuads) {
    if (neededQuads <= capacityQuads) return;
    while (capacityQuads < neededQuads) {
      capacityQuads *= 2;
    }
    const newByteLen = capacityQuads * WORDS_PER_QUAD * 4;

    const nextCurrBuf = new ArrayBuffer(newByteLen);
    new Uint32Array(nextCurrBuf).set(currU32.subarray(0, currentQuads * WORDS_PER_QUAD));
    currArrayBuf = nextCurrBuf;
    currF32 = new Float32Array(currArrayBuf);
    currU32 = new Uint32Array(currArrayBuf);
    currU8 = new Uint8Array(currArrayBuf);

    const nextPrevBuf = new ArrayBuffer(newByteLen);
    new Uint32Array(nextPrevBuf).set(prevU32.subarray(0, prevWords));
    prevArrayBuf = nextPrevBuf;
    prevU32 = new Uint32Array(prevArrayBuf);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, newByteLen, gl.DYNAMIC_DRAW);
    // Force full re-upload of the active frame after VBO reallocation
    prevWords = 0;
  }

  function pushQuad(
    x0, y0, x1, y1, x2, y2, x3, y3,
    u0, v0, u1, v1,
    minU, minV, maxU, maxV,
    r, g, b, a,
    lx0, ly0, lx1, ly1,
    modeX, modeY
  ) {
    ensureQuadCapacity(currentQuads + 1);
    const base = currentQuads * WORDS_PER_QUAD;
    currentQuads++;

    // Triangle 1: (0: TL, 1: TR, 2: BR)
    // Triangle 2: (3: TL, 4: BR, 5: BL)
    const xs = [x0, x1, x2, x0, x2, x3];
    const ys = [y0, y1, y2, y0, y2, y3];
    const us = [u0, u1, u1, u0, u1, u0];
    const vs = [v0, v0, v1, v0, v1, v1];
    const lxs = [lx0, lx1, lx1, lx0, lx1, lx0];
    const lys = [ly0, ly0, ly1, ly0, ly1, ly1];

    for (let v = 0; v < 6; v++) {
      const w = base + v * WORDS_PER_VERTEX;
      currF32[w] = xs[v];
      currF32[w + 1] = ys[v];
      currF32[w + 2] = us[v];
      currF32[w + 3] = vs[v];
      currF32[w + 4] = minU;
      currF32[w + 5] = minV;
      currF32[w + 6] = maxU;
      currF32[w + 7] = maxV;

      const byteIdx = (w + 8) * 4;
      currU8[byteIdx] = r;
      currU8[byteIdx + 1] = g;
      currU8[byteIdx + 2] = b;
      currU8[byteIdx + 3] = a;

      currF32[w + 9] = lxs[v];
      currF32[w + 10] = lys[v];
      currF32[w + 11] = modeX;
      currF32[w + 12] = modeY;
    }
  }

  function flushFrame() {
    const currentVerts = currentQuads * VERTS_PER_QUAD;
    const currentWords = currentQuads * WORDS_PER_QUAD;
    let uploadedBytes = 0;

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);

    if (currentWords > 0) {
      // Merge dirty ranges separated by <= 64 words (256 bytes) to minimize subData calls
      const MERGE_GAP_WORDS = 64;
      let i = 0;
      while (i < currentWords) {
        if (i < prevWords && currU32[i] === prevU32[i]) {
          i++;
          continue;
        }

        const runStart = i;
        i++;
        let cleanRun = 0;
        while (i < currentWords) {
          if (i >= prevWords || currU32[i] !== prevU32[i]) {
            cleanRun = 0;
          } else {
            cleanRun++;
            if (cleanRun > MERGE_GAP_WORDS) {
              i -= cleanRun;
              break;
            }
          }
          i++;
        }

        const runEnd = i;
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          runStart * 4,
          currU32.subarray(runStart, runEnd)
        );
        prevU32.set(currU32.subarray(runStart, runEnd), runStart);
        uploadedBytes += (runEnd - runStart) * 4;
      }
    }

    prevWords = currentWords;

    gl.useProgram(program);
    gl.uniform2f(uResolutionLoc, getVirtualWidth(), getVirtualHeight());

    gl.clearColor(clearR, clearG, clearB, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (currentVerts > 0) {
      gl.drawArrays(gl.TRIANGLES, 0, currentVerts);
      statDrawCalls = 1;
    } else {
      statDrawCalls = 0;
    }

    statTotalBytes = currentWords * 4;
    statUploadedBytes = uploadedBytes;
    statQuadCount = currentQuads;
  }

  // ---------------------------------------------------------------------------
  // 5. Input State (Keyboard & Mouse mapped to Virtual Coordinates)
  // ---------------------------------------------------------------------------
  const keysDown = new Set();
  const keyAliases = {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    up: 'ArrowUp',
    down: 'ArrowDown',
    space: 'Space',
    enter: 'Enter',
    esc: 'Escape',
    shift: 'ShiftLeft',
    ctrl: 'ControlLeft',
    z: 'KeyZ',
    x: 'KeyX',
    c: 'KeyC'
  };

  window.addEventListener('keydown', (e) => {
    keysDown.add(e.code);
    keysDown.add(e.key.toLowerCase());
  });

  window.addEventListener('keyup', (e) => {
    keysDown.delete(e.code);
    keysDown.delete(e.key.toLowerCase());
  });

  let rawMouseX = 0;
  let rawMouseY = 0;

  window.addEventListener('mousemove', (e) => {
    rawMouseX = e.clientX;
    rawMouseY = e.clientY;
  });

  window.addEventListener('mousedown', (e) => {
    if (e.button === 0) { keysDown.add('mouse1'); keysDown.add('lmb'); }
    if (e.button === 1) { keysDown.add('mouse3'); keysDown.add('mmb'); }
    if (e.button === 2) { keysDown.add('mouse2'); keysDown.add('rmb'); }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) { keysDown.delete('mouse1'); keysDown.delete('lmb'); }
    if (e.button === 1) { keysDown.delete('mouse3'); keysDown.delete('mmb'); }
    if (e.button === 2) { keysDown.delete('mouse2'); keysDown.delete('rmb'); }
  });

  function getMouseX() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return 0;
    return ((rawMouseX - rect.left) / rect.width) * getVirtualWidth();
  }

  function getMouseY() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.height) return 0;
    return ((rawMouseY - rect.top) / rect.height) * getVirtualHeight();
  }

  // ---------------------------------------------------------------------------
  // 6. Web Audio API Setup & Text/Color Helpers
  // ---------------------------------------------------------------------------
  const pendingLoads = [];
  const soundCache = new Map(); // id -> AudioBuffer

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();

  function unlockAudio() {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  function parseColorRGBA(LState, idx, defaultHex = 0xffffff) {
    if (lua.lua_gettop(LState) < idx || lua.lua_isnil(LState, idx)) {
      return [
        (defaultHex >> 16) & 0xff,
        (defaultHex >> 8) & 0xff,
        defaultHex & 0xff,
        255
      ];
    }
    if (lua.lua_isnumber(LState, idx)) {
      const val = lua.lua_tointeger(LState, idx) >>> 0;
      const hasAlpha = val > 0xffffff;
      return [
        (val >> 16) & 0xff,
        (val >> 8) & 0xff,
        val & 0xff,
        hasAlpha ? ((val >>> 24) & 0xff) : 255
      ];
    }
    const str = to_jsstring(lua.lua_tostring(LState, idx)).trim();
    const clean = str.startsWith('#')
      ? str.slice(1)
      : (str.startsWith('0x') || str.startsWith('0X') ? str.slice(2) : str);
    const num = parseInt(clean, 16) || defaultHex;
    return [
      (num >> 16) & 0xff,
      (num >> 8) & 0xff,
      num & 0xff,
      255
    ];
  }

  function emitSolidRect(x, y, w, h, r, g, b, a, aa) {
    const rx = aa ? x : Math.round(x);
    const ry = aa ? y : Math.round(y);
    const rw = aa ? w : Math.round(w);
    const rh = aa ? h : Math.round(h);
    pushQuad(
      rx, ry,
      rx + rw, ry,
      rx + rw, ry + rh,
      rx, ry + rh,
      whiteUV.minU, whiteUV.minV, whiteUV.maxU, whiteUV.maxV,
      whiteUV.minU, whiteUV.minV, whiteUV.maxU, whiteUV.maxV,
      r, g, b, a,
      0, 0, 1, 1,
      0, 0
    );
  }

  function emitPixelBresenhamLine(x0, y0, x1, y1, r, g, b, a, lw = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    const half = Math.floor(lw / 2);

    while (true) {
      emitSolidRect(x0 - half, y0 - half, lw, lw, r, g, b, a, false);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  function getTextAtlasEntry(text, fontFamily, fontSize, cssColor, useAA) {
    const cacheKey = `${fontFamily}|${fontSize}|${cssColor}|${useAA ? 1 : 0}|${text}`;
    const existing = textAtlasCache.get(cacheKey);
    if (existing) return existing;

    const fontSpec = `${fontSize}px ${fontFamily}`;
    measureCtx.font = fontSpec;
    const metrics = measureCtx.measureText(text);

    const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontSize * 0.8);
    const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontSize * 0.25);
    const pad = Math.ceil(fontSize * 0.25) + 2;
    const logicalW = Math.max(1, Math.ceil(metrics.width) + pad * 2);
    const logicalH = Math.max(1, ascent + descent + pad * 2);

    const canvas2d = document.createElement('canvas');
    canvas2d.width = logicalW;
    canvas2d.height = logicalH;

    const ctx = canvas2d.getContext('2d');
    ctx.imageSmoothingEnabled = useAA;
    ctx.font = fontSpec;
    ctx.fillStyle = cssColor;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(text, pad, pad + ascent);

    let region = packSourceIntoAtlas(canvas2d, logicalW, logicalH);
    if (!region) {
      resetAndRepackAtlas();
      region = packSourceIntoAtlas(canvas2d, logicalW, logicalH);
    }

    const entry = { region, pad, w: logicalW, h: logicalH };
    textAtlasCache.set(cacheKey, entry);
    return entry;
  }

  // ---------------------------------------------------------------------------
  // 7. Fetch Lua Files & Preload into Fengari Virtual Filesystem
  // ---------------------------------------------------------------------------
  async function readTextFile(url) {
    const res = await fetch(`${url}?t=${Date.now()}`);
    if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
    return await res.text();
  }

  const fetchedModules = new Set();
  const luaSources = new Map();

  async function collectLuaFiles(entryPath) {
    if (fetchedModules.has(entryPath)) return;
    fetchedModules.add(entryPath);

    const code = await readTextFile(entryPath);
    luaSources.set(entryPath, code);

    const reqRegex = /require\s*\(?\s*["']([^"']+)["']\s*\)?/g;
    let match;
    while ((match = reqRegex.exec(code)) !== null) {
      const modName = match[1].replace(/\./g, '/');
      const modPath = modName.endsWith('.lua') ? `./${modName}` : `./${modName}.lua`;
      await collectLuaFiles(modPath);
    }
  }

  await collectLuaFiles('./main.lua');

  // ---------------------------------------------------------------------------
  // 8. Initialize Fengari Lua VM & Register MEOW Engine API
  // ---------------------------------------------------------------------------
  const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);

  function registerLuaFn(name, fn) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setglobal(L, to_luastring(name));
  }

  function luaL_tolstring_safe(LState, idx) {
    lauxlib.luaL_tolstring(LState, idx, null);
    const str = lua.lua_tostring(LState, -1);
    lua.lua_pop(LState, 1);
    return str;
  }

  lua.lua_getglobal(L, to_luastring('package'));
  lua.lua_getfield(L, -1, to_luastring('preload'));
  for (const [path, src] of luaSources.entries()) {
    if (path === './main.lua') continue;
    const modKey = path.replace(/^\.\//, '').replace(/\.lua$/, '').replace(/\//g, '.');
    lua.lua_pushjsfunction(L, (LState) => {
      const status = lauxlib.luaL_loadbuffer(
        LState,
        to_luastring(src),
        src.length,
        to_luastring(`@${path}`)
      );
      if (status !== lua.LUA_OK) {
        return lua.lua_error(LState);
      }
      lua.lua_call(LState, 0, 1);
      return 1;
    });
    lua.lua_setfield(L, -2, to_luastring(modKey));
  }
  lua.lua_pop(L, 2);

  // --- Screen & Resolution ---
  registerLuaFn('set_resolution', (LState) => {
    if (lua.lua_isnil(LState, 1) || lua.lua_isnil(LState, 2)) {
      virtualWidth = null;
      virtualHeight = null;
    } else {
      virtualWidth = lua.lua_tonumber(LState, 1);
      virtualHeight = lua.lua_tonumber(LState, 2);
    }
    applyLayout();
    return 0;
  });

  registerLuaFn('set_scale_mode', (LState) => {
    scaleMode = to_jsstring(lua.lua_tostring(LState, 1)) || 'fit';
    applyLayout();
    return 0;
  });

  registerLuaFn('set_canvas_filter', (LState) => {
    canvasFilter = to_jsstring(lua.lua_tostring(LState, 1)) || 'bilinear';
    applyLayout();
    return 0;
  });

  registerLuaFn('width', (LState) => {
    lua.lua_pushnumber(LState, getVirtualWidth());
    return 1;
  });

  registerLuaFn('height', (LState) => {
    lua.lua_pushnumber(LState, getVirtualHeight());
    return 1;
  });

  registerLuaFn('cls', (LState) => {
    const [r, g, b] = parseColorRGBA(LState, 1, 0x1a1b26);
    clearR = r / 255;
    clearG = g / 255;
    clearB = b / 255;
    currentQuads = 0;
    return 0;
  });

  // --- Vector & Pixel Shapes ---
  registerLuaFn('circ', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const radius = lua.lua_tonumber(LState, 3);
    const [r, g, b, a] = parseColorRGBA(LState, 4, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_toboolean(LState, 5) : true;
    const lw = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_tonumber(LState, 6) : 1;

    const halfW = lw * 0.5;
    const pad = aa ? 1.5 : 0.5;
    const extent = radius + halfW + pad;
    const cx = aa ? x : Math.round(x);
    const cy = aa ? y : Math.round(y);

    pushQuad(
      cx - extent, cy - extent,
      cx + extent, cy - extent,
      cx + extent, cy + extent,
      cx - extent, cy + extent,
      halfW, 0, halfW, 0,
      0, 0, 1, 1,
      r, g, b, a,
      -extent, -extent, extent, extent,
      aa ? 3 : 5, radius
    );
    return 0;
  });

  registerLuaFn('circfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const radius = lua.lua_tonumber(LState, 3);
    const [r, g, b, a] = parseColorRGBA(LState, 4, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_toboolean(LState, 5) : true;

    const pad = aa ? 1.5 : 0.5;
    const extent = radius + pad;
    const cx = aa ? x : Math.round(x);
    const cy = aa ? y : Math.round(y);

    pushQuad(
      cx - extent, cy - extent,
      cx + extent, cy - extent,
      cx + extent, cy + extent,
      cx - extent, cy + extent,
      0, 0, 0, 0,
      0, 0, 1, 1,
      r, g, b, a,
      -extent, -extent, extent, extent,
      aa ? 2 : 4, radius
    );
    return 0;
  });

  registerLuaFn('rect', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const w = lua.lua_tonumber(LState, 3);
    const h = lua.lua_tonumber(LState, 4);
    const [r, g, b, a] = parseColorRGBA(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    emitSolidRect(x, y, w, lw, r, g, b, a, aa);
    emitSolidRect(x, y + h - lw, w, lw, r, g, b, a, aa);
    emitSolidRect(x, y + lw, lw, Math.max(0, h - lw * 2), r, g, b, a, aa);
    emitSolidRect(x + w - lw, y + lw, lw, Math.max(0, h - lw * 2), r, g, b, a, aa);
    return 0;
  });

  registerLuaFn('rectfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const w = lua.lua_tonumber(LState, 3);
    const h = lua.lua_tonumber(LState, 4);
    const [r, g, b, a] = parseColorRGBA(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;

    emitSolidRect(x, y, w, h, r, g, b, a, aa);
    return 0;
  });

  registerLuaFn('line', (LState) => {
    const x1 = lua.lua_tonumber(LState, 1);
    const y1 = lua.lua_tonumber(LState, 2);
    const x2 = lua.lua_tonumber(LState, 3);
    const y2 = lua.lua_tonumber(LState, 4);
    const [r, g, b, a] = parseColorRGBA(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    if (!aa) {
      emitPixelBresenhamLine(x1, y1, x2, y2, r, g, b, a, lw);
      return 0;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.0001) return 0;

    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const halfLen = len * 0.5;
    const halfW = lw * 0.5;
    const extL = halfLen + 0.75;
    const extW = halfW + 0.75;
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;

    pushQuad(
      mx - tx * extL - nx * extW, my - ty * extL - ny * extW,
      mx + tx * extL - nx * extW, my + ty * extL - ny * extW,
      mx + tx * extL + nx * extW, my + ty * extL + ny * extW,
      mx - tx * extL + nx * extW, my - ty * extL + ny * extW,
      halfLen, halfW, halfLen, halfW,
      0, 0, 1, 1,
      r, g, b, a,
      -extL, -extW, extL, extW,
      6, 0
    );
    return 0;
  });

  // --- Sprites ---
  registerLuaFn('load_spr', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const url = to_jsstring(lua.lua_tostring(LState, 2));
    const filter = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3)
      ? to_jsstring(lua.lua_tostring(LState, 3))
      : 'bilinear';

    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        let region = packSourceIntoAtlas(img, img.width, img.height);
        if (!region) {
          resetAndRepackAtlas();
          region = packSourceIntoAtlas(img, img.width, img.height);
        }
        spriteCache.set(id, { img, filter, region });
        resolve();
      };
      img.onerror = () => reject(new Error(`Failed to load sprite: ${url}`));
      img.src = `${url}?t=${Date.now()}`;
    });

    pendingLoads.push(p);
    return 0;
  });

  registerLuaFn('spr', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const x = lua.lua_tonumber(LState, 2);
    const y = lua.lua_tonumber(LState, 3);
    const sx = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tonumber(LState, 4) : 1;
    const sy = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_tonumber(LState, 5) : 1;
    const rot = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_tonumber(LState, 6) : 0;
    const filterOverride = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7)
      ? to_jsstring(lua.lua_tostring(LState, 7))
      : null;

    const entry = spriteCache.get(id);
    if (!entry || !entry.region) return 0;

    const reg = entry.region;
    const useLinear = (filterOverride || entry.filter) !== 'nearest';
    const hw = reg.w * sx * 0.5;
    const hh = reg.h * sy * 0.5;

    if (rot === 0) {
      pushQuad(
        x - hw, y - hh,
        x + hw, y - hh,
        x + hw, y + hh,
        x - hw, y + hh,
        reg.u0, reg.v0, reg.u1, reg.v1,
        reg.minU, reg.minV, reg.maxU, reg.maxV,
        255, 255, 255, 255,
        0, 0, 1, 1,
        useLinear ? 1 : 0, 0
      );
    } else {
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const x0 = x + (-hw * cos - -hh * sin);
      const y0 = y + (-hw * sin + -hh * cos);
      const x1 = x + (hw * cos - -hh * sin);
      const y1 = y + (hw * sin + -hh * cos);
      const x2 = x + (hw * cos - hh * sin);
      const y2 = y + (hw * sin + hh * cos);
      const x3 = x + (-hw * cos - hh * sin);
      const y3 = y + (-hw * sin + hh * cos);

      pushQuad(
        x0, y0, x1, y1, x2, y2, x3, y3,
        reg.u0, reg.v0, reg.u1, reg.v1,
        reg.minU, reg.minV, reg.maxU, reg.maxV,
        255, 255, 255, 255,
        0, 0, 1, 1,
        useLinear ? 1 : 0, 0
      );
    }
    return 0;
  });

  // --- Custom Fonts & Text Drawing ---
  registerLuaFn('load_font', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const url = to_jsstring(lua.lua_tostring(LState, 2));
    const aa = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3)
      ? lua.lua_toboolean(LState, 3)
      : true;

    const familyName = `MeowFont_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const fontFace = new FontFace(familyName, `url("${url}?t=${Date.now()}")`);

    const p = fontFace.load().then(async (loadedFace) => {
      document.fonts.add(loadedFace);
      await document.fonts.ready;
      fontCache.set(id, { family: `"${familyName}"`, aa });
    });
    pendingLoads.push(p);
    return 0;
  });

  registerLuaFn('scrprint', (LState) => {
    const text = lua.lua_isnil(LState, 1) ? '' : to_jsstring(luaL_tolstring_safe(LState, 1));
    if (!text) return 0;

    const x = lua.lua_gettop(LState) >= 2 && !lua.lua_isnil(LState, 2) ? lua.lua_tonumber(LState, 2) : 0;
    const y = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3) ? lua.lua_tonumber(LState, 3) : 0;
    const rawSize = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tonumber(LState, 4) : 16;
    const size = Math.max(1, Number(rawSize) || 16);

    const [r, g, b, a] = parseColorRGBA(LState, 5, 0xffffff);
    const cssColor = `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;

    const fontArg = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6)
      ? to_jsstring(lua.lua_tostring(LState, 6))
      : null;
    const aaHasArg = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7);
    const aaArg = aaHasArg ? lua.lua_toboolean(LState, 7) : null;

    let fontFamily = 'monospace';
    let useAA = true;

    if (fontArg) {
      const cached = fontCache.get(fontArg);
      if (cached) {
        fontFamily = cached.family;
        useAA = cached.aa;
      } else {
        fontFamily = fontArg;
      }
    }

    if (aaHasArg) {
      useAA = aaArg;
    }

    const entry = getTextAtlasEntry(text, fontFamily, size, cssColor, useAA);
    const reg = entry.region;
    const drawX = (useAA ? x : Math.round(x)) - entry.pad;
    const drawY = (useAA ? y : Math.round(y)) - entry.pad;

    pushQuad(
      drawX, drawY,
      drawX + entry.w, drawY,
      drawX + entry.w, drawY + entry.h,
      drawX, drawY + entry.h,
      reg.u0, reg.v0, reg.u1, reg.v1,
      reg.minU, reg.minV, reg.maxU, reg.maxV,
      255, 255, 255, 255,
      0, 0, 1, 1,
      useAA ? 1 : 0, 0
    );

    return 0;
  });

  // --- Audio Loading & Playback ---
  registerLuaFn('load_snd', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const url = to_jsstring(lua.lua_tostring(LState, 2));

    const p = fetch(`${url}?t=${Date.now()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch sound ${url} (${res.status})`);
        return res.arrayBuffer();
      })
      .then((arrayBuf) => audioCtx.decodeAudioData(arrayBuf))
      .then((audioBuf) => {
        soundCache.set(id, audioBuf);
      });

    pendingLoads.push(p);
    return 0;
  });

  registerLuaFn('snd', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const vol = lua.lua_gettop(LState) >= 2 && !lua.lua_isnil(LState, 2)
      ? Math.max(0, lua.lua_tonumber(LState, 2))
      : 1.0;
    const panning = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3)
      ? Math.max(-1, Math.min(1, lua.lua_tonumber(LState, 3)))
      : 0.0;

    const buffer = soundCache.get(id);
    if (!buffer) return 0;

    unlockAudio();

    const source = audioCtx.createBufferSource();
    source.buffer = buffer;

    const gainNode = audioCtx.createGain();
    gainNode.gain.value = vol;

    if (typeof audioCtx.createStereoPanner === 'function') {
      const pannerNode = audioCtx.createStereoPanner();
      pannerNode.pan.value = panning;
      source.connect(gainNode);
      gainNode.connect(pannerNode);
      pannerNode.connect(audioCtx.destination);
    } else {
      source.connect(gainNode);
      gainNode.connect(audioCtx.destination);
    }

    source.start(0);
    return 0;
  });

  // --- Input & GPU Telemetry ---
  registerLuaFn('btn', (LState) => {
    const rawKey = to_jsstring(lua.lua_tostring(LState, 1));
    const mapped = keyAliases[rawKey.toLowerCase()] || rawKey;
    const isPressed = keysDown.has(mapped) || keysDown.has(rawKey.toLowerCase());
    lua.lua_pushboolean(LState, isPressed);
    return 1;
  });

  registerLuaFn('mouse_x', (LState) => {
    lua.lua_pushnumber(LState, getMouseX());
    return 1;
  });

  registerLuaFn('mouse_y', (LState) => {
    lua.lua_pushnumber(LState, getMouseY());
    return 1;
  });

  // Optional diagnostic: returns drawCalls, totalFrameBytes, diffUploadedBytes, quadCount
  registerLuaFn('gpu_stats', (LState) => {
    lua.lua_pushinteger(LState, statDrawCalls);
    lua.lua_pushinteger(LState, statTotalBytes);
    lua.lua_pushinteger(LState, statUploadedBytes);
    lua.lua_pushinteger(LState, statQuadCount);
    return 4;
  });

  // ---------------------------------------------------------------------------
  // 9. Execute main.lua & Start 60fps-Normalized Game Loop
  // ---------------------------------------------------------------------------
  function callLuaHook(hookName, argNum = null) {
    lua.lua_getglobal(L, to_luastring(hookName));
    if (lua.lua_isfunction(L, -1)) {
      let argCount = 0;
      if (argNum !== null) {
        lua.lua_pushnumber(L, argNum);
        argCount = 1;
      }
      if (lua.lua_pcall(L, argCount, 0, 0) !== lua.LUA_OK) {
        const err = to_jsstring(lua.lua_tostring(L, -1));
        lua.lua_pop(L, 1);
        throw new Error(`Lua Error in ${hookName}(): ${err}`);
      }
    } else {
      lua.lua_pop(L, 1);
    }
  }

  async function startGame() {
    try {
      const mainSrc = luaSources.get('./main.lua');
      const loadStatus = lauxlib.luaL_loadbuffer(
        L,
        to_luastring(mainSrc),
        mainSrc.length,
        to_luastring('@main.lua')
      );
      if (loadStatus !== lua.LUA_OK) {
        throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
      }
      if (lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
        throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
      }

      callLuaHook('_init');
      flushFrame(); // Display anything drawn during _init() while assets load
      await Promise.all(pendingLoads);

      let lastTime = performance.now();
      let running = true;

      function frame(now) {
        if (!running) return;
        const elapsedMs = now - lastTime;
        lastTime = now;
        const dt = elapsedMs / (1000 / 60); // 1.0 at 60 FPS (matches Pixi ticker delta)

        try {
          callLuaHook('_update', dt);
          callLuaHook('_draw');
          flushFrame();
          requestAnimationFrame(frame);
        } catch (loopErr) {
          running = false;
          showError(loopErr);
        }
      }

      requestAnimationFrame(frame);
    } catch (err) {
      showError(err);
    }
  }

  await startGame();
})();