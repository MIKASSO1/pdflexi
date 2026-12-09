import { useCallback } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../../lib/supabaseClient";
import { deviceFingerprint } from "../../../lib/deviceFingerprint";
import { companyErrorMessage, friendlyProfileError } from "../authErrors";
import type { CompanyDecision, OnboardingPayload, Profile } from "../authTypes";

type OnboardingOptions = {
  session: Session | null;
  checkAccountBlock: () => Promise<string | null>;
  writeProfile: (profile: Profile) => void;
};

/** Finishes the sign-up steps: one server call, with the browser writes kept for a
 *  project that has not applied 0016 yet. */
export function useOnboarding({
  session,
  checkAccountBlock,
  writeProfile,
}: OnboardingOptions) {
  const saveOnboarding = useCallback(
    async (payload: OnboardingPayload) => {
      const client = supabase;
      if (!client || !session) throw new Error("Sign in first.");

      // Personal and Company finish through the same door, so both ask the blocklist.
      // The profiles trigger enforces this again on the database side.
      const blocked = await checkAccountBlock();
      if (blocked) throw new Error(blocked);

      // Two writes from the browser, kept only for a project that has not run 0016 yet.
      const writeFromBrowser = async () => {
        let industryLabel = payload.industry ?? null;
        if (payload.accountType === "enterprise" && payload.company) {
          const { data, error } = await client.rpc(
            "submit_company_registration",
            {
              p_payload: payload.company,
              p_fingerprint: await deviceFingerprint(),
            },
          );
          if (error) throw new Error(companyErrorMessage(error.message));
          const answer = (data ?? {}) as CompanyDecision;
          if (answer.decision === "rejected") {
            throw new Error(
              answer.message ||
                "We cannot create an account with this information at this time.",
            );
          }
          if (answer.decision === "invalid")
            throw new Error(answer.message || "Check the highlighted fields.");
          if (
            answer.decision === "locked" ||
            answer.decision === "reverification"
          ) {
            throw new Error(
              answer.message ||
                "This company needs support before it can change.",
            );
          }
          industryLabel = answer.industry_label ?? industryLabel;
        }
        const { data, error } = await client
          .from("profiles")
          .upsert({
            id: session.user.id,
            email: session.user.email,
            account_type: payload.accountType,
            workspace_name: payload.workspaceName ?? null,
            full_name:
              payload.companyName ??
              (session.user.user_metadata as { full_name?: string } | undefined)
                ?.full_name ??
              null,
            personal_purpose: payload.purpose ?? null,
            enterprise_industry: industryLabel,
            interests:
              payload.interests && payload.interests.length > 0
                ? payload.interests
                : [],
            interest_other: payload.interestOther?.trim()
              ? payload.interestOther.trim()
              : null,
            onboarding_completed: true,
            updated_at: new Date().toISOString(),
          })
          .select("*")
          .single();
        if (error) throw new Error(friendlyProfileError(error.message));
        writeProfile(data as Profile);
      };

      // 0016 owns the whole finish: the shared blocklist (address and device), the
      // company classifier, and the profile row, all in one server-side call.
      const { data, error } = await client.rpc("complete_onboarding", {
        p_payload: payload,
        p_fingerprint: await deviceFingerprint(),
      });
      if (
        error &&
        (error.code === "PGRST202" || /complete_onboarding/.test(error.message))
      ) {
        await writeFromBrowser();
        return;
      }
      if (error) throw new Error(companyErrorMessage(error.message));
      const answer = (data ?? {}) as CompanyDecision & { profile?: Profile };
      if (answer.decision !== "accepted" || !answer.profile) {
        throw new Error(
          answer.message ||
            "We cannot create an account with this information at this time.",
        );
      }
      writeProfile(answer.profile);
    },
    [session, checkAccountBlock, writeProfile],
  );

  return saveOnboarding;
}
