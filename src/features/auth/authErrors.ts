export function friendlyProfileError(message: string): string {
  if (/interests|interest_other/i.test(message) && /column/i.test(message)) {
    return "The interests columns are missing. Run supabase/migrations/0002_interests.sql in the Supabase SQL editor, then retry.";
  }
  if (/does not exist|schema cache|relation/i.test(message)) {
    return "Your profile table is missing. Run the SQL in supabase/migrations/0001_profiles.sql in the Supabase SQL editor, then retry.";
  }
  return message;
}

export function companyErrorMessage(message: string): string {
  if (
    /could not find the function|schema cache|does not exist/i.test(message)
  ) {
    return "Company verification is not enabled yet. Apply the compliance migrations (0007, 0008 and 0009) in the Supabase SQL editor, then retry.";
  }
  if (/sign in required|jwt/i.test(message)) {
    return "Your session expired. Sign in again and resubmit the company.";
  }
  return "We could not check the company right now. Try again in a moment.";
}
