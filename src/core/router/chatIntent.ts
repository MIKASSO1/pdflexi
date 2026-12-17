// Chat intent: conversation or document work. A message is a tool request only
// when it asks for something done to a file; a greeting, an identity question
// ("who are you"), small talk, thanks or "what can you do" is chat and belongs
// to Lexi Small only. The workspace a message is typed in changes nothing: the
// placeholder "Ask Lexi to sign…" does not make a greeting a Sign request.
//
// Pure text in, pure text out — no model, no network, no state, no canned reply.

export type ChatIntent = "smalltalk" | "request";

/** A message that asks for work to be done, in any of the three UI languages. */
const ACTION_WORDS = [
  // English
  "sign",
  "signature",
  "signatures",
  "merge",
  "combine",
  "compress",
  "shrink",
  "split",
  "convert",
  "rotate",
  "reorder",
  "delete",
  "remove",
  "watermark",
  "number",
  "protect",
  "unlock",
  "repair",
  "ocr",
  "scan",
  "extract",
  "redact",
  "blackout",
  "translate",
  "translation",
  "summarize",
  "summarise",
  "summary",
  "quiz",
  "compare",
  "comparison",
  "fill",
  "form",
  "stamp",
  "invoice",
  "statement",
  "table",
  "tables",
  "excel",
  "word",
  "jpg",
  "image",
  "pages",
  "edit",
  "rewrite",
  "cv",
  "resume",
  // French
  "signer",
  "signe",
  "fusionner",
  "compresser",
  "diviser",
  "convertir",
  "traduire",
  "extraire",
  "remplir",
  "resumer",
  "comparer",
  "supprimer",
];

/** Arabic markers match as substrings, because the language glues its prefixes and suffixes on. */
const ARABIC_ACTION_MARKERS = [
  "وقع",
  "توقيع",
  "دمج",
  "ضغط",
  "صغر",
  "قلل",
  "تقسيم",
  "قسم",
  "تحويل",
  "حول",
  "ترجم",
  "حجب",
  "اخفاء",
  "استخرج",
  "استخراج",
  "املأ",
  "عبئ",
  "ملء",
  "استمارة",
  "نموذج",
  "ختم",
  "علامة مائية",
  "ترقيم",
  "حماية",
  "فتح",
  "اصلاح",
  "لخص",
  "تلخيص",
  "ملخص",
  "اسئلة",
  "اختبار",
  "قارن",
  "مقارنة",
  "حرر",
  "تعديل",
  "اعدد",
  "فواتير",
  "كشف",
  "جدول",
  "جداول",
  "اكسل",
  "حذف",
  "ازالة",
  "ترتيب",
  "تدوير",
  "صور",
  "التقاط",
  "سيرة",
  "ملف",
  "مستند",
];

const FILE_EXTENSION =
  /\.(pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|gif|txt|rtf|json)\b/i;

/** Greetings, identity, capability questions and thanks — the greeter's own territory. */
const SMALLTALK_WORDS = [
  "hi",
  "hello",
  "hey",
  "hiya",
  "salam",
  "salaam",
  "marhaba",
  "bonjour",
  "salut",
  "bonsoir",
  "thanks",
  "thank",
  "helo",
  "help",
  "what can you do",
  "what do you do",
  "how can you help",
  "what are you",
  "who are you",
  "who is lexi",
  "what is lexi",
  "your name",
  "how are you",
  "good morning",
  "good evening",
  "good afternoon",
  "que peux tu faire",
  "qui es tu",
  "qui est lexi",
  "comment vas tu",
  "merci",
];

/** Arabic small-talk matches as substrings, for the same inflection reason. */
const ARABIC_SMALLTALK_MARKERS = [
  "مرحبا",
  "اهلا",
  "هلا",
  "السلام عليكم",
  "صباح الخير",
  "مساء الخير",
  "تحية",
  "من انت",
  "من انتم",
  "ما اسمك",
  "من هو",
  "ما هو",
  "ماذا تستطيع",
  "ماذا يمكنك",
  "ما الذي تستطيع",
  "ماذا تفعل",
  "كيف تساعد",
  "ما هي قدراتك",
  "كيف حالك",
  "كيف الحال",
  "ما الاخبار",
  "مساعده",
  "ساعدني",
  "شكرا",
  "شكر",
];

const LATIN_WORD = /[a-z]+/g;

/** Lower case, drop Arabic diacritics and tatweel, and bring the Latin words out. */
const normalise = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const latinWords = (text: string): Set<string> =>
  new Set(text.match(LATIN_WORD) ?? []);

const hasSmalltalk = (text: string, words: Set<string>): boolean =>
  SMALLTALK_WORDS.some((marker) =>
    marker.includes(" ") ? text.includes(marker) : words.has(marker),
  ) || ARABIC_SMALLTALK_MARKERS.some((marker) => text.includes(marker));

const hasAction = (text: string, words: Set<string>): boolean =>
  FILE_EXTENSION.test(text) ||
  ACTION_WORDS.some((marker) => words.has(marker)) ||
  ARABIC_ACTION_MARKERS.some((marker) => text.includes(marker));

/**
 * "smalltalk" is the narrow, deliberate case: the message carries a greeting or
 * an identity/capability question and no file and no action word. Anything else
 * is a request and keeps the path it has today — the gate decides, not this.
 */
export function classifyChatIntent(text: string): ChatIntent {
  const normalised = normalise(text);
  if (!normalised) return "request";
  const words = latinWords(normalised);
  if (hasAction(normalised, words)) return "request";
  return hasSmalltalk(normalised, words) ? "smalltalk" : "request";
}

/** Lexi Small browser chat is not ready: one honest answer, no capability list. */
export const LEXI_SMALL_UNAVAILABLE =
  "Lexi Small chat is not available in this build yet. Upload a document and ask for a tool to run it, or come back when chat is ready.";

/** Pro document tasks a message can ask for, from its own words only. */
export type DocumentTask = "summarize" | "extract_tables" | "document_qa";

const SUMMARIZE_WORDS = [
  "summarize",
  "summarise",
  "summary",
  "tldr",
  "tl;dr",
  "recap",
  "abstract",
];
const SUMMARIZE_ARABIC = ["لخص", "تلخيص", "ملخص", "اختصر", "خلاصة"];
const TABLES_WORDS = ["table", "tables", "tabular", "spreadsheet"];
const TABLES_ARABIC = ["جدول", "جداول", "الجداول"];
const QA_WORDS = [
  "what",
  "which",
  "who",
  "when",
  "where",
  "why",
  "how",
  "does",
  "does the",
  "explain",
  "quote",
  "according",
  "document",
  "pdf",
  "page",
];
const QA_ARABIC = [
  "ماذا",
  "ما ",
  "متى",
  "أين",
  "من ",
  "كيف",
  "لماذا",
  "اقتبس",
  "اشرح",
  "الوثيقة",
  "المستند",
  "الملف",
  "صفحة",
];

/** Which document task the message asks for, or null when it asks none. */
export function classifyDocumentTask(text: string): DocumentTask | null {
  const normalised = normalise(text);
  if (!normalised) return null;
  const words = latinWords(normalised);
  // Greetings and small talk stay conversation, never a document task.
  if (hasSmalltalk(normalised, words)) return null;
  if (
    SUMMARIZE_WORDS.some((w) => words.has(w)) ||
    normalised.includes("tl;dr") ||
    normalised.includes("tldr") ||
    SUMMARIZE_ARABIC.some((m) => normalised.includes(m))
  ) {
    return "summarize";
  }
  if (
    TABLES_WORDS.some((w) => words.has(w)) ||
    TABLES_ARABIC.some((m) => normalised.includes(m))
  ) {
    return "extract_tables";
  }
  if (
    QA_WORDS.some((w) =>
      w.includes(" ") ? normalised.includes(w) : words.has(w),
    ) ||
    QA_ARABIC.some((m) => normalised.includes(m))
  ) {
    return "document_qa";
  }
  return null;
}
