import registryJson from "../../data/capabilities.json" with { type: "json" };
import { CONTRACT_VERSION, buildMenu, runTicket } from "../capabilities/contract.mjs";
import type { RunStatus } from "../capabilities/contract.mjs";
import { listEngines, registerEngine, resolveEngine } from "./registry.ts";

export const capabilityMenu = buildMenu(registryJson).menu;

// PERF: pdf-lib is heavy and only needed when a capability actually runs, so the
// engine is loaded on first use instead of at page load (keeps pdf-lib out of
// the initial bundle).
let engineReady: Promise<void> | null = null;
export const ensureEngine = (): Promise<void> =>
  engineReady ??= Promise.all([
    import("./pdfEngine.ts").then(({ pdfEngine }) => {
      if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);
    }),
    import("./convertEngine.ts").then(({ default: convertEngine }) => {
      if (!listEngines().includes(convertEngine.id)) registerEngine(convertEngine);
    }),
    import("./ocrEngine.ts").then(({ ocrEngine }) => {
      if (!listEngines().includes(ocrEngine.id)) registerEngine(ocrEngine);
    }),
    // The local model runtime is a further lazy chunk inside aiEngine, so this import
    // adds the summariser's own code only, never the model or its runtime.
    import("./aiEngine.ts").then(({ aiEngine }) => {
      if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);
    }),
  ]).then(() => undefined);

export type CapabilityOutcome = {
  status: RunStatus;
  ok: boolean;
  outputs: Uint8Array[];
  message?: string;
};

export async function runCapability(
  capabilityId: string,
  params: Record<string, unknown>,
  provenance: string,
): Promise<CapabilityOutcome> {
  await ensureEngine();
  const ticket = {
    schemaVersion: CONTRACT_VERSION,
    goal: provenance,
    steps: [{ id: "s1", capabilityId, params, provenance }],
  };
  const run = await runTicket(ticket, { menu: capabilityMenu, resolveEngine });
  const first = run.results[0]?.result;
  const outputs = (first?.outputs ?? []).filter((item: unknown): item is Uint8Array => item instanceof Uint8Array);
  const message =
    run.issues.length > 0
      ? run.issues.map((item: { message: string }) => item.message).join("; ")
      : first?.error?.message;
  return { status: run.status, ok: run.ok, outputs, message };
}
