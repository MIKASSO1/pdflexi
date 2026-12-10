// Provider and database messages are written for developers; these turn the ones
// a person can act on into a sentence, and pass anything else through. The wording
// lives in src/i18n/locales.

import { t } from "../../i18n/index.ts";

export function friendlyProfileError(message: string): string {
  if (/interests|interest_other/i.test(message) && /column/i.test(message)) {
    return t("profile.error.interests");
  }
  if (/does not exist|schema cache|relation/i.test(message)) {
    return t("profile.error.table");
  }
  return message;
}

export function companyErrorMessage(message: string): string {
  if (
    /could not find the function|schema cache|does not exist/i.test(message)
  ) {
    return t("company.error.notEnabled");
  }
  if (/sign in required|jwt/i.test(message)) {
    return t("company.error.sessionExpired");
  }
  return t("company.error.generic");
}
