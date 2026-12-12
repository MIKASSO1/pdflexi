// AES-256 needs a writer that pdf-lib 1.17 does not have, so the password operations use
// the encryption-capable fork @cantoo/pdf-lib 2.11. The two are separate packages with
// their own classes, and PDFDict.get compares keys by identity: a PDFName made by one
// library never matches a dictionary built by the other. Every @cantoo import and every
// place the two libraries meet lives in this file; the rest of the engine sees pdf-lib only.
import type {
  PDFArray as SecureArray,
  PDFContext as SecureContext,
  PDFDict as SecureDict,
  PDFDocument as SecureDocument,
  PDFObject as SecureObject,
  PDFRef as SecureRef,
} from "@cantoo/pdf-lib";

type SecureModule = typeof import("@cantoo/pdf-lib");

// Lazy, so the fork is a separate chunk rather than part of the main bundle.
const loadSecure = (): Promise<SecureModule> => import("@cantoo/pdf-lib");

// A password operation that cannot finish says why in a code the contract understands.
export class PdfCryptoError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PdfCryptoError";
    this.code = code;
  }
}

const messageOf = (cause: unknown, fallback: string): string =>
  cause instanceof Error ? cause.message : fallback;

// Document-level trees a page copy drops; they are carried over explicitly.
export const DOCUMENT_TREES = [
  "Outlines",
  "Names",
  "AcroForm",
  "StructTreeRoot",
] as const;
export type DocumentTree = (typeof DOCUMENT_TREES)[number];

const openWith = async (
  module: SecureModule,
  bytes: Uint8Array,
  options: Parameters<SecureModule["PDFDocument"]["load"]>[1],
): Promise<SecureDocument> => {
  try {
    return await module.PDFDocument.load(bytes, options);
  } catch (cause) {
    throw new PdfCryptoError(
      "unreadable_pdf",
      messageOf(cause, "a file could not be read as a PDF"),
    );
  }
};

export type ProtectOptions = { password: string; ownerPassword: string };
export type ProtectOutcome = { bytes: Uint8Array; warnings: string[] };

export const protectPdf = async (
  bytes: Uint8Array,
  { password, ownerPassword }: ProtectOptions,
): Promise<ProtectOutcome> => {
  const module = await loadSecure();
  const doc = await openWith(module, bytes, { ignoreEncryption: true });
  if (doc.isEncrypted) {
    throw new PdfCryptoError(
      "already_encrypted",
      "this PDF is already password protected, so nothing was changed",
    );
  }

  const total = doc.getPageCount();
  if (total === 0) {
    throw new PdfCryptoError(
      "empty_document",
      "this PDF has no pages to protect",
    );
  }
  try {
    doc.encrypt({ userPassword: password, ownerPassword });
  } catch (cause) {
    throw new PdfCryptoError(
      "encryption_failed",
      messageOf(cause, "the document could not be encrypted"),
    );
  }

  const sealed = await doc.save();
  if (sealed.length === 0) {
    throw new PdfCryptoError(
      "empty_output",
      "the protected document came back empty",
    );
  }

  let opened: SecureDocument;
  try {
    opened = await module.PDFDocument.load(sealed, { password });
  } catch {
    throw new PdfCryptoError(
      "encryption_failed",
      "the protected file did not open with the password it was saved with",
    );
  }
  if (opened.getPageCount() !== total) {
    throw new PdfCryptoError(
      "page_count_mismatch",
      `the output has ${opened.getPageCount()} pages, expected ${total}`,
    );
  }
  try {
    await module.PDFDocument.load(sealed, {
      ignoreEncryption: true,
      password: "wrong-password-check",
    });
    throw new PdfCryptoError(
      "encryption_failed",
      "the protected file opened with a password that is not the one it was saved with",
    );
  } catch (cause) {
    // expected: the file must refuse a password it was not saved with
    if (cause instanceof PdfCryptoError) throw cause;
  }

  return {
    bytes: sealed,
    warnings:
      ownerPassword === password
        ? [
            "the owner password is the same as the opening password; pass ownerPassword to keep the two apart",
          ]
        : [
            "a separate owner password was set: rights changes need it, opening does not",
          ],
  };
};

// A tree points at its children by ref, so moving it into the fresh document means copying
// every reachable object and remapping those refs. Every class checked here comes from the
// same fork that produced the value, which is why both classes are taken from `module`.
const deepCopyInto = (
  value: SecureObject,
  from: SecureContext,
  to: SecureContext,
  module: SecureModule,
  seen = new Map<string, SecureObject>(),
): SecureObject => {
  if (value instanceof module.PDFRef) {
    const key = (value as SecureRef).toString();
    const already = seen.get(key);
    if (already) return already;
    const copied = to.nextRef();
    seen.set(key, copied);
    const target = from.lookup(value as SecureRef);
    to.assign(
      copied,
      target === undefined
        ? value
        : deepCopyInto(target, from, to, module, seen),
    );
    return copied;
  }
  if (value instanceof module.PDFDict) {
    const out = to.obj({});
    for (const [key, entry] of (value as SecureDict).entries()) {
      out.set(key, deepCopyInto(entry, from, to, module, seen));
    }
    return out;
  }
  if (value instanceof module.PDFArray) {
    const out = to.obj([]);
    for (const entry of (value as SecureArray).asArray()) {
      out.push(deepCopyInto(entry, from, to, module, seen));
    }
    return out;
  }
  return value;
};

// ---- carrying document-level trees across the page copy -------------------------------
//
// A page copy takes the pages and nothing that hangs off the catalog. Each tree below is
// copied into the new document on its own, and each checks that what it expected to arrive
// is still there afterwards: a tree that arrives half-copied is worse than one reported
// as left behind, because the file then looks complete and is not.

const dictOf = (
  value: SecureObject | undefined,
  module: SecureModule,
): SecureDict | undefined =>
  value instanceof module.PDFDict ? (value as SecureDict) : undefined;

const countUnder = (
  dict: SecureDict | undefined,
  key: string,
  module: SecureModule,
): number => {
  const value = dict?.lookup(module.PDFName.of(key));
  if (value instanceof module.PDFArray) return (value as SecureArray).size();
  return value === undefined ? 0 : 1;
};

type TreeShape = { what: string; count: number };

const copyTree = (
  tree: DocumentTree,
  source: SecureDocument,
  out: SecureDocument,
  module: SecureModule,
  shapeOf: (dict: SecureDict) => TreeShape,
): SecureRef | undefined => {
  const entry = dictOf(source.catalog.lookup(module.PDFName.of(tree)), module);
  if (!entry) return undefined;

  const ref = out.context.register(
    deepCopyInto(entry, source.context, out.context, module),
  );
  const copied = dictOf(out.context.lookup(ref), module);
  const before = shapeOf(entry);
  const after = copied ? shapeOf(copied) : { what: before.what, count: 0 };
  if (after.count !== before.count) {
    throw new PdfCryptoError(
      "tree_copy_failed",
      `${tree} lost ${before.what}: ${after.count} of ${before.count} arrived in the unlocked file`,
    );
  }
  out.catalog.set(module.PDFName.of(tree), ref);
  return ref;
};

const copyOutlines = (
  source: SecureDocument,
  out: SecureDocument,
  module: SecureModule,
) =>
  copyTree("Outlines", source, out, module, (dict) => ({
    what: "outline links",
    count: countUnder(dict, "First", module) + countUnder(dict, "Last", module),
  }));

// Name trees (destinations, embedded files, javascript) are a dict of trees, so the check
// counts the trees themselves rather than their contents.
const copyNames = (
  source: SecureDocument,
  out: SecureDocument,
  module: SecureModule,
) =>
  copyTree("Names", source, out, module, (dict) => ({
    what: "name trees",
    count: dict.entries().filter(([, value]) => value !== undefined).length,
  }));

const copyAcroForm = (
  source: SecureDocument,
  out: SecureDocument,
  module: SecureModule,
) =>
  copyTree("AcroForm", source, out, module, (dict) => ({
    what: "form fields",
    count: countUnder(dict, "Fields", module),
  }));

const copyStructTree = (
  source: SecureDocument,
  out: SecureDocument,
  module: SecureModule,
) =>
  copyTree("StructTreeRoot", source, out, module, (dict) => ({
    what: "structure kids",
    count: countUnder(dict, "K", module),
  }));

const TREE_COPIERS: Record<
  DocumentTree,
  (
    source: SecureDocument,
    out: SecureDocument,
    module: SecureModule,
  ) => SecureRef | undefined
> = {
  Outlines: copyOutlines,
  Names: copyNames,
  AcroForm: copyAcroForm,
  StructTreeRoot: copyStructTree,
};

export type UnlockOutcome = {
  bytes: Uint8Array;
  keptTrees: DocumentTree[];
  leftBehind: DocumentTree[];
};

export const unlockPdf = async (
  bytes: Uint8Array,
  password: string,
): Promise<UnlockOutcome> => {
  const module = await loadSecure();
  const raw = await openWith(module, bytes, { ignoreEncryption: true });
  if (!raw.isEncrypted) {
    throw new PdfCryptoError(
      "not_encrypted",
      "this PDF is not password protected, so there is nothing to remove",
    );
  }

  let source: SecureDocument;
  try {
    source = await module.PDFDocument.load(bytes, { password });
  } catch (cause) {
    const message = messageOf(cause, "");
    if (/password/i.test(message)) {
      throw new PdfCryptoError(
        "wrong_password",
        "the password did not open this PDF",
      );
    }
    throw new PdfCryptoError(
      "unreadable_pdf",
      messageOf(cause, "a file could not be read as a PDF"),
    );
  }

  const total = source.getPageCount();
  if (total === 0) {
    throw new PdfCryptoError(
      "empty_document",
      "this PDF has no pages to unlock",
    );
  }

  let sealed: Uint8Array;
  const keptTrees: DocumentTree[] = [];
  try {
    // The decrypted pages go into a fresh document: saving the decrypted context directly
    // keeps the source encryption dictionary and the file stays locked.
    const out = await module.PDFDocument.create();
    const pages = await out.copyPages(source, source.getPageIndices());
    for (const page of pages) out.addPage(page);
    for (const tree of DOCUMENT_TREES) {
      if (!TREE_COPIERS[tree](source, out, module)) continue;
      keptTrees.push(tree);
    }
    sealed = await out.save();
  } catch (cause) {
    if (cause instanceof PdfCryptoError) throw cause;
    throw new PdfCryptoError(
      "unreadable_pdf",
      messageOf(cause, "a file could not be read as a PDF"),
    );
  }
  if (sealed.length === 0) {
    throw new PdfCryptoError(
      "empty_output",
      "the unlocked document came back empty",
    );
  }

  let check: SecureDocument;
  try {
    check = await module.PDFDocument.load(sealed);
  } catch {
    throw new PdfCryptoError(
      "unlock_failed",
      "the output still asks for a password, so it was not saved",
    );
  }
  if (check.getPageCount() !== total) {
    throw new PdfCryptoError(
      "page_count_mismatch",
      `the output has ${check.getPageCount()} pages, expected ${total}`,
    );
  }

  return {
    bytes: sealed,
    keptTrees,
    leftBehind: DOCUMENT_TREES.filter((tree) => !keptTrees.includes(tree)),
  };
};
