// Arabic catalogue. Same keys as `en`; the localisation test enforces the parity
// and that no value is empty.

export const ar = {
  // ---- auth: fields ----
  "auth.email.label": "البريد الإلكتروني",
  "auth.email.placeholder": "you@example.com",
  "auth.name.label": "الاسم الكامل",
  "auth.name.placeholder": "اسمك",
  "auth.password.label": "كلمة المرور",
  "auth.password.placeholderSignup": "8 أحرف على الأقل",
  "auth.password.placeholderLogin": "كلمة مرورك",
  "auth.password.show": "إظهار كلمة المرور",
  "auth.password.hide": "إخفاء كلمة المرور",
  "auth.password.showShort": "إظهار",
  "auth.password.hideShort": "إخفاء",
  "auth.forgot": "هل نسيت كلمة المرور؟",
  "auth.forgot.sending": "جارٍ الإرسال…",
  "auth.reset.needEmail":
    "اكتب بريدك الإلكتروني في الحقل أعلاه أولاً، ثم اضغط «هل نسيت كلمة المرور؟».",

  // ---- auth: field validation ----
  "auth.validation.nameShort": "أخبرنا باسمك (حرفان أو أكثر).",
  "auth.validation.emailInvalid": "أدخل بريداً إلكترونياً صالحاً.",
  "auth.validation.passwordShort": "استخدم 8 أحرف على الأقل.",
  "auth.validation.passwordRequired": "أدخل كلمة مرورك.",

  // ---- auth: provider errors ----
  "auth.error.apiKey":
    "تسجيل الدخول غير متاح: مفتاح Supabase في هذه النسخة مرفوض. احفظ مفتاح anon صالحاً في Vault ثم أعد البناء.",
  "auth.error.providerDisabled":
    "مزوّد تسجيل الدخول هذا غير مُفعَّل في مشروع Supabase بعد. فعّله من Authentication ← Providers في Supabase ثم أعد المحاولة.",
  "auth.error.invalidCredentials":
    "البريد الإلكتروني وكلمة المرور لا يطابقان أي حساب.",
  "auth.error.emailNotConfirmed":
    "أكّد بريدك الإلكتروني أولاً — تحقق من الرسالة التي أرسلنا فيها الرابط.",
  "auth.error.userExists":
    "يوجد حساب بهذا البريد الإلكتروني بالفعل. سجّل الدخول بدلاً من ذلك.",
  "auth.error.weakPassword": "كلمة المرور تحتاج 6 أحرف على الأقل.",
  "auth.error.rateLimit": "محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.",
  "auth.error.exchangeCode":
    "لم يكتمل تسجيل الدخول ({raw}). بدّل Supabase رمز Google ورفضه Google: في Supabase ← Authentication ← Providers ← Google يجب أن يكون Authorized redirect URI هو https://<your-project>.supabase.co/auth/v1/callback وأن يطابق client secret. ثم سجّل الدخول مرة أخرى.",
  "auth.error.pkce":
    "لم يكتمل تسجيل الدخول ({raw}). رمز التحقق المحفوظ عند فتح نافذة Google مفقود من هذا المتصفح: أعد المحاولة هنا دون مسح بيانات الموقع، واسمح بالتخزين المحلي لـ pdflexi.vercel.app.",
  "auth.error.network":
    "تعذّر الوصول إلى الخادم. تحقق من اتصالك ثم أعد المحاولة.",
  "auth.error.generic": "حدث خطأ ما. أعد المحاولة.",

  // ---- profile and company errors ----
  "profile.error.interests":
    "أعمدة الاهتمامات مفقودة. شغّل supabase/migrations/0002_interests.sql في محرر SQL في Supabase ثم أعد المحاولة.",
  "profile.error.table":
    "جدول ملفك الشخصي مفقود. شغّل SQL الموجود في supabase/migrations/0001_profiles.sql في محرر SQL في Supabase ثم أعد المحاولة.",
  "company.error.notEnabled":
    "التحقق من الشركة غير مُفعَّل بعد. طبّق ترحيلات الامتثال (0007 و0008 و0009) في محرر SQL في Supabase ثم أعد المحاولة.",
  "company.error.sessionExpired":
    "انتهت صلاحية جلستك. سجّل الدخول مرة أخرى ثم أعد إرسال الشركة.",
  "company.error.generic":
    "لم نتمكن من التحقق من الشركة الآن. أعد المحاولة بعد قليل.",

  // ---- workspace ----
  "workspace.emptyFile": "لم يتم اختيار ملف بعد",
  "workspace.emptyHint": "ارفع ملفاً لتعديله هنا",
  "workspace.intent": "أريد {tool}",
  "workspace.composer": "اطلب من Lexi أن {tool}...",
  "workspace.proLock": "{tool}\n\nهذه ميزة PRO. رقِّ حسابك إلى Pro لفتحها.",
  "workspace.chat.emptyTitle": "اطلب من Lexi تعديل هذا الملف",

  // ---- export menu ----
  "export.as.PDF": "تصدير بصيغة PDF",
  "export.as.Word": "تصدير بصيغة Word",
  "export.as.Excel": "تصدير بصيغة Excel",
  "export.as.Image": "تصدير كصورة",
  "export.as.TXT": "تصدير كنص",
  "export.as.CSV": "تصدير بصيغة CSV",
  "export.as.ZIP": "تصدير بصيغة ZIP",
  "export.bestForService": "الأفضل لهذه الخدمة",

  // ---- tools: names ----
  "tools.merge.name": "دمج PDF",
  "tools.merge.short": "دمج",
  "tools.split.name": "تقسيم PDF",
  "tools.split.short": "تقسيم",
  "tools.compress.name": "ضغط PDF",
  "tools.compress.short": "ضغط",
  "tools.pdf-to-word.name": "PDF إلى Word",
  "tools.word-to-pdf.name": "Word إلى PDF",
  "tools.pdf-to-excel.name": "PDF إلى Excel",
  "tools.excel-to-pdf.name": "Excel إلى PDF",
  "tools.pdf-to-jpg.name": "PDF إلى JPG",
  "tools.jpg-to-pdf.name": "JPG إلى PDF",
  "tools.delete-pages.name": "حذف الصفحات",
  "tools.rotate.name": "تدوير الصفحات",
  "tools.reorder.name": "إعادة ترتيب الصفحات",
  "tools.watermark.name": "علامة مائية",
  "tools.page-numbers.name": "أرقام الصفحات",
  "tools.protect.name": "حماية PDF",
  "tools.unlock.name": "إزالة حماية PDF",
  "tools.sign.name": "توقيع PDF",
  "tools.sign.short": "توقيع",
  "tools.edit-text.name": "تعديل PDF",
  "tools.edit-text.short": "تعديل",
  "tools.repair.name": "إصلاح PDF",
  "tools.ocr.name": "OCR - استخراج النص",
  "tools.extract-images.name": "استخراج الصور (بالجودة الأصلية)",
  "tools.extract-tables-basic.name": "استخراج الجداول (أساسي)",
  "tools.redact-basic.name": "إخفاء المعلومات الحساسة (أساسي)",
  "tools.auto-rename.name": "إعادة تسمية تلقائية من العنوان",
  "tools.pdf-to-json.name": "PDF إلى JSON (أساسي)",
  "tools.chat-pdf.name": "محادثة مع PDF",
  "tools.summarize-contract.name": "تلخيص العقد في 3 أسطر",
  "tools.contract-risks.name": "كشف البنود الخطرة",
  "tools.forgery-signals.name": "كشف التزوير",
  "tools.compare-contracts.name": "مقارنة عقدين",
  "tools.invoice-excel.name": "استخراج الفواتير إلى Excel",
  "tools.fill-form.name": "تعبئة النموذج بالمحادثة",
  "tools.translate-layout.name": "ترجمة PDF مع الحفاظ على التصميم",
  "tools.tailor-cv.name": "سيرة ذاتية ذكية من عرض عمل",
  "tools.batch-stamp.name": "ختم جماعي لـ100 مستند",
  "tools.bank-statement-excel.name": "كشف الحساب البنكي إلى Excel",
  "tools.smart-split-content.name": "تقسيم ذكي حسب المحتوى",
  "tools.generate-quiz.name": "إنشاء اختبار وبطاقات تعليمية",
  "tools.simplify-text.name": "تبسيط وإعادة صياغة النص",
  "tools.extract-tables-ai.name": "استخراج الجداول (AI)",
  "tools.redact-ai.name": "إخفاء المعلومات الحساسة (AI)",
} as const;
