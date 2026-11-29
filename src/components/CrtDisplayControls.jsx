import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ASPECTS,
  FITS,
  OFFSET_LIMIT,
  OVERSCAN_MAX,
  OVERSCAN_PRESETS,
  PAN_LIMIT,
  UI_SLOTS,
  ZOOM_MAX,
  ZOOM_MIN,
  overscanFromPercent,
} from "../utils/crtDisplay";
import {
  resetOverscan,
  resetUiPositions,
  resetVideoCrop,
  setLayoutEditing,
  setOverscan,
  setUiOffset,
  updateCrtDisplay,
} from "../utils/crtDisplayStore";
import { useCrtDisplay, useMovableSlot } from "../utils/useCrtDisplay";
import { DisplayIcon } from "./Icons";

function Segmented({ value, options, onChange }) {
  return (
    <div className="crt-seg">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className={value === o.id ? "btn btn-primary" : "btn btn-ghost"}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, step = 1, suffix = "", onChange }) {
  return (
    <label className="crt-row">
      <span className="crt-row__label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="crt-row__value">
        {value}
        {suffix}
      </span>
    </label>
  );
}

function NumberField({ label, value, min, max, onChange }) {
  return (
    <label className="crt-num">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(Math.round(Number(e.target.value)))}
      />
    </label>
  );
}

function Check({ checked, onChange, children }) {
  return (
    <label className="crt-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

function SectionTitle({ children }) {
  return <div className="crt-title">{children}</div>;
}

// variant "player": compact popover (picture, safe-area presets, move UI)
// variant "settings": everything, including numeric margins / positions
export function CrtDisplayControls({ variant = "settings", fallback = false }) {
  const { t } = useTranslation();
  const { settings: s, editing } = useCrtDisplay();
  const full = variant === "settings";
  const [dpr1, setDpr1] = useState(null);

  useEffect(() => {
    if (!full) return;
    window.electron?.getDisplayPrefs?.().then((p) => setDpr1(!!p?.forceDeviceScale1));
  }, [full]);

  const applyPreset = (pct) =>
    setOverscan(overscanFromPercent(pct, window.innerWidth, window.innerHeight));
  const presetActive = (pct) => {
    const p = overscanFromPercent(pct, window.innerWidth, window.innerHeight);
    return (
      p.top === s.overscan.top &&
      p.right === s.overscan.right &&
      p.bottom === s.overscan.bottom &&
      p.left === s.overscan.left
    );
  };

  const setForceDpr = async (value) => {
    setDpr1(value);
    await window.electron?.setDisplayPrefs?.({ forceDeviceScale1: value });
  };

  return (
    <div className={`crt-controls crt-controls--${variant}`}>
      <SectionTitle>{t("crt.pictureTitle")}</SectionTitle>
      <div className="crt-row">
        <span className="crt-row__label">{t("crt.aspectLabel")}</span>
        <Segmented
          value={s.aspect}
          options={ASPECTS.map((id) => ({
            id,
            label: id === "auto" ? t("crt.aspectAuto") : t("crt.aspect43"),
          }))}
          onChange={(aspect) => updateCrtDisplay({ aspect })}
        />
      </div>
      <div className="crt-row">
        <span className="crt-row__label">{t("crt.fitLabel")}</span>
        <Segmented
          value={s.fit}
          options={FITS.map((id) => ({
            id,
            label: id === "contain" ? t("crt.fitContain") : t("crt.fitCover"),
          }))}
          onChange={(fit) => updateCrtDisplay({ fit })}
        />
      </div>
      <Slider
        label={t("crt.zoom")}
        value={s.zoom}
        min={ZOOM_MIN}
        max={ZOOM_MAX}
        step={0.05}
        suffix="×"
        onChange={(zoom) => updateCrtDisplay({ zoom })}
      />
      <Slider
        label={t("crt.panX")}
        value={s.panX}
        min={-PAN_LIMIT}
        max={PAN_LIMIT}
        onChange={(panX) => updateCrtDisplay({ panX })}
      />
      <Slider
        label={t("crt.panY")}
        value={s.panY}
        min={-PAN_LIMIT}
        max={PAN_LIMIT}
        onChange={(panY) => updateCrtDisplay({ panY })}
      />
      {fallback && <div className="crt-note">{t("crt.fallbackNote")}</div>}
      <div className="crt-actions">
        <button type="button" className="btn btn-ghost" onClick={resetVideoCrop}>
          {t("crt.resetPicture")}
        </button>
      </div>

      <SectionTitle>{t("crt.overscanTitle")}</SectionTitle>
      {full && <div className="crt-note">{t("crt.overscanHint")}</div>}
      <div className="crt-seg crt-seg--wrap">
        {OVERSCAN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={presetActive(p.pct) ? "btn btn-primary" : "btn btn-ghost"}
            onClick={() => applyPreset(p.pct)}
          >
            {t(`crt.preset.${p.id}`)}
          </button>
        ))}
      </div>
      {full && (
        <div className="crt-grid">
          {["top", "right", "bottom", "left"].map((side) => (
            <NumberField
              key={side}
              label={t(`crt.side.${side}`)}
              value={s.overscan[side]}
              min={0}
              max={OVERSCAN_MAX}
              onChange={(v) => setOverscan({ [side]: v })}
            />
          ))}
        </div>
      )}
      <Check
        checked={s.safeVideo}
        onChange={(safeVideo) => updateCrtDisplay({ safeVideo })}
      >
        {t("crt.safeVideo")}
      </Check>
      {full && (
        <div className="crt-actions">
          <button type="button" className="btn btn-ghost" onClick={resetOverscan}>
            {t("crt.resetOverscan")}
          </button>
        </div>
      )}

      <SectionTitle>{t("crt.layoutTitle")}</SectionTitle>
      {full ? (
        <>
          <div className="crt-note">{t("crt.layoutHint")}</div>
          {UI_SLOTS.map((id) => (
            <div className="crt-grid crt-grid--slot" key={id}>
              <span className="crt-row__label">{t(`crt.slot.${id}`)}</span>
              <NumberField
                label="X"
                value={s.ui[id].x}
                min={-OFFSET_LIMIT}
                max={OFFSET_LIMIT}
                onChange={(x) => setUiOffset(id, x, s.ui[id].y)}
              />
              <NumberField
                label="Y"
                value={s.ui[id].y}
                min={-OFFSET_LIMIT}
                max={OFFSET_LIMIT}
                onChange={(y) => setUiOffset(id, s.ui[id].x, y)}
              />
            </div>
          ))}
        </>
      ) : (
        <div className="crt-note">{t("crt.dragHint")}</div>
      )}
      <div className="crt-actions">
        {!full && (
          <button
            type="button"
            className={editing ? "btn btn-primary" : "btn btn-ghost"}
            onClick={() => setLayoutEditing(!editing)}
          >
            {editing ? t("crt.doneMoving") : t("crt.moveUi")}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={resetUiPositions}>
          {t("crt.resetLayout")}
        </button>
      </div>

      {full && (
        <>
          <SectionTitle>{t("crt.pixelTitle")}</SectionTitle>
          <div className="crt-note">{t("crt.zoomLocked")}</div>
          {dpr1 !== null && (
            <>
              <Check checked={dpr1} onChange={setForceDpr}>
                {t("crt.forceDpr1")}
              </Check>
              <div className="crt-note">{t("crt.forceDpr1Hint")}</div>
              <div className="crt-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => window.electron?.relaunchApp?.()}
                >
                  {t("crt.restartNow")}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// Settings page wrapper
export function CrtDisplaySection() {
  const { t } = useTranslation();
  return (
    <div style={{ marginBottom: 40 }}>
      <div
        style={{
          fontSize: 15,
          fontWeight: 600,
          color: "var(--text)",
          marginBottom: 14,
        }}
      >
        {t("crt.title")}
      </div>
      <CrtDisplayControls variant="settings" />
    </div>
  );
}

// In-player "Display" button + popover. Rendered inside `.player-wrap`.
export function PlayerDisplayControl({ fallback = false }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const slot = useMovableSlot("display");

  // Leaving the player must never leave the app stuck in "move UI" mode
  useEffect(() => () => setLayoutEditing(false), []);

  return (
    <>
      <div
        {...slot.props(
          `player-display-group${open ? " player-display-group--open" : ""}`,
        )}
      >
        <button
          type="button"
          className="player-overlay-btn player-display-btn"
          onClick={() => setOpen((v) => !v)}
          title={t("crt.playerButton")}
        >
          <DisplayIcon />
        </button>
      </div>
      {open && (
        <div className="crt-panel" onClick={(e) => e.stopPropagation()}>
          <CrtDisplayControls variant="player" fallback={fallback} />
        </div>
      )}
    </>
  );
}
