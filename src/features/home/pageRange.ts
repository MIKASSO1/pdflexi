// Reads what the split prompt gets back: empty means one PDF per page, "3" one page,
// "2-5" a range. Anything else, or a page the file does not have, cancels the run.
export type SplitSelection =
  | { mode: "each" }
  | { mode: "ranges"; pages: number[] | { from: number; to: number } };

const PAGE = /^(\d{1,4})$/;
const SPAN = /^(\d{1,4})\s*-\s*(\d{1,4})$/;

export function parsePageRange(
  input: string,
  pageCount: number,
): SplitSelection | null {
  const value = input.trim();
  if (value.length === 0) return { mode: "each" };

  const page = PAGE.exec(value);
  if (page) {
    const number = Number(page[1]);
    return number >= 1 && number <= pageCount
      ? { mode: "ranges", pages: [number] }
      : null;
  }

  const span = SPAN.exec(value);
  if (span) {
    const from = Number(span[1]);
    const to = Number(span[2]);
    return from >= 1 && from <= to && to <= pageCount
      ? { mode: "ranges", pages: { from, to } }
      : null;
  }

  return null;
}

export function splitFileNames(
  selection: SplitSelection,
  pageCount: number,
  base: string,
): string[] {
  if (selection.mode === "each") {
    return Array.from(
      { length: pageCount },
      (_, index) => `${base}-page-${index + 1}.pdf`,
    );
  }
  if (Array.isArray(selection.pages))
    return [`pages-${selection.pages[0]}.pdf`];
  return [`pages-${selection.pages.from}-${selection.pages.to}.pdf`];
}
