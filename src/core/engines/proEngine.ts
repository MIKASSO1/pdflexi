// The seam between the browser and the serverless Pro pool.
//
// No endpoint is configured in this build, and none is invented here: with
// `PRO_ENDPOINT` null every paid request is refused as unavailable rather than
// run on Mini. Two rules this module exists to keep:
//
// - Only metadata may leave the machine or be logged: service id, page count,
//   time. Never file content, never extracted text.
// - The caller hands over a copy of the file; the original is never modified.

export type ProAvailability = "awake" | "sleeping" | "unavailable";

export const PRO_UNAVAILABLE_MESSAGE =
  "Pro is unavailable right now. Nothing was delivered and nothing was charged.";

let endpoint: string | null = null;

/** Stores the Pro endpoint once the pool exists. Unset in this build. */
export function configurePro(next: string | null): void {
  endpoint = next && next.length > 0 ? next : null;
}

export function proEndpoint(): string | null {
  return endpoint;
}

/**
 * What the pool can do right now. A configured endpoint is reported awake: the
 * router decides the cold start from the server's own state, and this build has
 * no server to ask.
 */
export function proAvailability(): ProAvailability {
  return endpoint ? "awake" : "unavailable";
}

export function proAvailable(): boolean {
  return proAvailability() !== "unavailable";
}

/** The only fields allowed in a Pro request's metadata or logs. */
export type ProRunMetadata = {
  capabilityId: string;
  pageCount: number;
  startedAt: number;
};

export function proRunMetadata(
  capabilityId: string,
  pageCount: number,
  startedAt = Date.now(),
): ProRunMetadata {
  return { capabilityId, pageCount, startedAt };
}
