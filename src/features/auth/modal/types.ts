// Shared shapes for the pieces of the sign-in sheet.

export type Screen = "providers" | "email" | "checkEmail";
export type ObStage = "accountType" | "company" | "details" | "interests";
export type OAuthProvider = "google" | "azure" | "github";
export type Busy = null | "email" | "google" | "azure" | "github" | "reset";
