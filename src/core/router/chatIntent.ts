// Lexi Small's intent classifier. It decides one thing only: is this message a
// tool request (work done to a file) or conversation? It never generates an
// answer — conversation is answered by a real model call (see runChatTurn in
// setup.ts), free, with no gate and no run count. The workspace a message is
// typed in changes nothing: the placeholder "Ask Lexi to sign…" does not make
// a greeting a Sign request.
//
// Pure text in, pure text out — no model, no network, no state.

export type ChatIntent = "chat" | "request";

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

/**
 * Arabic markers match as substrings, because the language glues its prefixes
 * and suffixes on. Action verbs and tool operations only — a bare noun such as
 * "ملف" (file) or "مستند" (document) is not work being asked for; mentioning a
 * document is still conversation ("what about the PDF I have?").
 */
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
  "اكسل",
  "حذف",
  "ازالة",
  "ترتيب",
  "تدوير",
  "التقاط",
  "سيرة",
];

/** A real file name ("contract.pdf"), not a bare mention of a format ("a PDF I have"). */
const FILE_NAME = /\.(pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|gif|txt|rtf|json)\b/i;

/** Lower case, drop Arabic diacritics and tatweel, and bring the Latin words out. */
const normalise = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const latinWords = (text: string): Set<string> =>
  new Set(text.match(/[a-z]+/g) ?? []);

const hasAction = (text: string, words: Set<string>): boolean =>
  FILE_NAME.test(text) ||
  ACTION_WORDS.some((marker) => words.has(marker)) ||
  ARABIC_ACTION_MARKERS.some((marker) => text.includes(marker));

/**
 * "request" is the narrow, deliberate case: the message carries an action word
 * or a file name. Everything else is conversation for the model — including
 * general questions with no file and no tool action.
 */
export function classifyChatIntent(text: string): ChatIntent {
  const normalised = normalise(text);
  if (!normalised) return "request";
  return hasAction(normalised, latinWords(normalised)) ? "request" : "chat";
}
