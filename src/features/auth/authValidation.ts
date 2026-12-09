// Pure helpers for the auth sheet: address checks, field messages and the text
// shown for a provider error. Nothing here talks to React or Supabase.

export type AuthMode = "login" | "signup";

export type AuthFieldErrors = {
  name?: string;
  email?: string;
  password?: string;
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function authErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/invalid api key/i.test(raw)) {
    return "Sign-in is unavailable: the Supabase key in this build was rejected. Save a valid anon key in Vault and rebuild.";
  }
  if (/provider is not enabled|unsupported provider/i.test(raw)) {
    return "That sign-in provider is not enabled on this Supabase project yet. Turn it on under Authentication → Providers in Supabase, then try again.";
  }
  if (/invalid login credentials/i.test(raw))
    return "That email and password do not match an account.";
  if (/email not confirmed/i.test(raw))
    return "Confirm your email first — check the inbox we sent the link to.";
  if (/user already registered/i.test(raw))
    return "An account already exists for that email. Sign in instead.";
  if (/password should be at least/i.test(raw))
    return "Passwords need at least 6 characters.";
  if (/rate limit|too many/i.test(raw))
    return "Too many attempts. Wait a minute and try again.";
  if (/unable to exchange external code|exchange external code/i.test(raw)) {
    return `Sign-in could not be completed (${raw}). Supabase swapped your Google code and Google refused it: in Supabase → Authentication → Providers → Google the Authorized redirect URI must be https://<your-project>.supabase.co/auth/v1/callback and the client secret must match. Then sign in again.`;
  }
  if (/code verifier|pkce|flow state/i.test(raw)) {
    return `Sign-in could not be completed (${raw}). The code verifier saved when the Google window opened is missing from this browser: retry here without clearing site data, and allow local storage for pdflexi.vercel.app.`;
  }
  if (/failed to fetch|network/i.test(raw))
    return "Could not reach the server. Check your connection and try again.";
  return raw || "Something went wrong. Try again.";
}

export function validateAuthFields(input: {
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
}): AuthFieldErrors {
  const next: AuthFieldErrors = {};
  if (input.mode === "signup" && input.name.trim().length < 2)
    next.name = "Tell us your name (2 characters or more).";
  if (!EMAIL_RE.test(input.email.trim()))
    next.email = "Enter a valid email address.";
  if (input.mode === "signup" && input.password.length < 8)
    next.password = "Use at least 8 characters.";
  if (input.mode === "login" && input.password.length === 0)
    next.password = "Enter your password.";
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
