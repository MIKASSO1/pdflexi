import { supabase } from "../../../lib/supabaseClient";
import { companyErrorMessage } from "../authErrors";

/** Classify the Step 2 sentence without a session. Writes nothing; the RPC decides. */
export async function previewActivity(
  activity: string,
  email?: string | null,
  fingerprint?: string | null,
) {
  const client = supabase;
  if (!client)
    throw new Error(
      companyErrorMessage("Company verification is not enabled yet."),
    );
  let { data, error } = await client.rpc("compliance_preview_activity", {
    p_text: activity,
    p_email: email ?? null,
    p_fingerprint: fingerprint ?? null,
  });
  // Until 0012 is applied the database only knows the two-argument form; the address
  // block still applies, the device block starts once the migration is in.
  if (
    error &&
    fingerprint &&
    (error as { code?: string }).code === "PGRST202"
  ) {
    ({ data, error } = await client.rpc("compliance_preview_activity", {
      p_text: activity,
      p_email: email ?? null,
    }));
  }
  if (error) throw new Error(companyErrorMessage(error.message));
  if (!data || typeof data.decision !== "string") {
    throw new Error("We could not check that description. Try again.");
  }
  return data as { decision: string; message?: string };
}
