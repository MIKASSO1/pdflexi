// English is the reference catalogue: every other locale must carry exactly these
// keys. Strings are flat dotted keys so `t("auth.email.label")` stays a literal and
// an unknown key is a type error.

export const en = {
  // ---- auth: fields ----
  "auth.email.label": "Email",
  "auth.email.placeholder": "you@example.com",
  "auth.name.label": "Full name",
  "auth.name.placeholder": "Your name",
  "auth.password.label": "Password",
  "auth.password.placeholderSignup": "At least 8 characters",
  "auth.password.placeholderLogin": "Your password",
  "auth.password.show": "Show password",
  "auth.password.hide": "Hide password",
  "auth.password.showShort": "SHOW",
  "auth.password.hideShort": "HIDE",
  "auth.forgot": "Forgot password?",
  "auth.forgot.sending": "Sending…",
  "auth.reset.needEmail":
    "Type your email above first, then press “Forgot password?”.",

  // ---- auth: field validation ----
  "auth.validation.nameShort": "Tell us your name (2 characters or more).",
  "auth.validation.emailInvalid": "Enter a valid email address.",
  "auth.validation.passwordShort": "Use at least 8 characters.",
  "auth.validation.passwordRequired": "Enter your password.",

  // ---- auth: provider errors ----
  "auth.error.apiKey":
    "Sign-in is unavailable: the Supabase key in this build was rejected. Save a valid anon key in Vault and rebuild.",
  "auth.error.providerDisabled":
    "That sign-in provider is not enabled on this Supabase project yet. Turn it on under Authentication → Providers in Supabase, then try again.",
  "auth.error.invalidCredentials":
    "That email and password do not match an account.",
  "auth.error.emailNotConfirmed":
    "Confirm your email first — check the inbox we sent the link to.",
  "auth.error.userExists":
    "An account already exists for that email. Sign in instead.",
  "auth.error.weakPassword": "Passwords need at least 6 characters.",
  "auth.error.rateLimit": "Too many attempts. Wait a minute and try again.",
  "auth.error.exchangeCode":
    "Sign-in could not be completed ({raw}). Supabase swapped your Google code and Google refused it: in Supabase → Authentication → Providers → Google the Authorized redirect URI must be https://<your-project>.supabase.co/auth/v1/callback and the client secret must match. Then sign in again.",
  "auth.error.pkce":
    "Sign-in could not be completed ({raw}). The code verifier saved when the Google window opened is missing from this browser: retry here without clearing site data, and allow local storage for pdflexi.vercel.app.",
  "auth.error.network":
    "Could not reach the server. Check your connection and try again.",
  "auth.error.generic": "Something went wrong. Try again.",

  // ---- profile and company errors ----
  "profile.error.interests":
    "The interests columns are missing. Run supabase/migrations/0002_interests.sql in the Supabase SQL editor, then retry.",
  "profile.error.table":
    "Your profile table is missing. Run the SQL in supabase/migrations/0001_profiles.sql in the Supabase SQL editor, then retry.",
  "company.error.notEnabled":
    "Company verification is not enabled yet. Apply the compliance migrations (0007, 0008 and 0009) in the Supabase SQL editor, then retry.",
  "company.error.sessionExpired":
    "Your session expired. Sign in again and resubmit the company.",
  "company.error.generic":
    "We could not check the company right now. Try again in a moment.",

  // ---- workspace ----
  "workspace.emptyFile": "No file selected yet",
  "workspace.emptyHint": "Upload a file to edit it here",
  "workspace.intent": "I want to {tool}",
  "workspace.composer": "Ask Lexi to {tool}...",
  "workspace.proLock":
    "{tool}\n\nThis is a PRO feature. Upgrade to Pro to unlock it.",
  "workspace.chat.emptyTitle": "Ask Lexi to edit this file",

  // ---- export menu ----
  "export.as.PDF": "Export as PDF",
  "export.as.Word": "Export as Word",
  "export.as.Excel": "Export as Excel",
  "export.as.Image": "Export as Image",
  "export.as.TXT": "Export as Text",
  "export.as.CSV": "Export as CSV",
  "export.as.ZIP": "Export as ZIP",
  "export.bestForService": "Best for this service",

  // ---- tools: names ----
  "tools.merge.name": "Merge PDF",
  "tools.merge.short": "Merge",
  "tools.split.name": "Split PDF",
  "tools.split.short": "Split",
  "tools.compress.name": "Compress PDF",
  "tools.compress.short": "Compress",
  "tools.pdf-to-word.name": "PDF to Word",
  "tools.word-to-pdf.name": "Word to PDF",
  "tools.pdf-to-excel.name": "PDF to Excel",
  "tools.excel-to-pdf.name": "Excel to PDF",
  "tools.pdf-to-jpg.name": "PDF to JPG",
  "tools.jpg-to-pdf.name": "JPG to PDF",
  "tools.delete-pages.name": "Delete Pages",
  "tools.rotate.name": "Rotate Pages",
  "tools.reorder.name": "Reorder Pages",
  "tools.watermark.name": "Watermark",
  "tools.page-numbers.name": "Page Numbers",
  "tools.protect.name": "Protect PDF",
  "tools.unlock.name": "Unlock PDF",
  "tools.sign.name": "Sign PDF",
  "tools.sign.short": "Sign",
  "tools.edit-text.name": "Edit PDF",
  "tools.edit-text.short": "Edit",
  "tools.repair.name": "Repair PDF",
  "tools.ocr.name": "OCR - Extract Text",
  "tools.extract-images.name": "Extract Images (Original Quality)",
  "tools.extract-tables-basic.name": "Extract Tables (Basic)",
  "tools.redact-basic.name": "Redact Sensitive Info (Basic)",
  "tools.auto-rename.name": "Auto Rename from Title",
  "tools.pdf-to-json.name": "PDF to JSON (Basic)",
  "tools.chat-pdf.name": "Chat with PDF",
  "tools.summarize-contract.name": "Summarize Contract in 3 Lines",
  "tools.contract-risks.name": "Detect Risky Clauses",
  "tools.forgery-signals.name": "Detect Forgery",
  "tools.compare-contracts.name": "Compare Two Contracts",
  "tools.invoice-excel.name": "Extract Invoices to Excel",
  "tools.fill-form.name": "Fill Form by Chat",
  "tools.translate-layout.name": "Translate PDF - Keep Design",
  "tools.tailor-cv.name": "Smart CV from Job Offer",
  "tools.batch-stamp.name": "Bulk Stamp 100 Docs",
  "tools.bank-statement-excel.name": "Bank Statement to Excel",
  "tools.smart-split-content.name": "Smart Split by Content",
  "tools.generate-quiz.name": "Generate Quiz & Flashcards",
  "tools.simplify-text.name": "Simplify & Rewrite Text",
  "tools.extract-tables-ai.name": "Extract Tables (AI)",
  "tools.redact-ai.name": "Redact Sensitive Info (AI)",
} as const;
