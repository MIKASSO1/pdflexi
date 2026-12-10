// Guest session: the 25 free tools work without an account. The picked file and the
// tool stay in memory for the whole page (a route change is not a reload), and the
// number of free runs is remembered in sessionStorage so a refresh does not refill it.
import { toolByCapabilityId, toolCatalog } from "../data/toolCatalog";

const KEY = "pdflexi-guest-session";

/** Runs a signed-out visitor gets before the sign-in sheet appears. */
export const GUEST_FREE_LIMIT = 3;

type GuestState = {
  runs: number;
  fileName: string | null;
  tool: string | null;
  startedAt: string;
};

const EMPTY: GuestState = { runs: 0, fileName: null, tool: null, startedAt: "" };

// Whatever was left in sessionStorage is untrusted: a previous build, another tab,
// or a person with the console open. Everything is validated field by field, so a
// stored session can only ever produce the type readGuestSession promises.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readState(value: unknown): GuestState | null {
  if (!isRecord(value)) return null;
  return {
    runs:
      typeof value.runs === "number" && Number.isFinite(value.runs)
        ? value.runs
        : 0,
    fileName: typeof value.fileName === "string" ? value.fileName : null,
    tool: normalizeStoredTool(value.tool),
    startedAt: typeof value.startedAt === "string" ? value.startedAt : "",
  };
}

type StoredFile = { name: string; type: string; data: string };

function readStoredFile(value: unknown): StoredFile | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || !value.name) return null;
  if (typeof value.data !== "string" || !value.data) return null;
  return {
    name: value.name,
    type: typeof value.type === "string" ? value.type : "",
    data: value.data,
  };
}

// A session written before tools had stable ids stored a display name ("Sign PDF",
// "Sign", "PDF to Word"). Reading is where that is turned into a capability id, once.
export function normalizeStoredTool(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (toolByCapabilityId.has(text)) return text;
  const match = toolCatalog.find(
    (tool) => tool.en === text || tool.shortLabel === text,
  );
  return match ? match.capabilityId : null;
}

export function readGuestSession(): GuestState {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    return readState(parseJson(raw)) ?? { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

function writeGuestSession(state: GuestState) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage blocked: the guest keeps the in-memory state for this page */
  }
}

/** Remember the file and tool the visitor is working on, so signing in returns to them. */
export function rememberGuestWork(fileName: string, tool: string | null) {
  const state = readGuestSession();
  writeGuestSession({ ...state, fileName: fileName || state.fileName, tool: tool ?? fileName ?? state.tool, startedAt: state.startedAt || new Date().toISOString() });
}

export function guestRunsLeft(): number {
  return Math.max(0, GUEST_FREE_LIMIT - readGuestSession().runs);
}

/** Spends one free run. `allowed: false` means the free limit is reached and the
 *  caller must ask the visitor to sign in. */
export function consumeGuestRun(fileName: string, tool: string | null): { allowed: boolean; left: number } {
  const state = readGuestSession();
  if (state.runs >= GUEST_FREE_LIMIT) {
    rememberGuestWork(fileName, tool);
    return { allowed: false, left: 0 };
  }
  const next = state.runs + 1;
  writeGuestSession({
    runs: next,
    fileName: fileName || state.fileName,
    tool: tool ?? state.tool,
    startedAt: state.startedAt || new Date().toISOString(),
  });
  return { allowed: true, left: Math.max(0, GUEST_FREE_LIMIT - next) };
}

export function clearGuestSession() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/* ------------------------------------------------------------------ */
/* The picked file itself                                              */
/* ------------------------------------------------------------------ */

// A Google sign-in leaves the page, so the File object in React state is gone. Keep
// the bytes in sessionStorage for modest files (< 4 MB base64) and rebuild the File
// when the session comes back; a bigger file can only keep its name.
const FILE_KEY = "pdflexi-guest-file";
const MAX_STORED_BYTES = 3 * 1024 * 1024;

export async function saveGuestFile(file: File) {
  try {
    if (file.size > MAX_STORED_BYTES) {
      window.sessionStorage.removeItem(FILE_KEY);
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return;
    window.sessionStorage.setItem(FILE_KEY, JSON.stringify({
      name: file.name, type: file.type || "application/octet-stream", data: dataUrl.slice(comma + 1),
    }));
  } catch {
    /* storage full or blocked: the guest keeps the file in memory for this page */
  }
}

/** Rebuilds the file a guest picked before signing in. Returns null when none was kept. */
export function loadGuestFile(): { file: File; tool: string | null } | null {
  try {
    const raw = window.sessionStorage.getItem(FILE_KEY);
    if (!raw) return null;
    const stored = readStoredFile(parseJson(raw));
    if (!stored) return null;
    const binary = atob(stored.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const file = new File([bytes], stored.name, {
      type: stored.type || "application/octet-stream",
    });
    window.sessionStorage.removeItem(FILE_KEY);
    return { file, tool: readGuestSession().tool };
  } catch {
    return null;
  }
}
