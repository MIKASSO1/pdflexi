/**
 * A device/browser fingerprint for the sign-up block: a SHA-256 over the browser's
 * own, visible settings plus a random id kept in localStorage, so the same browser
 * keeps the same hash while its storage survives. Nothing covert is collected and
 * the hash never leaves the sign-up preflight.
 */

const STORAGE_KEY = "pdflexi.device";

export type FingerprintSignals = {
  userAgent: string;
  languages: string;
  platform: string;
  timeZone: string;
  screen: string;
  cores: string;
  touch: string;
  canvas: string;
  deviceId: string;
};

/** One stable string for a set of signals; the order is part of the contract. */
export function fingerprintInput(signals: FingerprintSignals): string {
  return [
    signals.userAgent,
    signals.languages,
    signals.platform,
    signals.timeZone,
    signals.screen,
    signals.cores,
    signals.touch,
    signals.canvas,
    signals.deviceId,
  ].join("|");
}

/** FNV-1a over the UTF-16 code units, repeated to fill 32 hex characters. */
function fallbackHash(input: string): string {
  let hash = 0x811c9dc5;
  let out = "";
  for (let round = 0; round < 4; round += 1) {
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index) + round;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    out += hash.toString(16).padStart(8, "0");
    hash ^= 0x9e3779b9;
  }
  return out;
}

export async function hashHex(input: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return fallbackHash(input);
  }
}

function storedDeviceId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const fresh = Array.from(bytes)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return "";
  }
}

function canvasSignature(): string {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 220;
    canvas.height = 60;
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.textBaseline = "top";
    context.font = "14px 'Arial'";
    context.fillStyle = "#7c3aed";
    context.fillRect(0, 0, 90, 20);
    context.fillStyle = "#0c0c0d";
    context.fillText("PDFlexi device check", 2, 24);
    return canvas.toDataURL().slice(-64);
  } catch {
    return "";
  }
}

let cached: Promise<string> | null = null;

export function deviceFingerprint(): Promise<string> {
  if (!cached) {
    const nav = typeof navigator === "undefined" ? null : navigator;
    cached = hashHex(
      fingerprintInput({
        userAgent: nav?.userAgent ?? "",
        languages: (nav?.languages ?? [nav?.language ?? ""]).join(","),
        platform: nav?.platform ?? "",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
        screen: typeof screen === "undefined" ? "" : `${screen.width}x${screen.height}x${screen.colorDepth}@${window.devicePixelRatio || 1}`,
        cores: String(nav?.hardwareConcurrency ?? ""),
        touch: String(nav?.maxTouchPoints ?? 0),
        canvas: canvasSignature(),
        deviceId: storedDeviceId(),
      }),
    );
  }
  return cached;
}
