import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../../lib/supabaseClient";
import { deviceFingerprint } from "../../../lib/deviceFingerprint";

/** The server's neutral refusal, used only when the block answer arrives without one. */
const BLOCKED_ACCOUNT_MESSAGE =
  "Sorry, this activity is not supported on our platform at this time.";

/** Ten innocuous characters, so the preflight answers about the identity, not the text. */
const NEUTRAL_GATE_TEXT = "consulting services";

/** The database answers whether this address and device are refused. */
export function useAccountBlock(session: Session | null) {
  const [accountBlocked, setAccountBlocked] = useState<string | null>(null);

  // The same blocklist applies to every provider: an address refused during email
  // sign-up cannot get back in through Google, Microsoft or GitHub. The database
  // answers; the client only reports it and ends the session.
  const checkAccountBlock = useCallback(async (): Promise<string | null> => {
    const client = supabase;
    if (!client) return null;
    const email = session?.user.email ?? null;
    const fingerprint = await deviceFingerprint();
    const { data, error } = await client.rpc("compliance_account_block", {
      p_fingerprint: fingerprint,
    });
    if (!error) {
      const answer = (data ?? {}) as {
        decision?: string;
        message?: string;
        blocked?: boolean;
      };
      if (answer.blocked || answer.decision === "rejected") {
        return answer.message || BLOCKED_ACCOUNT_MESSAGE;
      }
      return null;
    }
    // 0014 may not be applied on the project yet. The preflight that already exists
    // reads the same address and device rows before it looks at the sentence, so a
    // neutral sentence turns it into the same answer without any new migration.
    const fallback = await client.rpc("compliance_preview_activity", {
      p_text: NEUTRAL_GATE_TEXT,
      p_email: email,
      p_fingerprint: fingerprint,
    });
    if (fallback.error) return null;
    const answer = (fallback.data ?? {}) as {
      message?: string;
      blocked?: boolean;
    };
    return answer.blocked === true
      ? answer.message || BLOCKED_ACCOUNT_MESSAGE
      : null;
  }, [session?.user.email]);

  const clearAccountBlocked = useCallback(() => setAccountBlocked(null), []);

  return {
    accountBlocked,
    setAccountBlocked,
    checkAccountBlock,
    clearAccountBlocked,
  };
}

type GateOptions = {
  userId: string | undefined;
  loadProfile: (userId: string) => Promise<void>;
  checkAccountBlock: () => Promise<string | null>;
  resetProfile: () => void;
  setAccountBlocked: (message: string | null) => void;
  setReady: (ready: boolean) => void;
};

/** Reads the profile and runs the blocklist for a newly signed-in user. */
export function useAccountBlockGate({
  userId,
  loadProfile,
  checkAccountBlock,
  resetProfile,
  setAccountBlocked,
  setReady,
}: GateOptions) {
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    // The profile is what the header and the menu show, so it is read at once instead of
    // waiting behind the blocklist round trip. A failure in that gate must never leave
    // the account looking empty; a blocked account is signed out right after.
    void loadProfile(userId);
    void (async () => {
      let blocked: string | null = null;
      try {
        blocked = await checkAccountBlock();
      } catch {
        blocked = null;
      }
      if (cancelled) return;
      if (blocked) {
        setAccountBlocked(blocked);
        resetProfile();
        setReady(true);
        await supabase?.auth.signOut();
        return;
      }
    })();
    // Only re-run when the signed-in user changes: a token refresh keeps the same profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    userId,
    loadProfile,
    checkAccountBlock,
    resetProfile,
    setAccountBlocked,
    setReady,
  ]);
}
