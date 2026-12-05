export type PasswordLevel = "weak" | "medium" | "strong";

export type PasswordStrength = {
  level: PasswordLevel;
  label: string;
  /** How much of the meter is filled: 1 weak, 2 medium, 3 strong. */
  score: 1 | 2 | 3;
};

/** One check each; a password earns a point for every check it passes. */
const CHECKS: Array<(password: string) => boolean> = [
  (password) => password.length >= 8,
  (password) => password.length >= 12,
  (password) => /[a-z]/.test(password) && /[A-Z]/.test(password),
  (password) => /\d/.test(password),
  (password) => /[^A-Za-z0-9]/.test(password),
];

/** Share of the checks a password has to pass, strongest row first. */
const BANDS: Array<{ min: number } & PasswordStrength> = [
  { min: 0.8, level: "strong", label: "Strong", score: 3 },
  { min: 0.6, level: "medium", label: "Medium", score: 2 },
  { min: 0, level: "weak", label: "Weak", score: 1 },
];

/**
 * A quick strength read for the sign-up meter. Nothing here is enforced:
 * `signUpWithPassword` still validates the password on the server.
 */
export function passwordStrength(password: string): PasswordStrength {
  const passed = CHECKS.filter((check) => check(password)).length;
  const share = passed / CHECKS.length;
  const band = BANDS.find((candidate) => share >= candidate.min) ?? BANDS[BANDS.length - 1];
  return { level: band.level, label: band.label, score: band.score };
}
