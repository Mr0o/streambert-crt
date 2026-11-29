// Run with: npm test  (node --test)
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import {
  DEFAULT_CRT_DISPLAY,
  computeStage,
  computeSurfaceFallback,
  isCropActive,
  normalizeCrtDisplay,
  overscanFromPercent,
} from "../src/utils/crtDisplay.js";

const require = createRequire(import.meta.url);
const { computeVideoCrop, normalizeCrop, buildGuestScript } = require(
  "../src/ipc/playerCrop.js",
);

test("normalize clamps, rounds and fills defaults", () => {
  const s = normalizeCrtDisplay({
    aspect: "21:9",
    zoom: 9,
    panX: 150.6,
    overscan: { top: 12.4, left: -5 },
    ui: { controls: { x: 10.6, y: "7" }, bogus: { x: 1, y: 1 } },
  });
  assert.equal(s.aspect, "auto");
  assert.equal(s.zoom, 3);
  assert.equal(s.panX, 100);
  assert.deepEqual(s.overscan, { top: 12, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(s.ui.controls, { x: 11, y: 7 });
  assert.equal(s.ui.bogus, undefined);
  assert.deepEqual(normalizeCrtDisplay(null), normalizeCrtDisplay(undefined));
  assert.equal(isCropActive(DEFAULT_CRT_DISPLAY), false);
});

test("overscan presets produce whole pixels", () => {
  const o = overscanFromPercent(3.5, 1366, 768);
  for (const v of Object.values(o)) assert.ok(Number.isInteger(v));
  assert.deepEqual(overscanFromPercent(0, 800, 600), {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  });
});

test("4:3 stage is centred on whole pixels inside the safe area", () => {
  const ov = { top: 20, right: 30, bottom: 20, left: 30 };
  const st = computeStage({ width: 1920, height: 1080 }, ov, {
    aspect: "4:3",
    safeVideo: true,
  });
  assert.equal(st.h, 1040);
  assert.equal(st.w, Math.round((1040 * 4) / 3));
  assert.equal(st.y, 20);
  for (const v of [st.x, st.y, st.w, st.h]) assert.ok(Number.isInteger(v));
  // Centred horizontally to within one pixel
  assert.ok(Math.abs(st.x - (1920 - st.x - st.w)) <= 1);
  assert.deepEqual(st.edge, { top: 0, left: 0, right: 0, bottom: 0 });
});

test("4:3 stage on a 4:3 screen is limited by width, not height", () => {
  const st = computeStage(
    { width: 640, height: 480 },
    { top: 0, right: 0, bottom: 0, left: 0 },
    { aspect: "4:3", safeVideo: true },
  );
  assert.deepEqual([st.x, st.y, st.w, st.h], [0, 0, 640, 480]);
});

test("safeVideo off bleeds into overscan and reports the edge to overlays", () => {
  const st = computeStage(
    { width: 640, height: 480 },
    { top: 24, right: 32, bottom: 24, left: 32 },
    { aspect: "auto", safeVideo: false },
  );
  assert.deepEqual([st.x, st.y, st.w, st.h], [0, 0, 640, 480]);
  assert.deepEqual(st.edge, { top: 24, left: 32, right: 32, bottom: 24 });
});

test("surface fallback scales 16:9 to a 4:3 box and pans via the origin", () => {
  const s = normalizeCrtDisplay({ fit: "cover", zoom: 1, panX: -100 });
  const f = computeSurfaceFallback(4 / 3, s);
  assert.ok(Math.abs(f.scale - 4 / 3) < 0.001);
  assert.equal(f.originX, 0);
  assert.equal(computeSurfaceFallback(16 / 9, DEFAULT_CRT_DISPLAY).scale, 1);
});

test("video crop: 16:9 source filling a 4:3 box via cover can pan", () => {
  const cfg = normalizeCrop({ fit: "cover", zoom: 1, panX: -100, panY: 50 });
  const r = computeVideoCrop({ w: 640, h: 480 }, { w: 1920, h: 1080 }, cfg);
  assert.equal(r.ox, 0); // horizontally cropped: left edge
  assert.equal(r.oy, 50); // vertically fits exactly: nothing to pan
});

test("video crop: contain without zoom has nothing to pan", () => {
  const cfg = normalizeCrop({ fit: "contain", zoom: 1, panX: 100 });
  const r = computeVideoCrop({ w: 640, h: 480 }, { w: 1920, h: 1080 }, cfg);
  assert.equal(r.ox, 50);
  assert.equal(r.oy, 50);
});

test("video crop: zoom makes both axes pannable", () => {
  const cfg = normalizeCrop({ fit: "cover", zoom: 2, panX: 100, panY: -100 });
  const r = computeVideoCrop({ w: 640, h: 480 }, { w: 1920, h: 1080 }, cfg);
  assert.equal(r.ox, 100);
  assert.equal(r.oy, 0);
});

test("guest script is valid JS and reports 0 videos when inactive", () => {
  const script = buildGuestScript(normalizeCrop({}));
  const ctx = {
    document: { querySelectorAll: () => [], getElementById: () => null },
  };
  ctx.window = ctx;
  assert.equal(vm.runInNewContext(script, ctx), 0);
});
