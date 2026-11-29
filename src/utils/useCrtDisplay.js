import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  computeSurfaceFallback,
  isCropActive,
  OFFSET_LIMIT,
} from "./crtDisplay";
import {
  getCrtDisplay,
  getCrtSnapshot,
  previewUiOffset,
  setUiOffset,
  subscribeCrtDisplay,
} from "./crtDisplayStore";

// { settings, editing }, re-renders on any change
export function useCrtDisplay() {
  return useSyncExternalStore(subscribeCrtDisplay, getCrtSnapshot);
}

// Wires the persisted crop/zoom/pan to the player <webview>.
// 1. Preferred: the main process styles the <video> inside every embed frame
//    (see src/ipc/playerCrop.js), so the embed's own controls stay untouched.
// 2. Fallback: if no <video> is reachable (canvas players, closed shadow DOM),
//    the whole <webview> surface is scaled inside the clipping player wrapper.
export function usePlayerDisplay({ webviewRef, wrapRef, enabled }) {
  const { settings } = useCrtDisplay();
  const { fit, zoom, panX, panY } = settings;
  const active = isCropActive(settings);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    window.electron?.setPlayerCrop?.({ fit, zoom, panX, panY });
  }, [enabled, fit, zoom, panX, panY]);

  useEffect(() => {
    setFallback(false);
    if (!enabled || !active || !window.electron?.getPlayerCropCount) return;
    let alive = true;
    let misses = 0;
    const tick = async () => {
      const n = await window.electron.getPlayerCropCount().catch(() => null);
      if (!alive || typeof n !== "number") return;
      // Embeds create their <video> late, so require two empty checks in a row
      misses = n > 0 ? 0 : misses + 1;
      setFallback(misses >= 2);
    };
    const timer = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [enabled, active, fit, zoom, panX, panY]);

  // The <webview> element is re-created when the UA mode changes, so track it
  const webviewEl = webviewRef.current;
  useEffect(() => {
    const wv = webviewEl;
    const wrap = wrapRef.current;
    if (!fallback || !wv || !wrap) return;
    const apply = () => {
      const f = computeSurfaceFallback(wrap.clientWidth / wrap.clientHeight, {
        fit,
        zoom,
        panX,
        panY,
      });
      wv.style.transformOrigin = `${f.originX}% ${f.originY}%`;
      wv.style.transform = f.scale !== 1 ? `scale(${f.scale})` : "";
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      wv.style.transform = "";
      wv.style.transformOrigin = "";
    };
  }, [fallback, webviewEl, wrapRef, fit, zoom, panX, panY]);

  return { settings, fallback, aspectClass: settings.aspect === "4:3" ? " player-wrap--ar43" : "" };
}

// Drag-to-move for an overlay element. Offsets are whole CSS pixels added to
// the element's default position (+x right, +y down). Dragging only works
// while "Move UI" mode is on, and the element is kept inside its container.
export function useMovableSlot(id) {
  const { editing } = useCrtDisplay();
  const drag = useRef(null);

  const props = (baseClass = "") => ({
    "data-ui-slot": id,
    className: `${baseClass}${editing ? " crt-movable" : ""}`.trim(),
    onClickCapture: (e) => {
      if (getCrtSnapshot().editing) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onPointerDown: (e) => {
      if (!getCrtSnapshot().editing || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget;
      const cur = getCrtDisplay().ui[id];
      const r = el.getBoundingClientRect();
      const p = (el.offsetParent || document.body).getBoundingClientRect();
      drag.current = {
        sx: e.clientX,
        sy: e.clientY,
        ox: cur.x,
        oy: cur.y,
        x: cur.x,
        y: cur.y,
        minDx: p.left - r.left,
        maxDx: p.right - r.right,
        minDy: p.top - r.top,
        maxDy: p.bottom - r.bottom,
      };
      el.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      const dx = clamp(Math.round(e.clientX - d.sx), d.minDx, d.maxDx);
      const dy = clamp(Math.round(e.clientY - d.sy), d.minDy, d.maxDy);
      d.x = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, d.ox + dx));
      d.y = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, d.oy + dy));
      previewUiOffset(id, d.x, d.y);
    },
    onPointerUp: (e) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      setUiOffset(id, d.x, d.y);
    },
    onPointerCancel: () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      previewUiOffset(id, d.ox, d.oy);
    },
  });

  return { editing, props };
}
