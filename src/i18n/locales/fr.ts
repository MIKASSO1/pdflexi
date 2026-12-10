// French catalogue. Same keys as `en`; the localisation test enforces the parity
// and that no value is empty.

export const fr = {
  // ---- auth: fields ----
  "auth.email.label": "E-mail",
  "auth.email.placeholder": "you@example.com",
  "auth.name.label": "Nom complet",
  "auth.name.placeholder": "Votre nom",
  "auth.password.label": "Mot de passe",
  "auth.password.placeholderSignup": "Au moins 8 caractères",
  "auth.password.placeholderLogin": "Votre mot de passe",
  "auth.password.show": "Afficher le mot de passe",
  "auth.password.hide": "Masquer le mot de passe",
  "auth.password.showShort": "AFFICHER",
  "auth.password.hideShort": "MASQUER",
  "auth.forgot": "Mot de passe oublié ?",
  "auth.forgot.sending": "Envoi…",
  "auth.reset.needEmail":
    "Saisissez d'abord votre e-mail ci-dessus, puis appuyez sur « Mot de passe oublié ? ».",

  // ---- auth: field validation ----
  "auth.validation.nameShort": "Indiquez votre nom (2 caractères ou plus).",
  "auth.validation.emailInvalid": "Saisissez une adresse e-mail valide.",
  "auth.validation.passwordShort": "Utilisez au moins 8 caractères.",
  "auth.validation.passwordRequired": "Saisissez votre mot de passe.",

  // ---- auth: provider errors ----
  "auth.error.apiKey":
    "Connexion indisponible : la clé Supabase de cette version a été refusée. Enregistrez une clé anon valide dans le Vault puis reconstruisez.",
  "auth.error.providerDisabled":
    "Ce fournisseur de connexion n'est pas encore activé sur ce projet Supabase. Activez-le dans Authentication → Providers, puis réessayez.",
  "auth.error.invalidCredentials":
    "Cet e-mail et ce mot de passe ne correspondent à aucun compte.",
  "auth.error.emailNotConfirmed":
    "Confirmez d'abord votre e-mail — consultez la boîte où nous avons envoyé le lien.",
  "auth.error.userExists":
    "Un compte existe déjà pour cet e-mail. Connectez-vous plutôt.",
  "auth.error.weakPassword": "Un mot de passe nécessite au moins 6 caractères.",
  "auth.error.rateLimit":
    "Trop de tentatives. Patientez une minute et réessayez.",
  "auth.error.exchangeCode":
    "La connexion n'a pas pu aboutir ({raw}). Supabase a échangé votre code Google et Google l'a refusé : dans Supabase → Authentication → Providers → Google, l'Authorized redirect URI doit être https://<your-project>.supabase.co/auth/v1/callback et le client secret doit correspondre. Reconnectez-vous ensuite.",
  "auth.error.pkce":
    "La connexion n'a pas pu aboutir ({raw}). Le code verifier enregistré à l'ouverture de la fenêtre Google manque dans ce navigateur : réessayez ici sans effacer les données du site et autorisez le stockage local pour pdflexi.vercel.app.",
  "auth.error.network":
    "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
  "auth.error.generic": "Une erreur est survenue. Réessayez.",

  // ---- profile and company errors ----
  "profile.error.interests":
    "Les colonnes d'intérêts manquent. Exécutez supabase/migrations/0002_interests.sql dans l'éditeur SQL Supabase, puis réessayez.",
  "profile.error.table":
    "Votre table de profil manque. Exécutez le SQL de supabase/migrations/0001_profiles.sql dans l'éditeur SQL Supabase, puis réessayez.",
  "company.error.notEnabled":
    "La vérification d'entreprise n'est pas encore activée. Appliquez les migrations de conformité (0007, 0008 et 0009) dans l'éditeur SQL Supabase, puis réessayez.",
  "company.error.sessionExpired":
    "Votre session a expiré. Reconnectez-vous et renvoyez l'entreprise.",
  "company.error.generic":
    "Nous n'avons pas pu vérifier l'entreprise pour le moment. Réessayez dans un instant.",

  // ---- workspace ----
  "workspace.emptyFile": "Aucun fichier sélectionné",
  "workspace.emptyHint": "Importez un fichier pour le modifier ici",
  "workspace.intent": "Je veux {tool}",
  "workspace.composer": "Demandez à Lexi de {tool}...",
  "workspace.proLock":
    "{tool}\n\nC'est une fonctionnalité PRO. Passez à Pro pour la débloquer.",
  "workspace.chat.emptyTitle": "Demandez à Lexi de modifier ce fichier",

  // ---- export menu ----
  "export.as.PDF": "Exporter en PDF",
  "export.as.Word": "Exporter en Word",
  "export.as.Excel": "Exporter en Excel",
  "export.as.Image": "Exporter en image",
  "export.as.TXT": "Exporter en texte",
  "export.as.CSV": "Exporter en CSV",
  "export.as.ZIP": "Exporter en ZIP",
  "export.bestForService": "Idéal pour ce service",

  // ---- tools: names ----
  "tools.merge.name": "Fusionner PDF",
  "tools.merge.short": "Fusionner",
  "tools.split.name": "Diviser PDF",
  "tools.split.short": "Diviser",
  "tools.compress.name": "Compresser PDF",
  "tools.compress.short": "Compresser",
  "tools.pdf-to-word.name": "PDF vers Word",
  "tools.word-to-pdf.name": "Word vers PDF",
  "tools.pdf-to-excel.name": "PDF vers Excel",
  "tools.excel-to-pdf.name": "Excel vers PDF",
  "tools.pdf-to-jpg.name": "PDF vers JPG",
  "tools.jpg-to-pdf.name": "JPG vers PDF",
  "tools.delete-pages.name": "Supprimer des pages",
  "tools.rotate.name": "Faire pivoter les pages",
  "tools.reorder.name": "Réorganiser les pages",
  "tools.watermark.name": "Filigrane",
  "tools.page-numbers.name": "Numéros de page",
  "tools.protect.name": "Protéger le PDF",
  "tools.unlock.name": "Déverrouiller le PDF",
  "tools.sign.name": "Signer le PDF",
  "tools.sign.short": "Signer",
  "tools.edit-text.name": "Modifier le PDF",
  "tools.edit-text.short": "Modifier",
  "tools.repair.name": "Réparer le PDF",
  "tools.ocr.name": "OCR - Extraire le texte",
  "tools.extract-images.name": "Extraire les images (qualité d'origine)",
  "tools.extract-tables-basic.name": "Extraire les tableaux (de base)",
  "tools.redact-basic.name": "Masquer les infos sensibles (de base)",
  "tools.auto-rename.name": "Renommage automatique depuis le titre",
  "tools.pdf-to-json.name": "PDF vers JSON (de base)",
  "tools.chat-pdf.name": "Discuter avec le PDF",
  "tools.summarize-contract.name": "Résumer le contrat en 3 lignes",
  "tools.contract-risks.name": "Détecter les clauses à risque",
  "tools.forgery-signals.name": "Détecter la falsification",
  "tools.compare-contracts.name": "Comparer deux contrats",
  "tools.invoice-excel.name": "Extraire les factures vers Excel",
  "tools.fill-form.name": "Remplir le formulaire par chat",
  "tools.translate-layout.name": "Traduire le PDF - garder la mise en page",
  "tools.tailor-cv.name": "CV intelligent depuis une offre d'emploi",
  "tools.batch-stamp.name": "Apposer 100 documents en lot",
  "tools.bank-statement-excel.name": "Relevé bancaire vers Excel",
  "tools.smart-split-content.name": "Découpage intelligent par contenu",
  "tools.generate-quiz.name": "Générer un quiz et des fiches",
  "tools.simplify-text.name": "Simplifier et réécrire le texte",
  "tools.extract-tables-ai.name": "Extraire les tableaux (IA)",
  "tools.redact-ai.name": "Masquer les infos sensibles (IA)",
} as const;
