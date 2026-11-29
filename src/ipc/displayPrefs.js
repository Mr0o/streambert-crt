// ── Display prefs & zoom lock (CRT / pixel-aligned rendering) ────────────────
// - Locks every WebContents to a zoom factor of 1.0: no pinch / Ctrl+wheel /
//   Ctrl +/-/0 zoom, so the UI is always laid out at 1 CSS px = 1 device px
//   (at DPR 1).
// - Optional "1:1 device pixels" switch (force-device-scale-factor=1) that
//   overrides OS / display DPI scaling. It has to be set before the app is
//   ready, so the choice is kept in a small JSON file read at startup.

const { app, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

const prefsFile = () => path.join(app.getPath("userData"), "display-prefs.json");

const DEFAULT_PREFS = Object.freeze({ forceDeviceScale1: false });

function loadPrefs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(prefsFile(), "utf8"));
    return { forceDeviceScale1: parsed?.forceDeviceScale1 === true };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(prefs) {
  const next = { forceDeviceScale1: prefs?.forceDeviceScale1 === true };
  try {
    fs.writeFileSync(prefsFile(), JSON.stringify(next));
  } catch (e) {
    console.warn("[display] could not save prefs:", e.message);
  }
  return next;
}

// Must run before app "ready"
function applyStartupSwitches() {
  if (loadPrefs().forceDeviceScale1) {
    app.commandLine.appendSwitch("force-device-scale-factor", "1");
  }
}

const isZoomCombo = (input) =>
  (input.control || input.meta) &&
  ["+", "=", "-", "_", "0"].includes(input.key);

// Pins zoom to 100% and blocks the built-in zoom shortcuts / gestures.
function lockZoom(wc) {
  if (!wc || wc.isDestroyed()) return;
  const pin = () => {
    try {
      if (wc.isDestroyed()) return;
      // May return a promise that rejects while the frame is still being set up
      Promise.resolve(wc.setZoomFactor(1)).catch(() => {});
      Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {});
    } catch {}
  };
  pin();
  // Chromium restores a per-origin zoom level when a page commits
  wc.on("dom-ready", pin);
  wc.on("did-navigate", pin);
  wc.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && isZoomCombo(input)) event.preventDefault();
  });
}

function register() {
  ipcMain.handle("get-display-prefs", () => loadPrefs());
  ipcMain.handle("set-display-prefs", (_, prefs) => savePrefs(prefs));
  ipcMain.handle("relaunch-app", () => {
    app.relaunch();
    app.exit(0);
  });
}

module.exports = { register, applyStartupSwitches, lockZoom, loadPrefs };
