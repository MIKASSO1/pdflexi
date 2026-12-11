import type { Session } from "@supabase/supabase-js";

export type AccountType = "personal" | "enterprise";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  workspace_name: string | null;
  account_type: AccountType | null;
  personal_purpose: string | null;
  enterprise_industry: string | null;
  interests: string[] | null;
  interest_other: string | null;
  onboarding_completed: boolean;
  /** Account area (migration 0004): the plan, the credit meter and the company billing details. */
  plan: string | null;
  credits_total: number | null;
  credits_used: number | null;
  credits_reset_at: string | null;
  company_name: string | null;
  billing_email: string | null;
  /** Account area v2 (migration 0005): profile preferences and notification channels. */
  locale: string | null;
  timezone: string | null;
  notify_email: boolean | null;
  notify_inapp: boolean | null;
  /** Migration 0019: company profile, workspace identity and file defaults. */
  company_website: string | null;
  company_country: string | null;
  company_logo_url: string | null;
  workspace_description: string | null;
  workspace_icon: string | null;
  workspace_color: string | null;
  default_export: string | null;
  ocr_quality: string | null;
  /** Migration 0023: the public handle and the avatar shown on the Account screen. */
  username: string | null;
  avatar_url: string | null;
  /** Migration 0006: Enterprise workspaces are owned by an admin. */
  workspace_role: "admin" | "member" | null;
  created_at: string | null;
};

/** What the server needs to classify and check a company (Step 2). */
export type CompanyRegistrationPayload = {
  company_name: string;
  /** The one-sentence declaration; the server classifies it. */
  activity: string;
  /** Optional legacy classification and contact fields, still accepted by the RPC. */
  main_industry?: string;
  sub_industry?: string;
  other_main_industry?: string;
  other_sub_industry?: string;
  products?: string[];
  website?: string;
  phone?: string;
  tax_id?: string;
};

export type OnboardingPayload = {
  accountType: AccountType;
  workspaceName?: string;
  companyName?: string;
  purpose?: string;
  industry?: string;
  remember?: boolean;
  interests?: string[];
  interestOther?: string;
  company?: CompanyRegistrationPayload;
};

/** The server's answer to a company submission; only it may approve. */
export type CompanyDecision = {
  decision?:
    | "accepted"
    | "rejected"
    | "manual_review"
    | "invalid"
    | "locked"
    | "reverification";
  code?: string;
  message?: string;
  industry_label?: string;
  status?: string;
  company_id?: string;
  field?: string;
};

export type AuthStatus = "loading" | "ready" | "error";

export type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  status: AuthStatus;
  /** False until the stored session has been restored, so the header never flashes "Sign in". */
  ready: boolean;
  profileError: string | null;
  needsOnboarding: boolean;
  /** False until the profile row for this session has been read: until then nobody knows
   *  whether the account is finished, so nothing may treat it as done or as missing. */
  profileSettled: boolean;
  configured: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  oauthError: string | null;
  clearOAuthError: () => void;
  /** Set when the signed-in address or device is on the blocklist, whichever provider signed in. */
  accountBlocked: string | null;
  clearAccountBlocked: () => void;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithOAuth: (provider: "google" | "azure" | "github") => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  saveOnboarding: (payload: OnboardingPayload) => Promise<void>;
  /** Classify the Step 2 sentence without a session. Writes nothing; the RPC decides. */
  previewActivity: (
    activity: string,
    email?: string | null,
    fingerprint?: string | null,
  ) => Promise<{ decision: string; message?: string }>;
  retryProfile: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfileFields: (
    fields: Partial<Record<keyof Profile, unknown>>,
  ) => Promise<void>;
};
