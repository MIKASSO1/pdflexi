import { useEffect, useState } from "react";
import { SLOW_DEVICE_MESSAGE, WEAK_DEVICE_MESSAGE, deviceTierOf } from "../../core/router/lexiRouter";
import type { DeviceTier } from "../../core/router/lexiRouter";
import { setRouteContext } from "../../core/router/routeContext";
import { ownerTestStatus } from "../../core/engines/proEngine";

// Both modes are always on screen: one is selected, the other is one tap away.
// The picker never starts work itself — it hands the chosen mode to the router,
// which decides whether that mode may run the request at all.
export type ChatMode = "server" | "local";

export type ChatModeSelectProps = {
  isSun: boolean;
  isProPlan: boolean;
  middleText: string;
  middleMuted: string;
  middleCard: string;
  middleCardBorder: string;
  mode?: ChatMode;
  onModeChange?: (mode: ChatMode) => void;
  /** Test seam: pass a measured tier instead of reading the browser. */
  device?: DeviceTier;
  /** Render the notice in normal flow above the control so it never covers the composer. */
  noticeInline?: boolean;
};

const PRO_LOCK_MESSAGE =
  "Cloud and Local modes are available on Pro plans. Upgrade to unlock them.";
const LOCAL_NOTICE =
  "Local mode runs on your device only and never calls Lexi Big on the server. Chat stays on Lexi Small in Local; document tasks use the Local device gate.";
const SWITCH_TO_SERVER = "Switch to Server";

const MODES: readonly { id: ChatMode; label: string; hint: string }[] = [
  { id: "server", label: "Server", hint: "Lexi Big on our servers — works on any device" },
  { id: "local", label: "Local", hint: "On your device only — never calls the server" },
];

const measureDevice = (): DeviceTier => {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return deviceTierOf({ memoryGB: nav.deviceMemory, cores: nav.hardwareConcurrency });
};

export function ChatModeSelect({
  isSun,
  isProPlan,
  middleText,
  middleMuted,
  middleCard,
  middleCardBorder,
  mode,
  onModeChange,
  device,
  noticeInline = false,
}: ChatModeSelectProps) {
  const [ownMode, setOwnMode] = useState<ChatMode>(mode ?? "server");
  const [notice, setNotice] = useState<string | null>(null);
  const selected = mode ?? ownMode;
  const tier = device ?? measureDevice();
  const ownerUnlocked = ownerTestStatus().unlocked;

  // The router reads this context; the picker is the only thing that writes the
  // mode and the measured device, so both stay in step with what is on screen.
  useEffect(() => {
    setRouteContext({ plan: isProPlan ? "pro" : "free", mode: selected, device: tier });
  }, [isProPlan, selected, tier]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const commit = (next: ChatMode) => {
    setOwnMode(next);
    onModeChange?.(next);
    if (next !== "local") setNotice(null);
    else setNotice(tier === "strong" ? LOCAL_NOTICE : SLOW_DEVICE_MESSAGE);
  };

  const pick = (next: ChatMode) => {
    if (!isProPlan && !ownerUnlocked) {
      setNotice(PRO_LOCK_MESSAGE);
      return;
    }
    if (next === "local" && tier === "weak") {
      setNotice(WEAK_DEVICE_MESSAGE);
      return;
    }
    commit(next);
  };

  const surface = isSun ? "#F3F4F6" : "rgba(255,255,255,0.06)";
  const selectedSurface = isSun ? "#FFFFFF" : "rgba(255,255,255,0.16)";
  const locked = !isProPlan && !ownerUnlocked;

  const noticeNode = notice ? (
    <div
      role="status"
      style={{
        position: noticeInline ? "static" : "absolute",
        bottom: noticeInline ? undefined : "calc(100% + 10px)",
        right: noticeInline ? undefined : 0,
        width: noticeInline ? "232px" : "244px",
        maxWidth: "100%",
        background: middleCard,
        border: `1px solid ${middleCardBorder}`,
        borderRadius: "10px",
        boxShadow: "0 10px 26px rgba(0,0,0,0.35)",
        padding: "10px 12px",
        fontSize: "11px",
        lineHeight: 1.5,
        color:
          notice === PRO_LOCK_MESSAGE ? (isSun ? "#B91C1C" : "#F87171") : middleMuted,
        zIndex: 70,
      }}
    >
      {notice}
      {(notice === WEAK_DEVICE_MESSAGE || notice === SLOW_DEVICE_MESSAGE) && (
        <button
          type="button"
          onClick={() => commit("server")}
          style={{
            display: "block",
            marginTop: "6px",
            padding: 0,
            background: "transparent",
            border: "none",
            color: isSun ? "#1D4ED8" : "#93C5FD",
            fontSize: "11px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {SWITCH_TO_SERVER}
        </button>
      )}
    </div>
  ) : null;

  const control = (
    <div
      className="modeSelectWrap"
      role="group"
      aria-label="Workspace mode"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "4px",
        height: "36px",
        padding: "0 3px",
        borderRadius: "9px",
        background: surface,
        border: `1px solid ${middleCardBorder}`,
      }}
    >
      {MODES.map((option) => {
        const isSelected = selected === option.id;
        return (
          <button
            key={option.id}
            type="button"
            className="modeChip"
            aria-pressed={isSelected}
            title={locked ? `${option.hint} (Pro plan required)` : option.hint}
            onClick={() => pick(option.id)}
            style={{
              height: "28px",
              padding: "0 9px",
              display: "flex",
              alignItems: "center",
              borderRadius: "7px",
              border: "none",
              background: isSelected ? selectedSurface : "transparent",
              color: isSelected ? middleText : middleMuted,
              fontSize: "12px",
              fontWeight: isSelected ? 600 : 500,
              cursor: "pointer",
              opacity: locked ? 0.72 : 1,
            }}
          >
            {option.label}
          </button>
        );
      })}

      {locked && (
        <span
          style={{
            marginLeft: "2px",
            padding: "2px 5px",
            borderRadius: "6px",
            border: `1px solid ${middleCardBorder}`,
            color: middleMuted,
            fontSize: "10px",
            fontWeight: 600,
            lineHeight: 1,
          }}
        >
          Free
        </span>
      )}

      {!noticeInline && noticeNode}
    </div>
  );

  if (!noticeInline) return control;

  return (
    <div
      className="modeSelectStack"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: "6px",
        minWidth: 0,
      }}
    >
      {noticeNode}
      {control}
    </div>
  );
}
