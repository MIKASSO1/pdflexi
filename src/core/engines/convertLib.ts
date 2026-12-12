// The single library boundary for the convert engine. Every import that reads or
// writes an archive or a document format goes here and nowhere else, the same rule
// pdfCrypto.ts applies to @cantoo/pdf-lib. Step 2 fills in the readers; for now the
// surface exists so the engine, its tests and its docs can lean on one place.

export { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

export type ConvertInput = { name?: string; bytes: Uint8Array };

export type ConvertError = { code: string; message: string };

export const convertFailed = (
  code: string,
  message: string,
): { ok: false; verified: false; outputs: never[]; error: ConvertError } => ({
  ok: false,
  verified: false,
  outputs: [],
  error: { code, message },
});

export const CONVERT_OPS = [
  "pdfToWord",
  "wordToPdf",
  "pdfToExcel",
  "excelToPdf",
] as const;

export type ConvertOp = (typeof CONVERT_OPS)[number];

export const isConvertOp = (op: string | null | undefined): op is ConvertOp =>
  !!op && (CONVERT_OPS as readonly string[]).includes(op);
