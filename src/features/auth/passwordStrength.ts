export type PasswordLevel = "weak" | "medium" | "strong";

export type PasswordStrength = {
  level: PasswordLevel;
  label: string;
  /** How much of the meter is filled: 1 weak, 2 medium, 3 strong. */
  score: 1 | 2 | 3;
};

/**
 * A quick strength read for the sign-up meter. Nothing here is enforced:
 * `signUpWithPassword` still validates the password on the server.
 *
 * One point each for 8+ characters, 12+ characters, mixed case, a digit and a symbol.
 * Fewer than 8 characters, or two points at most, is weak; three points is medium;
 * four or five is strong.
 */
export function passwordStrength(password: string): PasswordStrength {
  const length = password.length;
  const mixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  let points = 0;
  if (length >= 8) points += 1;
  if (length >= 12) points += 1;
  if (mixedCase) points += 1;
  if (hasDigit) points += 1;
  if (hasSymbol) points += 1;

  if (length < 8 || points <= 2) return { level: "weak", label: "Weak", score: 1 };
  if (points === 3) return { level: "medium", label: "Medium", score: 2 };
  return { level: "strong", label: "Strong", score: 3 };
}
