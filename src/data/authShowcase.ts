export type AuthShowcaseItem = {
  /** Short service code shown inside the badge: OCR, MRG, SUM… */
  code: string;
  /** One sentence about what the service does, shown as the main line. */
  sentence: string;
  /** The service name under the sentence. */
  label: string;
};

// Ten things the site can do, shown one at a time beside the sign-in form so a
// first-time visitor learns what PDFlexi offers without reading a tour.
export const authShowcase: AuthShowcaseItem[] = [
  {
    code: "OCR",
    sentence: "Scan Arabic and English pages and get clean, searchable text in both.",
    label: "Arabic & English OCR",
  },
  {
    code: "MRG",
    sentence: "Merge two files, edit any page, convert to Excel, and email it in one request.",
    label: "Merge & Convert",
  },
  {
    code: "FMT",
    sentence: "Edit text, tables, and layout while keeping the original formatting intact.",
    label: "Preserve Formatting",
  },
  {
    code: "SUM",
    sentence: "Turn a 40-page report into a one-page summary in seconds.",
    label: "Smart Summary",
  },
  {
    code: "PRF",
    sentence: "Fix spelling, grammar, and punctuation in official letters before you send them.",
    label: "Proofreading",
  },
  {
    code: "CVT",
    sentence: "Convert PDFs to editable Word or Excel without breaking tables.",
    label: "PDF Conversion",
  },
  {
    code: "TRN",
    sentence: "Translate documents between Arabic, English, and French, layout preserved.",
    label: "Translation",
  },
  {
    code: "EXT",
    sentence: "Extract names, dates, and totals from invoices into a clean table.",
    label: "Data Extraction",
  },
  {
    code: "RW",
    sentence: "Rewrite paragraphs in a formal, academic, or simpler tone instantly.",
    label: "Rewriting",
  },
  {
    code: "FRM",
    sentence: "Fill, sign, and prepare forms ready to send, no printing needed.",
    label: "Form Filling",
  },
];

/** One item per page load: a different service each time the sheet opens. */
export function pickShowcase(
  list: AuthShowcaseItem[] = authShowcase,
  random = Math.random,
): AuthShowcaseItem {
  if (list.length === 0) return { code: "", sentence: "", label: "" };
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}
