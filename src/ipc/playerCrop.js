// ── Player crop / pan (CRT 4:3 support) ──────────────────────────────────────
// Streaming embeds live inside a <webview> and often nest their <video> in
// cross-origin iframes, so the renderer can't touch it. The main process can:
// it runs a small script in every frame of the guest that styles the <video>
// (object-fit + object-position + transform-origin/scale). Only the video
// element is changed, the embed's own controls stay untouched and unscaled.
//
// Pan is expressed through object-position AND transform-origin (same %),
// which keeps the scaled box covering the player area at every pan value, so
// no empty bars ever appear and no pixel translations are needed.

const DEFAULT_CROP = Object.freeze({
  active: false,
  fit: "contain",
  zoom: 1,
  panX: 0,
  panY: 0,
});

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function normalizeCrop(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const fit = r.fit === "cover" ? "cover" : "contain";
  const zoom = Math.round(clamp(num(r.zoom, 1), 1, 3) * 100) / 100;
  const panX = Math.round(clamp(num(r.panX, 0), -100, 100));
  const panY = Math.round(clamp(num(r.panY, 0), -100, 100));
  const active = fit !== "contain" || zoom !== 1 || panX !== 0 || panY !== 0;
  return { active, fit, zoom, panX, panY };
}

// Pure geometry, also embedded verbatim into the guest script via toString().
// box: laid-out size of the <video> element, src: intrinsic video size.
// Returns the values for the CSS custom properties used by the guest style.
function computeVideoCrop(box, src, cfg) {
  const scaleFor = (fit) =>
    fit === "cover"
      ? Math.max(box.w / src.w, box.h / src.h)
      : Math.min(box.w / src.w, box.h / src.h);
  const s = scaleFor(cfg.fit);
  const contentW = src.w * s;
  const contentH = src.h * s;
  // An axis is only pannable if the zoomed picture overflows the box on it
  const pos = (pan, content, boxSize) =>
    content * cfg.zoom > boxSize + 0.5 ? 50 + pan / 2 : 50;
  return {
    fit: cfg.fit,
    zoom: cfg.zoom,
    ox: pos(cfg.panX, contentW, box.w),
    oy: pos(cfg.panY, contentH, box.h),
  };
}

// Script executed in every frame. Idempotent: calling it again just updates
// the config. With cfg.active === false it restores everything it touched.
function buildGuestScript(cfg) {
  return `(() => {
  const computeVideoCrop = ${computeVideoCrop.toString()};
  const cfg = ${JSON.stringify(cfg)};
  const ATTR = 'data-sb-crt';
  const CLIP = 'data-sb-crt-clip';
  const STYLE_ID = '__sb_crt_style';
  const S = window.__sbCrt || (window.__sbCrt = { cfg, observed: new WeakSet(), timer: 0 });
  S.cfg = cfg;

  const collect = (root, out) => {
    for (const v of root.querySelectorAll('video')) out.push(v);
    // Players such as Vidstack/Plyr keep the <video> in an open shadow root
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) collect(el.shadowRoot, out);
    }
    return out;
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      'video[' + ATTR + ']{object-fit:var(--sb-fit,contain) !important;' +
      'object-position:var(--sb-ox,50%) var(--sb-oy,50%) !important;' +
      'transform-origin:var(--sb-ox,50%) var(--sb-oy,50%) !important;' +
      'transform:scale(var(--sb-z,1)) !important;}';
    (document.head || document.documentElement).appendChild(st);
  };

  const style = (v) => {
    const c = S.cfg;
    if (!c.active) return;
    const bw = v.clientWidth, bh = v.clientHeight;
    const vw = v.videoWidth, vh = v.videoHeight;
    let r = { fit: c.fit, zoom: c.zoom, ox: 50, oy: 50 };
    if (bw && bh && vw && vh) {
      r = computeVideoCrop({ w: bw, h: bh }, { w: vw, h: vh }, c);
    }
    v.style.setProperty('--sb-fit', r.fit);
    v.style.setProperty('--sb-z', String(r.zoom));
    v.style.setProperty('--sb-ox', r.ox + '%');
    v.style.setProperty('--sb-oy', r.oy + '%');
    v.setAttribute(ATTR, '1');
    const p = v.parentElement;
    if (p && !p.hasAttribute(CLIP)) {
      p.setAttribute(CLIP, p.style.overflow || '');
      p.style.overflow = 'hidden';
    }
    if (!S.observed.has(v)) {
      S.observed.add(v);
      const again = () => style(v);
      v.addEventListener('loadedmetadata', again);
      v.addEventListener('resize', again);
      if (window.ResizeObserver) new ResizeObserver(again).observe(v);
    }
  };

  const restore = () => {
    for (const v of document.querySelectorAll('video[' + ATTR + ']')) {
      v.removeAttribute(ATTR);
      for (const k of ['--sb-fit', '--sb-z', '--sb-ox', '--sb-oy']) v.style.removeProperty(k);
    }
    for (const p of document.querySelectorAll('[' + CLIP + ']')) {
      p.style.overflow = p.getAttribute(CLIP);
      p.removeAttribute(CLIP);
    }
  };

  const run = () => {
    if (!S.cfg.active) { restore(); return 0; }
    ensureStyle();
    const vids = collect(document, []);
    vids.forEach(style);
    return vids.length;
  };

  if (!S.mo && window.MutationObserver) {
    // Videos are often added late; re-scan (throttled) when the DOM changes
    S.mo = new MutationObserver(() => {
      if (!S.cfg.active || S.timer) return;
      S.timer = setTimeout(() => { S.timer = 0; run(); }, 400);
    });
    S.mo.observe(document.documentElement, { childList: true, subtree: true });
  }
  return run();
})()`;
}

let currentCrop = DEFAULT_CROP;
const attached = new Set();

async function applyToWebContents(wc) {
  if (!wc || wc.isDestroyed()) return 0;
  const script = buildGuestScript(currentCrop);
  let frames = [];
  try {
    frames = wc.mainFrame?.framesInSubtree ?? [];
  } catch {
    // Main frame already disposed (navigation / teardown)
    return 0;
  }
  let total = 0;
  for (const frame of frames) {
    try {
      const n = await frame.executeJavaScript(script);
      if (typeof n === "number") total += n;
    } catch {
      // Frame navigated away / detached mid-call
    }
  }
  return total;
}

async function applyToAll() {
  let total = 0;
  for (const wc of [...attached]) total += await applyToWebContents(wc);
  return total;
}

// Called for every player <webview> guest: keeps the crop applied across
// navigations and late-loading iframes without any renderer round-trips.
function attach(wc) {
  attached.add(wc);
  const reapply = () => {
    if (currentCrop.active) applyToWebContents(wc);
  };
  wc.on("dom-ready", reapply);
  wc.on("did-frame-finish-load", reapply);
  wc.once("destroyed", () => attached.delete(wc));
}

function register() {
  // Required lazily so the pure helpers above can be unit-tested without Electron
  const { ipcMain } = require("electron");
  ipcMain.handle("player-crop:set", async (_, raw) => {
    currentCrop = normalizeCrop(raw);
    return applyToAll();
  });
  // Number of <video> elements currently cropped (0 = nothing reachable)
  ipcMain.handle("player-crop:count", async () =>
    currentCrop.active ? applyToAll() : 0,
  );
}

module.exports = {
  register,
  attach,
  // exported for tests
  normalizeCrop,
  computeVideoCrop,
  buildGuestScript,
  DEFAULT_CROP,
};
