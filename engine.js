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

  const uintIndexExt = gl.getExtension('OES_element_index_uint');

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
  // 2. Unified WebGL Shader Program (Sprites, Glyphs, Shapes, AA & Pixel Modes)
  // ---------------------------------------------------------------------------
  const VERT_SRC = `
    precision highp float;

    attribute vec2 a_pos;
    attribute vec2 a_uv;
    attribute vec2 a_uvMin;
    attribute vec2 a_uvMax;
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
      v_uvBounds = vec4(a_uvMin, a_uvMax);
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
      float m = v_mode.x;

      if (m < 0.5) {
        vec2 uv = clamp(v_uv, v_uvBounds.xy, v_uvBounds.zw);
        vec2 texelUV = (floor(uv * u_atlasSize) + 0.5) / u_atlasSize;
        vec4 tex = texture2D(u_atlas, texelUV);
        vec4 outCol = tex * v_color;
        if (outCol.a <= 0.001) discard;
        gl_FragColor = outCol;
        return;
      }

      if (m < 1.5) {
        vec2 uv = clamp(v_uv, v_uvBounds.xy, v_uvBounds.zw);
        vec4 tex = texture2D(u_atlas, uv);
        vec4 outCol = tex * v_color;
        if (outCol.a <= 0.001) discard;
        gl_FragColor = outCol;
        return;
      }

      if (m < 2.5) {
        float dist = length(v_local);
        float alpha = 1.0 - smoothstep(v_mode.y - 0.5, v_mode.y + 0.5, dist);
        if (alpha <= 0.001) discard;
        gl_FragColor = vec4(v_color.rgb, v_color.a * alpha);
        return;
      }

      if (m < 3.5) {
        float ringDist = abs(length(v_local) - v_mode.y);
        float alpha = 1.0 - smoothstep(v_uv.x - 0.5, v_uv.x + 0.5, ringDist);
        if (alpha <= 0.001) discard;
        gl_FragColor = vec4(v_color.rgb, v_color.a * alpha);
        return;
      }

      if (m < 4.5) {
        vec2 p = floor(v_local + 0.5);
        if (length(p) > v_mode.y + 0.25) discard;
        gl_FragColor = v_color;
        return;
      }

      if (m < 5.5) {
        vec2 p = floor(v_local + 0.5);
        float ringDist = abs(length(p) - v_mode.y);
        if (ringDist > v_uv.x + 0.25) discard;
        gl_FragColor = v_color;
        return;
      }

      // m >= 5.5: Smooth AA line segment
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

  let program = null;
  let uResolutionLoc = null;
  let uAtlasLoc = null;
  let uAtlasSizeLoc = null;
  let aPosLoc = 0;
  let aUvLoc = 1;
  let aUvMinLoc = 2;
  let aUvMaxLoc = 3;
  let aColorLoc = 4;
  let aLocalLoc = 5;
  let aModeLoc = 6;

  function initShaderProgram() {
    program = gl.createProgram();
    gl.attachShader(program, compileShader(gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`WebGL Program Link Error: ${gl.getProgramInfoLog(program)}`);
    }
    gl.useProgram(program);

    uResolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    uAtlasLoc = gl.getUniformLocation(program, 'u_atlas');
    uAtlasSizeLoc = gl.getUniformLocation(program, 'u_atlasSize');

    aPosLoc = gl.getAttribLocation(program, 'a_pos');
    aUvLoc = gl.getAttribLocation(program, 'a_uv');
    aUvMinLoc = gl.getAttribLocation(program, 'a_uvMin');
    aUvMaxLoc = gl.getAttribLocation(program, 'a_uvMax');
    aColorLoc = gl.getAttribLocation(program, 'a_color');
    aLocalLoc = gl.getAttribLocation(program, 'a_local');
    aModeLoc = gl.getAttribLocation(program, 'a_mode');

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  initShaderProgram();

  // ---------------------------------------------------------------------------
  // 3. Shelf-Packed Texture Atlas + Font Glyph Cache (Zero Mid-Frame Wipes)
  // ---------------------------------------------------------------------------
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
  const ATLAS_SIZE = Math.min(4096, maxTexSize);

  let atlasTexture = gl.createTexture();
  let atlasCursorX = 0;
  let atlasCursorY = 0;
  let atlasShelfHeight = 0;
  let atlasNeedsResetNextFrame = false;
  let whiteUV = null;

  const spriteCache = new Map();    // id -> { img, filter, region }
  const fontCache = new Map();      // id -> { family, aa }
  const fontGlyphAtlases = new Map(); // `${fontFamily}|${bakedSize}|${useAA}` -> glyphSet

  const stagingCanvas = document.createElement('canvas');
  const stagingCtx = stagingCanvas.getContext('2d');

  function packSourceIntoAtlas(source, w, h, extrudeEdges) {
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
      return null;
    }

    const px = atlasCursorX;
    const py = atlasCursorY;
    atlasCursorX += padW;
    if (padH > atlasShelfHeight) atlasShelfHeight = padH;

    stagingCanvas.width = padW;
    stagingCanvas.height = padH;
    stagingCtx.clearRect(0, 0, padW, padH);
    stagingCtx.imageSmoothingEnabled = false;
    stagingCtx.drawImage(source, 1, 1, w, h);

    if (extrudeEdges) {
      stagingCtx.drawImage(stagingCanvas, 1, 1, w, 1, 1, 0, w, 1);
      stagingCtx.drawImage(stagingCanvas, 1, h, w, 1, 1, h + 1, w, 1);
      stagingCtx.drawImage(stagingCanvas, 1, 0, 1, padH, 0, 0, 1, padH);
      stagingCtx.drawImage(stagingCanvas, w, 0, 1, padH, w + 1, 0, 1, padH);
    }

    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, px, py, gl.RGBA, gl.UNSIGNED_BYTE, stagingCanvas);

    const inv = 1.0 / ATLAS_SIZE;
    const minU = (px + 1.5) * inv;
    const minV = (py + 1.5) * inv;
    const maxU = (px + w + 0.5) * inv;
    const maxV = (py + h + 0.5) * inv;

    const minU16 = Math.max(0, Math.min(65535, Math.round(minU * 65535)));
    const minV16 = Math.max(0, Math.min(65535, Math.round(minV * 65535)));
    const maxU16 = Math.max(0, Math.min(65535, Math.round(maxU * 65535)));
    const maxV16 = Math.max(0, Math.min(65535, Math.round(maxV * 65535)));

    return {
      u0: (px + 1) * inv,
      v0: (py + 1) * inv,
      u1: (px + 1 + w) * inv,
      v1: (py + 1 + h) * inv,
      uvMinPacked: (minV16 << 16) | minU16,
      uvMaxPacked: (maxV16 << 16) | maxU16,
      w,
      h
    };
  }

  function resetAndRepackAtlas() {
    if (!atlasTexture) {
      atlasTexture = gl.createTexture();
    }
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

    gl.useProgram(program);
    gl.uniform1i(uAtlasLoc, 0);
    gl.uniform1f(uAtlasSizeLoc, ATLAS_SIZE);

    atlasCursorX = 0;
    atlasCursorY = 0;
    atlasShelfHeight = 0;
    atlasNeedsResetNextFrame = false;
    fontGlyphAtlases.clear();

    // Pack 2x2 solid white pixel block at (0, 0)
    const whiteCanvas = document.createElement('canvas');
    whiteCanvas.width = 2;
    whiteCanvas.height = 2;
    const wctx = whiteCanvas.getContext('2d');
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(0, 0, 2, 2);
    whiteUV = packSourceIntoAtlas(whiteCanvas, 2, 2, true);

    // Repack all persistent sprites
    for (const entry of spriteCache.values()) {
      entry.region = packSourceIntoAtlas(entry.img, entry.img.width, entry.img.height, true);
    }
  }

  resetAndRepackAtlas();

  // ---------------------------------------------------------------------------
  // 4. Compact 48-Byte Indexed Vertex Streamer + Delta-Diff GPU Uploader
  // ---------------------------------------------------------------------------
  // Vertex layout (48 bytes = 12 32-bit words per vertex, 4 vertices per quad):
  //   0: pos.x (f32)
  //   1: pos.y (f32)
  //   2: uv.x  (f32)
  //   3: uv.y  (f32)
  //   4: uvMin (u16x2 normalized)
  //   5: uvMax (u16x2 normalized)
  //   6: color RGBA (u8x4 normalized)
  //   7: local.x (f32)
  //   8: local.y (f32)
  //   9: mode.x (f32)
  //  10: mode.y (f32)
  //  11: reserved/pad (u32 = 0 for clean 16-byte GPU cache alignment)
  const WORDS_PER_VERTEX = 12;
  const BYTES_PER_VERTEX = WORDS_PER_VERTEX * 4;
  const VERTS_PER_QUAD = 4;
  const INDICES_PER_QUAD = 6;
  const WORDS_PER_QUAD = WORDS_PER_VERTEX * VERTS_PER_QUAD; // 48 words = 192 bytes

  let capacityQuads = 2048;
  let currArrayBuf = new ArrayBuffer(capacityQuads * WORDS_PER_QUAD * 4);
  let currF32 = new Float32Array(currArrayBuf);
  let currU32 = new Uint32Array(currArrayBuf);

  let prevArrayBuf = new ArrayBuffer(capacityQuads * WORDS_PER_QUAD * 4);
  let prevU32 = new Uint32Array(prevArrayBuf);

  let vbo = gl.createBuffer();
  let ibo = gl.createBuffer();

  function uploadIndexBuffer(quadCount) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    if (uintIndexExt) {
      const indices = new Uint32Array(quadCount * INDICES_PER_QUAD);
      for (let q = 0; q < quadCount; q++) {
        const vBase = q * 4;
        const iBase = q * 6;
        indices[iBase] = vBase;
        indices[iBase + 1] = vBase + 1;
        indices[iBase + 2] = vBase + 2;
        indices[iBase + 3] = vBase;
        indices[iBase + 4] = vBase + 2;
        indices[iBase + 5] = vBase + 3;
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    } else {
      const maxChunkQuads = Math.min(quadCount, 16384);
      const indices = new Uint16Array(maxChunkQuads * INDICES_PER_QUAD);
      for (let q = 0; q < maxChunkQuads; q++) {
        const vBase = q * 4;
        const iBase = q * 6;
        indices[iBase] = vBase;
        indices[iBase + 1] = vBase + 1;
        indices[iBase + 2] = vBase + 2;
        indices[iBase + 3] = vBase;
        indices[iBase + 4] = vBase + 2;
        indices[iBase + 5] = vBase + 3;
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    }
  }

  function bindVertexAttributes(byteOffset = 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, byteOffset + 0);

    gl.enableVertexAttribArray(aUvLoc);
    gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, byteOffset + 8);

    gl.enableVertexAttribArray(aUvMinLoc);
    gl.vertexAttribPointer(aUvMinLoc, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_VERTEX, byteOffset + 16);

    gl.enableVertexAttribArray(aUvMaxLoc);
    gl.vertexAttribPointer(aUvMaxLoc, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_VERTEX, byteOffset + 20);

    gl.enableVertexAttribArray(aColorLoc);
    gl.vertexAttribPointer(aColorLoc, 4, gl.UNSIGNED_BYTE, true, BYTES_PER_VERTEX, byteOffset + 24);

    gl.enableVertexAttribArray(aLocalLoc);
    gl.vertexAttribPointer(aLocalLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, byteOffset + 28);

    gl.enableVertexAttribArray(aModeLoc);
    gl.vertexAttribPointer(aModeLoc, 2, gl.FLOAT, false, BYTES_PER_VERTEX, byteOffset + 36);
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, currArrayBuf.byteLength, gl.DYNAMIC_DRAW);
  uploadIndexBuffer(capacityQuads);
  bindVertexAttributes(0);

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

    const nextPrevBuf = new ArrayBuffer(newByteLen);
    new Uint32Array(nextPrevBuf).set(prevU32.subarray(0, prevWords));
    prevArrayBuf = nextPrevBuf;
    prevU32 = new Uint32Array(prevArrayBuf);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, newByteLen, gl.DYNAMIC_DRAW);
    uploadIndexBuffer(capacityQuads);
    bindVertexAttributes(0);
    prevWords = 0;
  }

  function pushQuad(
    x0, y0, x1, y1, x2, y2, x3, y3,
    u0, v0, u1, v1,
    uvMinPacked, uvMaxPacked,
    rgbaPacked,
    lx0, ly0, lx1, ly1,
    modeX, modeY
  ) {
    if (currentQuads >= capacityQuads) {
      ensureQuadCapacity(currentQuads + 1);
    }
    const w = currentQuads * WORDS_PER_QUAD;
    currentQuads++;

    const f32 = currF32;
    const u32 = currU32;

    // Vertex 0: Top-Left
    f32[w] = x0;
    f32[w + 1] = y0;
    f32[w + 2] = u0;
    f32[w + 3] = v0;
    u32[w + 4] = uvMinPacked;
    u32[w + 5] = uvMaxPacked;
    u32[w + 6] = rgbaPacked;
    f32[w + 7] = lx0;
    f32[w + 8] = ly0;
    f32[w + 9] = modeX;
    f32[w + 10] = modeY;
    u32[w + 11] = 0;

    // Vertex 1: Top-Right
    f32[w + 12] = x1;
    f32[w + 13] = y1;
    f32[w + 14] = u1;
    f32[w + 15] = v0;
    u32[w + 16] = uvMinPacked;
    u32[w + 17] = uvMaxPacked;
    u32[w + 18] = rgbaPacked;
    f32[w + 19] = lx1;
    f32[w + 20] = ly0;
    f32[w + 21] = modeX;
    f32[w + 22] = modeY;
    u32[w + 23] = 0;

    // Vertex 2: Bottom-Right
    f32[w + 24] = x2;
    f32[w + 25] = y2;
    f32[w + 26] = u1;
    f32[w + 27] = v1;
    u32[w + 28] = uvMinPacked;
    u32[w + 29] = uvMaxPacked;
    u32[w + 30] = rgbaPacked;
    f32[w + 31] = lx1;
    f32[w + 32] = ly1;
    f32[w + 33] = modeX;
    f32[w + 34] = modeY;
    u32[w + 35] = 0;

    // Vertex 3: Bottom-Left
    f32[w + 36] = x3;
    f32[w + 37] = y3;
    f32[w + 38] = u0;
    f32[w + 39] = v1;
    u32[w + 40] = uvMinPacked;
    u32[w + 41] = uvMaxPacked;
    u32[w + 42] = rgbaPacked;
    f32[w + 43] = lx0;
    f32[w + 44] = ly1;
    f32[w + 45] = modeX;
    f32[w + 46] = modeY;
    u32[w + 47] = 0;
  }

  function flushFrame() {
    const currentWords = currentQuads * WORDS_PER_QUAD;
    let uploadedBytes = 0;

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);

    if (currentWords > 0) {
      // Coalesce dirty ranges separated by <= 64 words (256 bytes)
      const MERGE_GAP_WORDS = 64;
      let i = 0;
      while (i < currentWords) {
        if (i < prevWords && currU32[i] === prevU32[i]) {
          i++;
          continue;
        }

        const runStart = i;
        let lastDirty = i;
        i++;

        while (i < currentWords) {
          if (i >= prevWords || currU32[i] !== prevU32[i]) {
            lastDirty = i;
          } else if (i - lastDirty > MERGE_GAP_WORDS) {
            break;
          }
          i++;
        }

        const runEnd = lastDirty + 1;
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          runStart * 4,
          currU32.subarray(runStart, runEnd)
        );
        prevU32.set(currU32.subarray(runStart, runEnd), runStart);
        uploadedBytes += (runEnd - runStart) * 4;
        i = runEnd;
      }
    }

    prevWords = currentWords;

    gl.useProgram(program);
    gl.uniform2f(uResolutionLoc, getVirtualWidth(), getVirtualHeight());

    gl.clearColor(clearR, clearG, clearB, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    let drawCalls = 0;
    if (currentQuads > 0) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      if (uintIndexExt) {
        bindVertexAttributes(0);
        gl.drawElements(gl.TRIANGLES, currentQuads * INDICES_PER_QUAD, gl.UNSIGNED_INT, 0);
        drawCalls = 1;
      } else {
        const CHUNK_QUADS = 16384;
        for (let offsetQuads = 0; offsetQuads < currentQuads; offsetQuads += CHUNK_QUADS) {
          const countQuads = Math.min(CHUNK_QUADS, currentQuads - offsetQuads);
          bindVertexAttributes(offsetQuads * WORDS_PER_QUAD * 4);
          gl.drawElements(gl.TRIANGLES, countQuads * INDICES_PER_QUAD, gl.UNSIGNED_SHORT, 0);
          drawCalls++;
        }
      }
    }

    statDrawCalls = drawCalls;
    statTotalBytes = currentWords * 4;
    statUploadedBytes = uploadedBytes;
    statQuadCount = currentQuads;
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    initShaderProgram();
    vbo = gl.createBuffer();
    ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, currArrayBuf.byteLength, gl.DYNAMIC_DRAW);
    uploadIndexBuffer(capacityQuads);
    bindVertexAttributes(0);
    atlasTexture = gl.createTexture();
    resetAndRepackAtlas();
    prevWords = 0;
  });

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
  // 6. Web Audio API Setup & Glyph Atlas Font Renderer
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

  const WHITE_RGBA = 0xffffffff;

  function packRGBA(r, g, b, a) {
    return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
  }

  function parseColorPacked(LState, idx, defaultHex = 0xffffff) {
    if (lua.lua_gettop(LState) < idx || lua.lua_isnil(LState, idx)) {
      return packRGBA((defaultHex >> 16) & 0xff, (defaultHex >> 8) & 0xff, defaultHex & 0xff, 255);
    }
    if (lua.lua_isnumber(LState, idx)) {
      const val = lua.lua_tointeger(LState, idx) >>> 0;
      const a = val > 0xffffff ? ((val >>> 24) & 0xff) : 255;
      return packRGBA((val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff, a);
    }
    const str = to_jsstring(lua.lua_tostring(LState, idx)).trim();
    const clean = str.startsWith('#')
      ? str.slice(1)
      : (str.startsWith('0x') || str.startsWith('0X') ? str.slice(2) : str);
    const num = parseInt(clean, 16) || defaultHex;
    return packRGBA((num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff, 255);
  }

  function parseClearRGB(LState, idx, defaultHex = 0x1a1b26) {
    const packed = parseColorPacked(LState, idx, defaultHex);
    clearR = (packed & 0xff) / 255;
    clearG = ((packed >>> 8) & 0xff) / 255;
    clearB = ((packed >>> 16) & 0xff) / 255;
  }

  function emitSolidRect(x, y, w, h, rgbaPacked, aa) {
    const rx = aa ? x : Math.round(x);
    const ry = aa ? y : Math.round(y);
    const rw = aa ? w : Math.round(w);
    const rh = aa ? h : Math.round(h);
    pushQuad(
      rx, ry,
      rx + rw, ry,
      rx + rw, ry + rh,
      rx, ry + rh,
      whiteUV.u0, whiteUV.v0, whiteUV.u1, whiteUV.v1,
      whiteUV.uvMinPacked, whiteUV.uvMaxPacked,
      rgbaPacked,
      0, 0, 1, 1,
      0, 0
    );
  }

  function emitPixelBresenhamLine(x0, y0, x1, y1, rgbaPacked, lw = 1) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    const half = Math.floor(lw / 2);

    while (true) {
      emitSolidRect(x0 - half, y0 - half, lw, lw, rgbaPacked, false);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  // Per-font-size glyph atlas: caches individual characters in white and tints via vertex color
  const glyphCanvas = document.createElement('canvas');
  const glyphCtx = glyphCanvas.getContext('2d');

  function bakeSingleGlyph(glyphSet, ch) {
    const { fontSpec, useAA, ascent, descent, pad } = glyphSet;
    glyphCtx.font = fontSpec;
    const metrics = glyphCtx.measureText(ch);
    const advance = metrics.width || glyphSet.bakedSize * 0.5;
    const drawW = Math.max(1, Math.ceil(advance) + pad * 2);
    const drawH = Math.max(1, ascent + descent + pad * 2);

    glyphCanvas.width = drawW;
    glyphCanvas.height = drawH;
    glyphCtx.clearRect(0, 0, drawW, drawH);
    glyphCtx.imageSmoothingEnabled = useAA;
    glyphCtx.font = fontSpec;
    glyphCtx.fillStyle = '#ffffff';
    glyphCtx.textBaseline = 'alphabetic';
    glyphCtx.textAlign = 'left';
    glyphCtx.fillText(ch, pad, pad + ascent);

    // Do NOT extrude edges for glyphs so transparent 1px border isolates adjacent characters
    const region = packSourceIntoAtlas(glyphCanvas, drawW, drawH, false);
    if (!region) {
      atlasNeedsResetNextFrame = true;
      const fallback = { region: whiteUV, advance, w: 0, h: 0 };
      glyphSet.glyphs.set(ch, fallback);
      return fallback;
    }

    const entry = { region, advance, w: drawW, h: drawH };
    glyphSet.glyphs.set(ch, entry);
    return entry;
  }

  function getFontGlyphSet(fontFamily, requestedSize, useAA) {
    // Quantize baked size for smooth scaling without flooding the atlas on animated sizes
    const bakedSize = requestedSize <= 96
      ? Math.max(1, Math.round(requestedSize))
      : Math.min(256, Math.round(requestedSize / 4) * 4);

    const key = `${fontFamily}|${bakedSize}|${useAA ? 1 : 0}`;
    let glyphSet = fontGlyphAtlases.get(key);
    if (glyphSet) return glyphSet;

    const fontSpec = `${bakedSize}px ${fontFamily}`;
    glyphCtx.font = fontSpec;
    const refMetrics = glyphCtx.measureText('MgÁy|0123456789');
    const ascent = Math.ceil(refMetrics.actualBoundingBoxAscent || bakedSize * 0.8);
    const descent = Math.ceil(refMetrics.actualBoundingBoxDescent || bakedSize * 0.25);
    const pad = 2;

    glyphSet = {
      fontSpec,
      bakedSize,
      useAA,
      ascent,
      descent,
      pad,
      glyphs: new Map()
    };
    fontGlyphAtlases.set(key, glyphSet);

    // Pre-bake printable ASCII (32..126) once so in-game text never triggers GPU uploads
    for (let code = 32; code <= 126; code++) {
      bakeSingleGlyph(glyphSet, String.fromCharCode(code));
    }

    return glyphSet;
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
    parseClearRGB(LState, 1, 0x1a1b26);
    currentQuads = 0;

    // Safe point to compact atlas between frames before any quads are emitted
    if (atlasNeedsResetNextFrame) {
      resetAndRepackAtlas();
      prevWords = 0;
    }
    return 0;
  });

  // --- Vector & Pixel Shapes ---
  registerLuaFn('circ', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const radius = lua.lua_tonumber(LState, 3);
    const rgba = parseColorPacked(LState, 4, 0xffffff);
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
      0, 0xffffffff,
      rgba,
      -extent, -extent, extent, extent,
      aa ? 3 : 5, radius
    );
    return 0;
  });

  registerLuaFn('circfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const radius = lua.lua_tonumber(LState, 3);
    const rgba = parseColorPacked(LState, 4, 0xffffff);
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
      0, 0xffffffff,
      rgba,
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
    const rgba = parseColorPacked(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    emitSolidRect(x, y, w, lw, rgba, aa);
    emitSolidRect(x, y + h - lw, w, lw, rgba, aa);
    emitSolidRect(x, y + lw, lw, Math.max(0, h - lw * 2), rgba, aa);
    emitSolidRect(x + w - lw, y + lw, lw, Math.max(0, h - lw * 2), rgba, aa);
    return 0;
  });

  registerLuaFn('rectfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const w = lua.lua_tonumber(LState, 3);
    const h = lua.lua_tonumber(LState, 4);
    const rgba = parseColorPacked(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;

    emitSolidRect(x, y, w, h, rgba, aa);
    return 0;
  });

  registerLuaFn('line', (LState) => {
    const x1 = lua.lua_tonumber(LState, 1);
    const y1 = lua.lua_tonumber(LState, 2);
    const x2 = lua.lua_tonumber(LState, 3);
    const y2 = lua.lua_tonumber(LState, 4);
    const rgba = parseColorPacked(LState, 5, 0xffffff);
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    if (!aa) {
      emitPixelBresenhamLine(x1, y1, x2, y2, rgba, lw);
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
      0, 0xffffffff,
      rgba,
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
        let region = packSourceIntoAtlas(img, img.width, img.height, true);
        if (!region) {
          resetAndRepackAtlas();
          region = packSourceIntoAtlas(img, img.width, img.height, true);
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
    const entry = spriteCache.get(id);
    if (!entry || !entry.region) return 0;

    const x = lua.lua_tonumber(LState, 2);
    const y = lua.lua_tonumber(LState, 3);
    const sx = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tonumber(LState, 4) : 1;
    const sy = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_tonumber(LState, 5) : 1;
    const rot = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_tonumber(LState, 6) : 0;
    const filterOverride = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7)
      ? to_jsstring(lua.lua_tostring(LState, 7))
      : null;

    const reg = entry.region;
    const modeX = (filterOverride || entry.filter) !== 'nearest' ? 1 : 0;
    const hw = reg.w * sx * 0.5;
    const hh = reg.h * sy * 0.5;

    if (rot === 0) {
      pushQuad(
        x - hw, y - hh,
        x + hw, y - hh,
        x + hw, y + hh,
        x - hw, y + hh,
        reg.u0, reg.v0, reg.u1, reg.v1,
        reg.uvMinPacked, reg.uvMaxPacked,
        WHITE_RGBA,
        0, 0, 1, 1,
        modeX, 0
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
        reg.uvMinPacked, reg.uvMaxPacked,
        WHITE_RGBA,
        0, 0, 1, 1,
        modeX, 0
      );
    }
    return 0;
  });

  // --- Custom Fonts & Glyph-Atlas Text Drawing ---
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
    const rgba = parseColorPacked(LState, 5, 0xffffff);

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

    const glyphSet = getFontGlyphSet(fontFamily, size, useAA);
    const scale = size / glyphSet.bakedSize;
    const modeX = useAA ? 1 : 0;
    const padScaled = glyphSet.pad * scale;

    let cursorX = useAA ? x : Math.round(x);
    const drawY = (useAA ? y : Math.round(y)) - padScaled;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') {
        cursorX = useAA ? x : Math.round(x);
        continue;
      }

      let gInfo = glyphSet.glyphs.get(ch);
      if (!gInfo) {
        gInfo = bakeSingleGlyph(glyphSet, ch);
      }

      if (gInfo.w > 0 && ch !== ' ') {
        const reg = gInfo.region;
        const gx0 = cursorX - padScaled;
        const gx1 = gx0 + gInfo.w * scale;
        const gy1 = drawY + gInfo.h * scale;

        pushQuad(
          gx0, drawY,
          gx1, drawY,
          gx1, gy1,
          gx0, gy1,
          reg.u0, reg.v0, reg.u1, reg.v1,
          reg.uvMinPacked, reg.uvMaxPacked,
          rgba,
          0, 0, 1, 1,
          modeX, 0
        );
      }

      cursorX += gInfo.advance * scale;
    }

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
      source.onended = () => {
        source.disconnect();
        gainNode.disconnect();
        pannerNode.disconnect();
      };
    } else {
      source.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      source.onended = () => {
        source.disconnect();
        gainNode.disconnect();
      };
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
      flushFrame();
      await Promise.all(pendingLoads);

      let lastTime = performance.now();
      let running = true;

      function frame(now) {
        if (!running) return;
        const elapsedMs = now - lastTime;
        lastTime = now;
        const dt = elapsedMs / (1000 / 60); // 1.0 at 60 FPS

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