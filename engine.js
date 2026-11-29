import { LuaFactory } from 'wasmoon';
import * as PIXI from 'pixi.js';

async function boot() {
  // --- Canvas & Scaling State ---
  const viewState = {
    customRes: false,
    width: window.innerWidth,
    height: window.innerHeight,
    scaleMode: 'fit',        // 'fit' | 'fill' | 'stretch' | 'original'
    canvasFilter: 'bilinear' // 'bilinear' | 'nearest'
  };

  const app = new PIXI.Application();
  await app.init({
    width: viewState.width,
    height: viewState.height,
    backgroundColor: 0x1a1b26,
    antialias: true,
    resolution: 1
  });
  document.body.appendChild(app.canvas);

  function applyCanvasLayout() {
    const winW = window.innerWidth;
    const winH = window.innerHeight;

    if (!viewState.customRes) {
      viewState.width = winW;
      viewState.height = winH;
    }

    if (app.renderer.width !== viewState.width || app.renderer.height !== viewState.height) {
      app.renderer.resize(viewState.width, viewState.height);
    }

    const canvas = app.canvas;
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
  applyCanvasLayout();

  // --- Input Handling (Keyboard + Mouse mapped to virtual canvas coords) ---
  const activeInputs = new Set();
  const mouse = { x: 0, y: 0 };

  const keyAliases = {
    left: 'arrowleft',
    right: 'arrowright',
    up: 'arrowup',
    down: 'arrowdown',
    space: 'space',
    enter: 'enter',
    esc: 'escape',
    shift: 'shiftleft',
    ctrl: 'controlleft',
    z: 'keyz',
    x: 'keyx',
    c: 'keyc'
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
    const rect = app.canvas.getBoundingClientRect();
    const scaleX = viewState.width / rect.width;
    const scaleY = viewState.height / rect.height;
    mouse.x = (e.clientX - rect.left) * scaleX;
    mouse.y = (e.clientY - rect.top) * scaleY;
  });

  // --- Textures & Object Pools ---
  const textures = new Map();
  const spritePool = [];
  let spritePoolIdx = 0;

  const gfxAA = new PIXI.Graphics();
  const gfxCrisp = new PIXI.Graphics();

  // Crisp non-AA pixel-accurate drawing helpers
  function drawCrispRect(x, y, w, h, color, filled) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (filled) {
      gfxCrisp.rect(x, y, w, h).fill(color);
    } else {
      gfxCrisp.rect(x, y, w, 1).fill(color);
      gfxCrisp.rect(x, y + h - 1, w, 1).fill(color);
      gfxCrisp.rect(x, y, 1, h).fill(color);
      gfxCrisp.rect(x + w - 1, y, 1, h).fill(color);
    }
  }

  function drawCrispLine(x0, y0, x1, y1, color) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
      gfxCrisp.rect(x0, y0, 1, 1).fill(color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function drawCrispCircle(cx, cy, r, color, filled) {
    cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
    let x = r, y = 0, err = 1 - r;
    while (x >= y) {
      if (filled) {
        gfxCrisp.rect(cx - x, cy + y, x * 2 + 1, 1).fill(color);
        gfxCrisp.rect(cx - x, cy - y, x * 2 + 1, 1).fill(color);
        gfxCrisp.rect(cx - y, cy + x, y * 2 + 1, 1).fill(color);
        gfxCrisp.rect(cx - y, cy - x, y * 2 + 1, 1).fill(color);
      } else {
        const pts = [
          [cx + x, cy + y], [cx - x, cy + y], [cx + x, cy - y], [cx - x, cy - y],
          [cx + y, cy + x], [cx - y, cy + x], [cx + y, cy - x], [cx - y, cy - x]
        ];
        for (const [px, py] of pts) gfxCrisp.rect(px, py, 1, 1).fill(color);
      }
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x + 1);
      }
    }
  }

  // --- Boot Wasmoon Lua VM ---
  const factory = new LuaFactory();
  const lua = await factory.createEngine();

  // --- Canvas & Display Globals ---
  lua.global.set('set_resolution', (w, h) => {
    if (w == null || h == null) {
      viewState.customRes = false;
    } else {
      viewState.customRes = true;
      viewState.width = w;
      viewState.height = h;
    }
    applyCanvasLayout();
  });

  lua.global.set('set_scale_mode', (mode) => {
    viewState.scaleMode = mode; // 'fit' | 'fill' | 'stretch' | 'original'
    applyCanvasLayout();
  });

  lua.global.set('set_canvas_filter', (filter) => {
    viewState.canvasFilter = filter; // 'bilinear' | 'nearest'
    applyCanvasLayout();
  });

  lua.global.set('width', () => viewState.width);
  lua.global.set('height', () => viewState.height);

  // --- Asset Loading & Sprite Drawing ---
  const pendingLoads = [];

  lua.global.set('load_spr', (id, url, filter = 'bilinear') => {
    const isRemote = url.startsWith('http://') || url.startsWith('https://');
    const fetchUrl = isRemote ? url : `${url}?t=${Date.now()}`;

    const p = PIXI.Assets.load(fetchUrl).then((tex) => {
      tex.source.scaleMode = filter === 'nearest' ? 'nearest' : 'linear';
      textures.set(id, tex);
    });
    pendingLoads.push(p);
  });

  lua.global.set('spr', (id, x, y, sx = 1, sy = 1, rot = 0, filter = null) => {
    const tex = textures.get(id);
    if (!tex) return;

    if (filter) {
      const targetMode = filter === 'nearest' ? 'nearest' : 'linear';
      if (tex.source.scaleMode !== targetMode) {
        tex.source.scaleMode = targetMode;
        tex.source.update();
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
  });

  // --- Screen Clear & Vector Shape Primitives ---
  lua.global.set('cls', (color = 0x1a1b26) => {
    app.renderer.background.color = color;
    app.stage.removeChildren();
    gfxAA.clear();
    gfxCrisp.clear();
    spritePoolIdx = 0;
    app.stage.addChild(gfxCrisp);
    app.stage.addChild(gfxAA);
  });

  lua.global.set('rect', (x, y, w, h, color = 0xffffff, aa = true, lineWidth = 1) => {
    if (aa) {
      gfxAA.rect(x, y, w, h).stroke({ color, width: lineWidth });
    } else {
      drawCrispRect(x, y, w, h, color, false);
    }
  });

  lua.global.set('rectfill', (x, y, w, h, color = 0xffffff, aa = true) => {
    if (aa) {
      gfxAA.rect(x, y, w, h).fill(color);
    } else {
      drawCrispRect(x, y, w, h, color, true);
    }
  });

  lua.global.set('circ', (x, y, r, color = 0xffffff, aa = true, lineWidth = 1) => {
    if (aa) {
      gfxAA.circle(x, y, r).stroke({ color, width: lineWidth });
    } else {
      drawCrispCircle(x, y, r, color, false);
    }
  });

  lua.global.set('circfill', (x, y, r, color = 0xffffff, aa = true) => {
    if (aa) {
      gfxAA.circle(x, y, r).fill(color);
    } else {
      drawCrispCircle(x, y, r, color, true);
    }
  });

  lua.global.set('line', (x1, y1, x2, y2, color = 0xffffff, aa = true, lineWidth = 1) => {
    if (aa) {
      gfxAA.moveTo(x1, y1).lineTo(x2, y2).stroke({ color, width: lineWidth });
    } else {
      drawCrispLine(x1, y1, x2, y2, color);
    }
  });

  // --- Input Globals ---
  lua.global.set('btn', (keyName) => {
    if (!keyName) return false;
    const normalized = String(keyName).toLowerCase();
    const mapped = keyAliases[normalized] || normalized;
    return activeInputs.has(mapped) || activeInputs.has(normalized);
  });

  lua.global.set('mouse_x', () => mouse.x);
  lua.global.set('mouse_y', () => mouse.y);

  // --- Automatic Lua File Loader & `require()` Hook (with cache-busting) ---
  async function preloadLuaTree(entryPath, visited = new Set()) {
    const cleanPath = entryPath.replace(/^\.\//, '');
    if (visited.has(cleanPath)) return;
    visited.add(cleanPath);

    const res = await fetch(`${cleanPath}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Failed to load Lua file: ${cleanPath}`);
    const code = await res.text();

    const reqRegex = /require\s*\(?\s*["']([^"']+)["']\s*\)?/g;
    let match;
    while ((match = reqRegex.exec(code)) !== null) {
      const modPath = match[1].replace(/\./g, '/') + '.lua';
      await preloadLuaTree(modPath, visited);
    }

    await factory.mountFile(cleanPath, code);
  }

  await preloadLuaTree('main.lua');
  await lua.doFile('main.lua');

  const init = lua.global.get('_init');
  const update = lua.global.get('_update');
  const draw = lua.global.get('_draw');

  if (init) init();
  await Promise.all(pendingLoads);

  app.ticker.add((ticker) => {
    if (update) update(ticker.deltaTime);
    if (draw) draw();
  });
}

boot().catch(console.error);