// Lexi Small: the free greeter answers conversation, not work. A chat message is
// only a tool request when it asks for something done to a file; a greeting, an
// identity question ("who are you"), small talk, thanks or "what can you do" is
// answered in the browser, in the user's language, with no gate, no run count and
// no call to the Pro pool. The workspace a message is typed in changes nothing:
// the placeholder "Ask Lexi to sign…" does not make a greeting a Sign request.
//
// Pure text in, pure text out — no model, no network, no state.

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

const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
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

const ARABIC_REPLY =
  "مرحبًا، أنا Lexi، المساعد المجاني داخل مساحة العمل. لست أداة مدفوعة: يمكنني دمج ملفات PDF وتقسيمها وضغطها وتحويلها وتدويرها وترتيب صفحاتها، وإضافة علامة مائية أو أرقام صفحات، وحمايتها أو فتحها، وتوقيعها، وتحرير نصها، والتعرف الضوئي على الحروف، واستخراج الصور والجداول وحجب بعض الأجزاء. أما أدوات Pro فهي منفصلة وتحتاج خطة Pro: تلخيص العقود وتحليل مخاطرها، تعبئة النماذج، ترجمة التصميم، مقارنة العقود، وأسئلة الاختبار. أرفق ملفك واذكر ما تريد عمله به، وسأبدأ.";

const FRENCH_REPLY =
  "Bonjour, je suis Lexi, l’assistante gratuite de cet espace de travail. Je ne suis pas un outil Pro : je fusionne, divise, compresse, convertis et fais pivoter les PDF, j’ajoute un filigrane ou une numérotation, je protège ou déverrouille, je signe, je modifie le texte, je fais de la reconnaissance de caractères et j’extrais images et tableaux. Les outils Pro sont à part et demandent une offre Pro : résumés de contrats, analyse des risques, formulaires, traduction de mise en page, comparaison de contrats et quiz. Joignez votre fichier et dites-moi ce qu’il faut faire.";

const ENGLISH_REPLY =
  "Hi — I’m Lexi, the free assistant inside this workspace. I’m not a Pro tool: I can merge, split, compress, convert, rotate and reorder PDFs, add a watermark or page numbers, protect or unlock, sign, edit the text, read scanned pages with OCR, and extract images and tables. Pro tools are separate and need a Pro plan: contract summaries and risk checks, form filling, layout translation, contract comparison and quizzes. Attach your file and say what to do with it, and I’ll start.";

const FRENCH_MARKERS = [
  "bonjour",
  "salut",
  "bonsoir",
  "merci",
  "qui es tu",
  "que peux tu",
  "comment vas tu",
  "comment allez",
];

/**
 * The greeter's answer in the user's language: Arabic script gets Arabic Fusha,
 * a French greeting gets French, everything else gets English. Null for a real
 * request, so the caller keeps the gate exactly as it was.
 */
export function lexiSmallReply(text: string): string | null {
  if (classifyChatIntent(text) !== "smalltalk") return null;
  if (ARABIC_SCRIPT.test(text)) return ARABIC_REPLY;
  const normalised = normalise(text);
  const words = latinWords(normalised);
  if (
    FRENCH_MARKERS.some((marker) =>
      marker.includes(" ") ? normalised.includes(marker) : words.has(marker),
    )
  )
    return FRENCH_REPLY;
  return ENGLISH_REPLY;
}
