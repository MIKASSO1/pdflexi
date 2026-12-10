// Pure helpers for the auth sheet: address checks, field messages and the text
// shown for a provider error. Nothing here talks to React or Supabase. Every
// message is a translation key; the English wording lives in src/i18n/locales.

import { t } from "../../i18n/index.ts";

export type AuthMode = "login" | "signup";

export type AuthFieldErrors = {
  name?: string;
  email?: string;
  password?: string;
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function authErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/invalid api key/i.test(raw)) return t("auth.error.apiKey");
  if (/provider is not enabled|unsupported provider/i.test(raw))
    return t("auth.error.providerDisabled");
  if (/invalid login credentials/i.test(raw))
    return t("auth.error.invalidCredentials");
  if (/email not confirmed/i.test(raw))
    return t("auth.error.emailNotConfirmed");
  if (/user already registered/i.test(raw)) return t("auth.error.userExists");
  if (/password should be at least/i.test(raw))
    return t("auth.error.weakPassword");
  if (/rate limit|too many/i.test(raw)) return t("auth.error.rateLimit");
  if (/unable to exchange external code|exchange external code/i.test(raw))
    return t("auth.error.exchangeCode", undefined, { raw });
  if (/code verifier|pkce|flow state/i.test(raw))
    return t("auth.error.pkce", undefined, { raw });
  if (/failed to fetch|network/i.test(raw)) return t("auth.error.network");
  return raw || t("auth.error.generic");
}

export function validateAuthFields(input: {
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
}): AuthFieldErrors {
  const next: AuthFieldErrors = {};
  if (input.mode === "signup" && input.name.trim().length < 2)
    next.name = t("auth.validation.nameShort");
  if (!EMAIL_RE.test(input.email.trim()))
    next.email = t("auth.validation.emailInvalid");
  if (input.mode === "signup" && input.password.length < 8)
    next.password = t("auth.validation.passwordShort");
  if (input.mode === "login" && input.password.length === 0)
    next.password = t("auth.validation.passwordRequired");
  return next;
}

export function mailAppHrefFor(email: string): string {
  const domain = email.trim().split("@")[1]?.toLowerCase() ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com")
    return "https://mail.google.com/";
  if (/outlook\.|hotmail\.|live\.|msn\./.test(domain))
    return "https://outlook.live.com/mail/0/";
  if (/yahoo\./.test(domain)) return "https://mail.yahoo.com/";
  if (/icloud\.|me\.com$|mac\.com$/.test(domain))
    return "https://www.icloud.com/mail";
  if (/proton\./.test(domain)) return "https://mail.proton.me/";
  return `mailto:${email.trim()}`;
}
