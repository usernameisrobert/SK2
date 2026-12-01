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
  // 1. PixiJS Application & Virtual Resolution Setup
  // ---------------------------------------------------------------------------
  const app = new PIXI.Application({
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: 0x1a1b26,
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1
  });
  document.body.appendChild(app.view);

  const displayLayer = new PIXI.Container();
  displayLayer.sortableChildren = true;
  app.stage.addChild(displayLayer);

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

    app.renderer.resize(vW, vH);

    const view = app.view;
    view.style.imageRendering = canvasFilter === 'nearest' ? 'pixelated' : 'auto';

    if (virtualWidth === null || virtualHeight === null) {
      view.style.width = `${winW}px`;
      view.style.height = `${winH}px`;
      return;
    }

    if (scaleMode === 'stretch') {
      view.style.width = `${winW}px`;
      view.style.height = `${winH}px`;
    } else if (scaleMode === 'original') {
      view.style.width = `${vW}px`;
      view.style.height = `${vH}px`;
    } else if (scaleMode === 'fill') {
      const scale = Math.max(winW / vW, winH / vH);
      view.style.width = `${Math.floor(vW * scale)}px`;
      view.style.height = `${Math.floor(vH * scale)}px`;
    } else {
      const scale = Math.min(winW / vW, winH / vH);
      view.style.width = `${Math.floor(vW * scale)}px`;
      view.style.height = `${Math.floor(vH * scale)}px`;
    }
  }

  window.addEventListener('resize', applyLayout);
  applyLayout();

  // ---------------------------------------------------------------------------
  // 2. Input State (Keyboard & Mouse mapped to Virtual Coordinates)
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
    const rect = app.view.getBoundingClientRect();
    if (!rect.width) return 0;
    return ((rawMouseX - rect.left) / rect.width) * getVirtualWidth();
  }

  function getMouseY() {
    const rect = app.view.getBoundingClientRect();
    if (!rect.height) return 0;
    return ((rawMouseY - rect.top) / rect.height) * getVirtualHeight();
  }

  // ---------------------------------------------------------------------------
  // 3. Asset Caches (Sprites, Fonts, Sounds) & Per-Frame Object Pools
  // ---------------------------------------------------------------------------
  const pendingLoads = [];
  const spriteCache = new Map(); // id -> { texture, filter }
  const fontCache = new Map();   // id -> { family, aa }
  const soundCache = new Map();  // id -> AudioBuffer

  let drawOrderCounter = 0;

  // Graphics batch pool (interleaved in displayLayer so shapes respect draw order)
  const gfxPool = [];
  let gfxPoolIndex = 0;
  let activeGfx = null;

  function getActiveGfx() {
    if (!activeGfx) {
      if (gfxPoolIndex < gfxPool.length) {
        activeGfx = gfxPool[gfxPoolIndex];
        activeGfx.clear();
        activeGfx.visible = true;
      } else {
        activeGfx = new PIXI.Graphics();
        displayLayer.addChild(activeGfx);
        gfxPool.push(activeGfx);
      }
      activeGfx.zIndex = drawOrderCounter++;
      gfxPoolIndex++;
    }
    return activeGfx;
  }

  // Sprite pool (center-anchored)
  const spritePool = [];
  let spritePoolIndex = 0;

  function acquireSprite(texture) {
    activeGfx = null;
    let sprObj;
    if (spritePoolIndex < spritePool.length) {
      sprObj = spritePool[spritePoolIndex];
      sprObj.texture = texture;
      sprObj.visible = true;
    } else {
      sprObj = new PIXI.Sprite(texture);
      sprObj.anchor.set(0.5);
      displayLayer.addChild(sprObj);
      spritePool.push(sprObj);
    }
    sprObj.zIndex = drawOrderCounter++;
    spritePoolIndex++;
    return sprObj;
  }

  // Text sprite pool (top-left anchored) + 2D Canvas glyph texture cache
  const textSpritePool = [];
  let textSpritePoolIndex = 0;
  const textTextureCache = new Map(); // cacheKey -> { texture, pad }
  const MAX_TEXT_CACHE = 512;
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  function acquireTextSprite(texture) {
    activeGfx = null;
    let sprObj;
    if (textSpritePoolIndex < textSpritePool.length) {
      sprObj = textSpritePool[textSpritePoolIndex];
      sprObj.texture = texture;
      sprObj.visible = true;
    } else {
      sprObj = new PIXI.Sprite(texture);
      sprObj.anchor.set(0, 0);
      displayLayer.addChild(sprObj);
      textSpritePool.push(sprObj);
    }
    sprObj.zIndex = drawOrderCounter++;
    textSpritePoolIndex++;
    return sprObj;
  }

  function getRenderedTextEntry(text, fontFamily, fontSize, cssColor, useAA) {
    const cacheKey = `${fontFamily}|${fontSize}|${cssColor}|${useAA ? 1 : 0}|${text}`;
    const existing = textTextureCache.get(cacheKey);
    if (existing) {
      textTextureCache.delete(cacheKey);
      textTextureCache.set(cacheKey, existing);
      return existing;
    }

    const fontSpec = `${fontSize}px ${fontFamily}`;
    measureCtx.font = fontSpec;
    const metrics = measureCtx.measureText(text);

    const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontSize * 0.8);
    const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontSize * 0.25);
    const pad = Math.ceil(fontSize * 0.25) + 2;
    const logicalW = Math.max(1, Math.ceil(metrics.width) + pad * 2);
    const logicalH = Math.max(1, ascent + descent + pad * 2);

    const dpr = useAA ? (window.devicePixelRatio || 1) : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(logicalW * dpr));
    canvas.height = Math.max(1, Math.ceil(logicalH * dpr));

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = useAA;
    ctx.font = fontSpec;
    ctx.fillStyle = cssColor;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(text, pad, pad + ascent);
    ctx.restore();

    const baseTex = new PIXI.BaseTexture(canvas, {
      resolution: dpr,
      scaleMode: useAA ? PIXI.SCALE_MODES.LINEAR : PIXI.SCALE_MODES.NEAREST
    });
    const texture = new PIXI.Texture(baseTex);
    const entry = { texture, pad };

    if (textTextureCache.size >= MAX_TEXT_CACHE) {
      const oldestKey = textTextureCache.keys().next().value;
      const oldest = textTextureCache.get(oldestKey);
      if (oldest) {
        oldest.texture.destroy(true);
      }
      textTextureCache.delete(oldestKey);
    }

    textTextureCache.set(cacheKey, entry);
    return entry;
  }

  function resetFrameDisplayObjects() {
    drawOrderCounter = 0;
    activeGfx = null;

    for (let i = 0; i < gfxPool.length; i++) {
      gfxPool[i].clear();
      gfxPool[i].visible = false;
    }
    gfxPoolIndex = 0;

    for (let i = 0; i < spritePool.length; i++) {
      spritePool[i].visible = false;
    }
    spritePoolIndex = 0;

    for (let i = 0; i < textSpritePool.length; i++) {
      textSpritePool[i].visible = false;
    }
    textSpritePoolIndex = 0;
  }

  // Web Audio API Context (unlocked automatically on first user gesture)
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();

  function unlockAudio() {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  // ---------------------------------------------------------------------------
  // 4. Drawing Helpers (AA & Crisp Pixel Algorithms)
  // ---------------------------------------------------------------------------
  function drawPixelRect(x, y, w, h, color) {
    const g = getActiveGfx();
    g.beginFill(color);
    g.drawRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    g.endFill();
  }

  function drawBresenhamLine(x0, y0, x1, y1, color, lw = 1) {
    const g = getActiveGfx();
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    const half = Math.floor(lw / 2);

    g.beginFill(color);
    while (true) {
      g.drawRect(x0 - half, y0 - half, lw, lw);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
    g.endFill();
  }

  function drawMidpointCircle(cx, cy, r, color, filled, lw = 1) {
    const g = getActiveGfx();
    cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
    g.beginFill(color);
    if (filled) {
      for (let dy = -r; dy <= r; dy++) {
        const dx = Math.floor(Math.sqrt(r * r - dy * dy));
        g.drawRect(cx - dx, cy + dy, dx * 2 + 1, 1);
      }
    } else {
      let x = r, y = 0, err = 0;
      const half = Math.floor(lw / 2);
      while (x >= y) {
        g.drawRect(cx + x - half, cy + y - half, lw, lw);
        g.drawRect(cx + y - half, cy + x - half, lw, lw);
        g.drawRect(cx - y - half, cy + x - half, lw, lw);
        g.drawRect(cx - x - half, cy + y - half, lw, lw);
        g.drawRect(cx - x - half, cy - y - half, lw, lw);
        g.drawRect(cx - y - half, cy - x - half, lw, lw);
        g.drawRect(cx + y - half, cy - x - half, lw, lw);
        g.drawRect(cx + x - half, cy - y - half, lw, lw);
        y += 1;
        err += 1 + 2 * y;
        if (2 * (err - x) + 1 > 0) {
          x -= 1;
          err += 1 - 2 * x;
        }
      }
    }
    g.endFill();
  }

  // ---------------------------------------------------------------------------
  // 5. Fetch Lua Files & Preload into Fengari Virtual Filesystem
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
  // 6. Initialize Fengari Lua VM & Register MEOW Engine API
  // ---------------------------------------------------------------------------
  const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);

  function registerLuaFn(name, fn) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setglobal(L, to_luastring(name));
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
    const color = lua.lua_gettop(LState) >= 1 && !lua.lua_isnil(LState, 1)
      ? lua.lua_tointeger(LState, 1)
      : 0x1a1b26;
    app.renderer.background.color = color;
    resetFrameDisplayObjects();
    return 0;
  });

  // --- Vector & Pixel Shapes ---
  registerLuaFn('circ', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const r = lua.lua_tonumber(LState, 3);
    const color = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tointeger(LState, 4) : 0xffffff;
    const aa = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_toboolean(LState, 5) : true;
    const lw = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_tonumber(LState, 6) : 1;

    if (aa) {
      const g = getActiveGfx();
      g.lineStyle(lw, color, 1);
      g.drawCircle(x, y, r);
      g.lineStyle(0);
    } else {
      drawMidpointCircle(x, y, r, color, false, lw);
    }
    return 0;
  });

  registerLuaFn('circfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const r = lua.lua_tonumber(LState, 3);
    const color = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tointeger(LState, 4) : 0xffffff;
    const aa = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_toboolean(LState, 5) : true;

    if (aa) {
      const g = getActiveGfx();
      g.beginFill(color);
      g.drawCircle(x, y, r);
      g.endFill();
    } else {
      drawMidpointCircle(x, y, r, color, true);
    }
    return 0;
  });

  registerLuaFn('rect', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const w = lua.lua_tonumber(LState, 3);
    const h = lua.lua_tonumber(LState, 4);
    const color = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_tointeger(LState, 5) : 0xffffff;
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    if (aa) {
      const g = getActiveGfx();
      g.lineStyle(lw, color, 1);
      g.drawRect(x, y, w, h);
      g.lineStyle(0);
    } else {
      drawPixelRect(x, y, w, lw, color);
      drawPixelRect(x, y + h - lw, w, lw, color);
      drawPixelRect(x, y, lw, h, color);
      drawPixelRect(x + w - lw, y, lw, h, color);
    }
    return 0;
  });

  registerLuaFn('rectfill', (LState) => {
    const x = lua.lua_tonumber(LState, 1);
    const y = lua.lua_tonumber(LState, 2);
    const w = lua.lua_tonumber(LState, 3);
    const h = lua.lua_tonumber(LState, 4);
    const color = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_tointeger(LState, 5) : 0xffffff;
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;

    if (aa) {
      const g = getActiveGfx();
      g.beginFill(color);
      g.drawRect(x, y, w, h);
      g.endFill();
    } else {
      drawPixelRect(x, y, w, h, color);
    }
    return 0;
  });

  registerLuaFn('line', (LState) => {
    const x1 = lua.lua_tonumber(LState, 1);
    const y1 = lua.lua_tonumber(LState, 2);
    const x2 = lua.lua_tonumber(LState, 3);
    const y2 = lua.lua_tonumber(LState, 4);
    const color = lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5) ? lua.lua_tointeger(LState, 5) : 0xffffff;
    const aa = lua.lua_gettop(LState) >= 6 && !lua.lua_isnil(LState, 6) ? lua.lua_toboolean(LState, 6) : true;
    const lw = lua.lua_gettop(LState) >= 7 && !lua.lua_isnil(LState, 7) ? lua.lua_tonumber(LState, 7) : 1;

    if (aa) {
      const g = getActiveGfx();
      g.lineStyle(lw, color, 1);
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.lineStyle(0);
    } else {
      drawBresenhamLine(x1, y1, x2, y2, color, lw);
    }
    return 0;
  });

  // --- Sprites ---
  registerLuaFn('load_spr', (LState) => {
    const id = to_jsstring(lua.lua_tostring(LState, 1));
    const url = to_jsstring(lua.lua_tostring(LState, 2));
    const filter = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3)
      ? to_jsstring(lua.lua_tostring(LState, 3))
      : 'bilinear';

    const p = PIXI.Assets.load(`${url}?t=${Date.now()}`).then((tex) => {
      tex.baseTexture.scaleMode = filter === 'nearest'
        ? PIXI.SCALE_MODES.NEAREST
        : PIXI.SCALE_MODES.LINEAR;
      spriteCache.set(id, { texture: tex, filter });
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
    if (!entry) return 0;

    if (filterOverride) {
      entry.texture.baseTexture.scaleMode = filterOverride === 'nearest'
        ? PIXI.SCALE_MODES.NEAREST
        : PIXI.SCALE_MODES.LINEAR;
    }

    const s = acquireSprite(entry.texture);
    s.position.set(x, y);
    s.scale.set(sx, sy);
    s.rotation = rot;
    return 0;
  });

  // --- Custom Fonts & Text Drawing ---
  function luaL_tolstring_safe(LState, idx) {
    lauxlib.luaL_tolstring(LState, idx, null);
    const str = lua.lua_tostring(LState, -1);
    lua.lua_pop(LState, 1);
    return str;
  }

  // load_font(id, url, aa)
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

  // scrprint(text, x, y, s, color, font, aa)
  registerLuaFn('scrprint', (LState) => {
    const text = lua.lua_isnil(LState, 1) ? '' : to_jsstring(luaL_tolstring_safe(LState, 1));
    if (!text) return 0;

    const x = lua.lua_gettop(LState) >= 2 && !lua.lua_isnil(LState, 2) ? lua.lua_tonumber(LState, 2) : 0;
    const y = lua.lua_gettop(LState) >= 3 && !lua.lua_isnil(LState, 3) ? lua.lua_tonumber(LState, 3) : 0;
    const rawSize = lua.lua_gettop(LState) >= 4 && !lua.lua_isnil(LState, 4) ? lua.lua_tonumber(LState, 4) : 16;
    const size = Math.max(1, Number(rawSize) || 16);

    let cssColor = '#ffffff';
    if (lua.lua_gettop(LState) >= 5 && !lua.lua_isnil(LState, 5)) {
      if (lua.lua_isnumber(LState, 5)) {
        const hex = lua.lua_tointeger(LState, 5) & 0xffffff;
        cssColor = `#${hex.toString(16).padStart(6, '0')}`;
      } else {
        const rawCol = to_jsstring(lua.lua_tostring(LState, 5)).trim();
        cssColor = rawCol.startsWith('0x') || rawCol.startsWith('0X')
          ? `#${rawCol.slice(2)}`
          : rawCol;
      }
    }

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

    const entry = getRenderedTextEntry(text, fontFamily, size, cssColor, useAA);
    const sprObj = acquireTextSprite(entry.texture);
    const drawX = useAA ? x : Math.round(x);
    const drawY = useAA ? y : Math.round(y);
    sprObj.position.set(drawX - entry.pad, drawY - entry.pad);

    return 0;
  });

  // --- Audio Loading & Playback ---
  // load_snd(id, url)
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

  // snd(id, vol, panning)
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

  // --- Input ---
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

  // ---------------------------------------------------------------------------
  // 7. Execute main.lua & Start Game Loop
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
      await Promise.all(pendingLoads);

      app.ticker.add((delta) => {
        try {
          callLuaHook('_update', delta);
          callLuaHook('_draw');
        } catch (loopErr) {
          app.ticker.stop();
          showError(loopErr);
        }
      });
    } catch (err) {
      showError(err);
    }
  }

  await startGame();
})();