const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

function showError(msg) {
  console.error(msg);
  const el = document.getElementById('err');
  if (el) el.textContent += msg + '\n';
}

// --- Canvas & Display State ---
const viewState = {
  customRes: false,
  width: window.innerWidth,
  height: window.innerHeight,
  scaleMode: 'fit',        // 'fit' | 'fill' | 'stretch' | 'original'
  canvasFilter: 'bilinear' // 'bilinear' | 'nearest'
};

let app = null;

function applyCanvasLayout() {
  if (!app) return;
  const winW = window.innerWidth;
  const winH = window.innerHeight;

  if (!viewState.customRes) {
    viewState.width = winW;
    viewState.height = winH;
  }

  if (app.renderer.width !== viewState.width || app.renderer.height !== viewState.height) {
    app.renderer.resize(viewState.width, viewState.height);
  }

  const canvas = app.view;
  canvas.style.imageRendering = viewState.canvasFilter === 'nearest' ? 'pixelated' : 'auto';

  if (!viewState.customRes) {
    canvas.style.width = `${winW}px`;
    canvas.style.height = `${winH}px`;
    return;
  }

  const cw = viewState.width;
  const ch = viewState.height;

  if (viewState.scaleMode === 'original') {
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
  } else if (viewState.scaleMode === 'stretch') {
    canvas.style.width = `${winW}px`;
    canvas.style.height = `${winH}px`;
  } else if (viewState.scaleMode === 'fit') {
    const scale = Math.min(winW / cw, winH / ch);
    canvas.style.width = `${Math.floor(cw * scale)}px`;
    canvas.style.height = `${Math.floor(ch * scale)}px`;
  } else if (viewState.scaleMode === 'fill') {
    const scale = Math.max(winW / cw, winH / ch);
    canvas.style.width = `${Math.ceil(cw * scale)}px`;
    canvas.style.height = `${Math.ceil(ch * scale)}px`;
  }
}

window.addEventListener('resize', applyCanvasLayout);

// --- Input State ---
const activeInputs = new Set();
const mouse = { x: 0, y: 0 };

const keyAliases = {
  left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown',
  space: 'space', enter: 'enter', esc: 'escape', shift: 'shiftleft',
  ctrl: 'controlleft', z: 'keyz', x: 'keyx', c: 'keyc'
};

window.addEventListener('keydown', (e) => {
  activeInputs.add(e.code.toLowerCase());
  activeInputs.add(e.key.toLowerCase());
});
window.addEventListener('keyup', (e) => {
  activeInputs.delete(e.code.toLowerCase());
  activeInputs.delete(e.key.toLowerCase());
});
window.addEventListener('mousedown', (e) => {
  if (e.button === 0) { activeInputs.add('mouse1'); activeInputs.add('lmb'); }
  if (e.button === 1) { activeInputs.add('mouse3'); activeInputs.add('mmb'); }
  if (e.button === 2) { activeInputs.add('mouse2'); activeInputs.add('rmb'); }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) { activeInputs.delete('mouse1'); activeInputs.delete('lmb'); }
  if (e.button === 1) { activeInputs.delete('mouse3'); activeInputs.delete('mmb'); }
  if (e.button === 2) { activeInputs.delete('mouse2'); activeInputs.delete('rmb'); }
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (!app) return;
  const rect = app.view.getBoundingClientRect();
  mouse.x = (e.clientX - rect.left) * (viewState.width / rect.width);
  mouse.y = (e.clientY - rect.top) * (viewState.height / rect.height);
});

// --- HTTP File Loader (with cache-busting) ---
async function readTextFile(relativePath) {
  const cleanPath = relativePath.replace(/^\.\//, '');
  const res = await fetch(`${cleanPath}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${cleanPath}`);
  return await res.text();
}

async function collectLuaFiles(entryPath, filesMap = new Map()) {
  if (filesMap.has(entryPath)) return filesMap;
  const code = await readTextFile(entryPath);
  filesMap.set(entryPath, code);

  const reqRegex = /require\s*\(?\s*["']([^"']+)["']\s*\)?/g;
  let match;
  while ((match = reqRegex.exec(code)) !== null) {
    const modPath = match[1].replace(/\./g, '/') + '.lua';
    await collectLuaFiles(modPath, filesMap);
  }
  return filesMap;
}

// --- Boot Game ---
async function startGame() {
  app = new PIXI.Application({
    width: viewState.width,
    height: viewState.height,
    backgroundColor: 0x1a1b26,
    antialias: true
  });
  document.body.appendChild(app.view);
  applyCanvasLayout();

  const textures = new Map();
  const spritePool = [];
  let spritePoolIdx = 0;
  const gfxAA = new PIXI.Graphics();
  const gfxCrisp = new PIXI.Graphics();

  function drawCrispRect(x, y, w, h, color, filled) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    gfxCrisp.beginFill(color);
    if (filled) {
      gfxCrisp.drawRect(x, y, w, h);
    } else {
      gfxCrisp.drawRect(x, y, w, 1);
      gfxCrisp.drawRect(x, y + h - 1, w, 1);
      gfxCrisp.drawRect(x, y, 1, h);
      gfxCrisp.drawRect(x + w - 1, y, 1, h);
    }
    gfxCrisp.endFill();
  }

  function drawCrispLine(x0, y0, x1, y1, color) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    gfxCrisp.beginFill(color);
    while (true) {
      gfxCrisp.drawRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    gfxCrisp.endFill();
  }

  function drawCrispCircle(cx, cy, r, color, filled) {
    cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
    let x = r, y = 0, err = 1 - r;
    gfxCrisp.beginFill(color);
    while (x >= y) {
      if (filled) {
        gfxCrisp.drawRect(cx - x, cy + y, x * 2 + 1, 1);
        gfxCrisp.drawRect(cx - x, cy - y, x * 2 + 1, 1);
        gfxCrisp.drawRect(cx - y, cy + x, y * 2 + 1, 1);
        gfxCrisp.drawRect(cx - y, cy - x, y * 2 + 1, 1);
      } else {
        gfxCrisp.drawRect(cx + x, cy + y, 1, 1); gfxCrisp.drawRect(cx - x, cy + y, 1, 1);
        gfxCrisp.drawRect(cx + x, cy - y, 1, 1); gfxCrisp.drawRect(cx - x, cy - y, 1, 1);
        gfxCrisp.drawRect(cx + y, cy + x, 1, 1); gfxCrisp.drawRect(cx - y, cy + x, 1, 1);
        gfxCrisp.drawRect(cx + y, cy - x, 1, 1); gfxCrisp.drawRect(cx - y, cy - x, 1, 1);
      }
      y++;
      if (err < 0) err += 2 * y + 1;
      else { x--; err += 2 * (y - x + 1); }
    }
    gfxCrisp.endFill();
  }

  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);

  function registerGlobal(name, fn) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setglobal(L, to_luastring(name));
  }

  registerGlobal('set_resolution', (L) => {
    const w = lua.lua_isnil(L, 1) ? null : lua.lua_tonumber(L, 1);
    const h = lua.lua_isnil(L, 2) ? null : lua.lua_tonumber(L, 2);
    viewState.customRes = (w !== null && h !== null);
    if (viewState.customRes) { viewState.width = w; viewState.height = h; }
    applyCanvasLayout();
    return 0;
  });

  registerGlobal('set_scale_mode', (L) => {
    viewState.scaleMode = to_jsstring(lua.lua_tostring(L, 1));
    applyCanvasLayout();
    return 0;
  });

  registerGlobal('set_canvas_filter', (L) => {
    viewState.canvasFilter = to_jsstring(lua.lua_tostring(L, 1));
    applyCanvasLayout();
    return 0;
  });

  registerGlobal('width', (L) => { lua.lua_pushnumber(L, viewState.width); return 1; });
  registerGlobal('height', (L) => { lua.lua_pushnumber(L, viewState.height); return 1; });

  const pendingLoads = [];
  registerGlobal('load_spr', (L) => {
    const id = to_jsstring(lua.lua_tostring(L, 1));
    const path = to_jsstring(lua.lua_tostring(L, 2));
    const filter = lua.lua_gettop(L) >= 3 ? to_jsstring(lua.lua_tostring(L, 3)) : 'bilinear';
    const isRemote = path.startsWith('http://') || path.startsWith('https://');
    const url = isRemote ? path : `${path}?t=${Date.now()}`;

    const p = PIXI.Assets.load(url).then((tex) => {
      tex.baseTexture.scaleMode = filter === 'nearest'
        ? PIXI.SCALE_MODES.NEAREST
        : PIXI.SCALE_MODES.LINEAR;
      textures.set(id, tex);
    });
    pendingLoads.push(p);
    return 0;
  });

  registerGlobal('spr', (L) => {
    const id = to_jsstring(lua.lua_tostring(L, 1));
    const x = lua.lua_tonumber(L, 2);
    const y = lua.lua_tonumber(L, 3);
    const sx = lua.lua_gettop(L) >= 4 ? lua.lua_tonumber(L, 4) : 1;
    const sy = lua.lua_gettop(L) >= 5 ? lua.lua_tonumber(L, 5) : 1;
    const rot = lua.lua_gettop(L) >= 6 ? lua.lua_tonumber(L, 6) : 0;
    const filter = lua.lua_gettop(L) >= 7 && !lua.lua_isnil(L, 7)
      ? to_jsstring(lua.lua_tostring(L, 7)) : null;

    const tex = textures.get(id);
    if (!tex) return 0;

    if (filter) {
      const targetMode = filter === 'nearest' ? PIXI.SCALE_MODES.NEAREST : PIXI.SCALE_MODES.LINEAR;
      if (tex.baseTexture.scaleMode !== targetMode) {
        tex.baseTexture.scaleMode = targetMode;
        tex.baseTexture.update();
      }
    }

    let sprite = spritePool[spritePoolIdx++];
    if (!sprite) {
      sprite = new PIXI.Sprite(tex);
      sprite.anchor.set(0.5);
      spritePool.push(sprite);
    } else {
      sprite.texture = tex;
    }

    sprite.position.set(x, y);
    sprite.scale.set(sx, sy);
    sprite.rotation = rot;
    app.stage.addChild(sprite);
    return 0;
  });

  registerGlobal('cls', (L) => {
    const color = lua.lua_gettop(L) >= 1 ? lua.lua_tonumber(L, 1) : 0x1a1b26;
    app.renderer.background.color = color;
    app.stage.removeChildren();
    gfxAA.clear();
    gfxCrisp.clear();
    spritePoolIdx = 0;
    app.stage.addChild(gfxCrisp);
    app.stage.addChild(gfxAA);
    return 0;
  });

  registerGlobal('rect', (L) => {
    const x = lua.lua_tonumber(L, 1), y = lua.lua_tonumber(L, 2);
    const w = lua.lua_tonumber(L, 3), h = lua.lua_tonumber(L, 4);
    const color = lua.lua_gettop(L) >= 5 ? lua.lua_tonumber(L, 5) : 0xffffff;
    const aa = lua.lua_gettop(L) >= 6 ? lua.lua_toboolean(L, 6) : true;
    const lw = lua.lua_gettop(L) >= 7 ? lua.lua_tonumber(L, 7) : 1;
    if (aa) { gfxAA.lineStyle(lw, color); gfxAA.drawRect(x, y, w, h); }
    else drawCrispRect(x, y, w, h, color, false);
    return 0;
  });

  registerGlobal('rectfill', (L) => {
    const x = lua.lua_tonumber(L, 1), y = lua.lua_tonumber(L, 2);
    const w = lua.lua_tonumber(L, 3), h = lua.lua_tonumber(L, 4);
    const color = lua.lua_gettop(L) >= 5 ? lua.lua_tonumber(L, 5) : 0xffffff;
    const aa = lua.lua_gettop(L) >= 6 ? lua.lua_toboolean(L, 6) : true;
    if (aa) { gfxAA.lineStyle(0); gfxAA.beginFill(color); gfxAA.drawRect(x, y, w, h); gfxAA.endFill(); }
    else drawCrispRect(x, y, w, h, color, true);
    return 0;
  });

  registerGlobal('circ', (L) => {
    const x = lua.lua_tonumber(L, 1), y = lua.lua_tonumber(L, 2), r = lua.lua_tonumber(L, 3);
    const color = lua.lua_gettop(L) >= 4 ? lua.lua_tonumber(L, 4) : 0xffffff;
    const aa = lua.lua_gettop(L) >= 5 ? lua.lua_toboolean(L, 5) : true;
    const lw = lua.lua_gettop(L) >= 6 ? lua.lua_tonumber(L, 6) : 1;
    if (aa) { gfxAA.lineStyle(lw, color); gfxAA.drawCircle(x, y, r); }
    else drawCrispCircle(x, y, r, color, false);
    return 0;
  });

  registerGlobal('circfill', (L) => {
    const x = lua.lua_tonumber(L, 1), y = lua.lua_tonumber(L, 2), r = lua.lua_tonumber(L, 3);
    const color = lua.lua_gettop(L) >= 4 ? lua.lua_tonumber(L, 4) : 0xffffff;
    const aa = lua.lua_gettop(L) >= 5 ? lua.lua_toboolean(L, 5) : true;
    if (aa) { gfxAA.lineStyle(0); gfxAA.beginFill(color); gfxAA.drawCircle(x, y, r); gfxAA.endFill(); }
    else drawCrispCircle(x, y, r, color, true);
    return 0;
  });

  registerGlobal('line', (L) => {
    const x1 = lua.lua_tonumber(L, 1), y1 = lua.lua_tonumber(L, 2);
    const x2 = lua.lua_tonumber(L, 3), y2 = lua.lua_tonumber(L, 4);
    const color = lua.lua_gettop(L) >= 5 ? lua.lua_tonumber(L, 5) : 0xffffff;
    const aa = lua.lua_gettop(L) >= 6 ? lua.lua_toboolean(L, 6) : true;
    const lw = lua.lua_gettop(L) >= 7 ? lua.lua_tonumber(L, 7) : 1;
    if (aa) { gfxAA.lineStyle(lw, color); gfxAA.moveTo(x1, y1); gfxAA.lineTo(x2, y2); }
    else drawCrispLine(x1, y1, x2, y2, color);
    return 0;
  });

  registerGlobal('btn', (L) => {
    const raw = to_jsstring(lua.lua_tostring(L, 1)).toLowerCase();
    const mapped = keyAliases[raw] || raw;
    lua.lua_pushboolean(L, activeInputs.has(mapped) || activeInputs.has(raw));
    return 1;
  });

  registerGlobal('mouse_x', (L) => { lua.lua_pushnumber(L, mouse.x); return 1; });
  registerGlobal('mouse_y', (L) => { lua.lua_pushnumber(L, mouse.y); return 1; });

  const luaFiles = await collectLuaFiles('main.lua');

  for (const [path, code] of luaFiles.entries()) {
    if (path === 'main.lua') continue;
    const modName = path.replace(/\.lua$/, '').replace(/\//g, '.');
    lauxlib.luaL_loadbuffer(L, to_luastring(code), code.length, to_luastring('@' + path));
    lua.lua_getglobal(L, to_luastring('package'));
    lua.lua_getfield(L, -1, to_luastring('preload'));
    lua.lua_pushvalue(L, -3);
    lua.lua_setfield(L, -2, to_luastring(modName));
    lua.lua_pop(L, 3);
  }

  const mainCode = luaFiles.get('main.lua');
  if (lauxlib.luaL_dostring(L, to_luastring(mainCode)) !== lua.LUA_OK) {
    showError('Lua Syntax/Load Error:\n' + to_jsstring(lua.lua_tostring(L, -1)));
    return;
  }

  function callLuaHook(name, arg) {
    lua.lua_getglobal(L, to_luastring(name));
    if (lua.lua_isfunction(L, -1)) {
      let nargs = 0;
      if (arg !== undefined) { lua.lua_pushnumber(L, arg); nargs = 1; }
      if (lua.lua_pcall(L, nargs, 0, 0) !== lua.LUA_OK) {
        showError(`Lua ${name}() Error:\n` + to_jsstring(lua.lua_tostring(L, -1)));
        app.ticker.stop();
      }
    } else {
      lua.lua_pop(L, 1);
    }
  }

  callLuaHook('_init');
  await Promise.all(pendingLoads);

  app.ticker.add((delta) => {
    callLuaHook('_update', delta);
    callLuaHook('_draw');
  });
}

startGame().catch((err) => showError(err?.stack || String(err)));