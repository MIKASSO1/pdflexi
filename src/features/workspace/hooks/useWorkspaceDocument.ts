import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

// Phone detection that does not wait for the resize effect: a file handed over from
// the homepage lands while wsNarrow is still false, so the chat panel must win by width.
const isPhoneWidth = () => window.innerWidth < 900;

/**
 * The open document: the PDF and its rendered pages, the text of a text file, zoom and
 * fit, the current page, hidden/locked pages and the progressive render pipeline.
 */
export function useWorkspaceDocument({
  docScrollRef,
  setFileName,
  onPickChat,
  isNarrow,
  resetSelection,
}: {
  docScrollRef: RefObject<HTMLDivElement | null>;
  setFileName: (name: string | null) => void;
  onPickChat: () => void;
  isNarrow: () => boolean;
  resetSelection: () => void;
}) {
  const [pdfFile, setPdfFile] = useState<any | null>(null);
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [docText, setDocText] = useState("");
  const [docZoom, setDocZoom] = useState(30); // WORKSPACE ONLY - EDIT 1: first appearance = 30% (small), user zooms in if they want
  const [docLive, setDocLive] = useState(true);
  const [goToPageInput, setGoToPageInput] = useState<string | null>(null);
  const [hiddenPages, setHiddenPages] = useState<number[]>([]);
  const [lockedPages, setLockedPages] = useState<number[]>([]);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [extraPages, setExtraPages] = useState<number>(0);
  const [wsAttached, setWsAttached] = useState<string | null>(null);
  const docUploadRef = useRef<HTMLInputElement>(null);

  // WORKSPACE ONLY - EDIT 2: jump directly to page N (1-based). Clamps to 1..total, scrolls that page into view.
  const goToPage = (n: number) => {
    const total = pdfPages.length > 0 ? pdfPages.length : extraPages;
    const clamped = Math.min(Math.max(1, Math.floor(n) || 1), total);
    setSelectedPage(clamped - 1);
    setGoToPageInput("");
    setTimeout(() => {
      const container: any = (docScrollRef as any)?.current;
      if (!container) return;
      const el = container.querySelector(
        `[data-doc-page="${clamped - 1}"]`,
      ) as any;
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  // Real PDF rendering — progressive: first 5 pages instantly, rest in background chunks (fixes 120-page 60s freeze).
  useEffect(() => {
    if (!pdfFile) return;
    let cancelled = false;
    setPdfLoading(true);
    setPdfError("");
    const renderPdf = async () => {
      try {
        const pdfjsLib = { getDocument, GlobalWorkerOptions };
        const buf = await pdfFile.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        // FIX-MOBILE-ONLY: phones NEVER use these JPEGs — they display SharpPdfCanvas (vector) instead.
        // Old code still rendered 120 JPEGs on phones (wasted) + 120 vector pages (heavy) = 1 min + freeze.
        // Now on phones: only count pages, show placeholders instantly, vector renders only visible pages.
        if (window.innerWidth < 900) {
          const totalMobile = pdf.numPages;
          setPdfPages(
            Array.from({ length: totalMobile }, () => "MOBILE_VECTOR"),
          );
          setPdfLoading(false);
          return;
        }
        // FIX-PERF-120PAGES: old code rendered ALL pages at 4x to PNG, THEN showed anything.
        // 120 pages x 4x = ~120 huge canvases + huge PNG strings = ~60s freeze. New: progressive.
        // 1) First 5 pages fast (scale 2 desktop / 1.5 phone, JPEG 0.85 = ~5x lighter than PNG), show them at once.
        // 2) Rest in background, 5 pages per chunk, yielding to UI between chunks, appended as they finish.
        const renderScale = window.innerWidth < 900 ? 1.5 : 2;
        const renderOne = async (pageNum: number) => {
          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale: renderScale });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return "";
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          const url = canvas.toDataURL("image/jpeg", 0.85);
          canvas.width = 0;
          canvas.height = 0; // free canvas memory at once
          return url;
        };
        const yieldUI = () => new Promise<void>((r) => setTimeout(r, 0));
        const total = pdf.numPages;
        const firstBatch = Math.min(5, total);
        const firstUrls: string[] = [];
        for (let i = 1; i <= firstBatch; i++) {
          if (cancelled) return;
          const u = await renderOne(i);
          if (u) firstUrls.push(u);
          // Show page 1 as soon as it exists instead of waiting for the whole batch.
          if (i === 1 && firstUrls.length) {
            setPdfPages([...firstUrls]);
            setPdfLoading(false);
          }
        }
        if (cancelled) return;
        setPdfPages(firstUrls);
        setPdfLoading(false); // user can already edit page 1-5, no more full-screen wait
        // Background: remaining pages, 5 at a time
        for (let start = firstBatch + 1; start <= total; start += 5) {
          if (cancelled) return;
          const chunk: string[] = [];
          for (let i = start; i < Math.min(start + 5, total + 1); i++) {
            if (cancelled) return;
            const u = await renderOne(i);
            if (u) chunk.push(u);
          }
          if (cancelled) return;
          if (chunk.length) setPdfPages((prev) => [...prev, ...chunk]);
          await yieldUI();
        }
      } catch (e: any) {
        if (!cancelled)
          setPdfError(
            "Could not render this PDF in this preview. The real file still opens correctly on export.",
          );
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    };
    renderPdf();
    return () => {
      cancelled = true;
    };
  }, [pdfFile]);

  const loadFileForEdit = (f: any) => {
    const name = f.name || "";
    if (isNarrow() || isPhoneWidth()) onPickChat();
    setFileName(name);
    resetSelection();
    if (name.toLowerCase().endsWith(".pdf")) {
      setPdfFile(f);
      setPdfPages([]);
      setPdfError("");
      setDocText("");
    } else if (
      name.toLowerCase().endsWith(".txt") ||
      name.toLowerCase().endsWith(".rtf") ||
      name.toLowerCase().endsWith(".md") ||
      name.toLowerCase().endsWith(".json") ||
      name.toLowerCase().endsWith(".csv")
    ) {
      setPdfFile(null);
      setPdfPages([]);
      const r = new FileReader();
      r.onload = () => setDocText(String(r.result || ""));
      r.readAsText(f);
    } else {
      setPdfFile(null);
      setPdfPages([]);
      setDocText("");
    }
  };

  return {
    pdfFile,
    setPdfFile,
    pdfPages,
    setPdfPages,
    pdfLoading,
    setPdfLoading,
    pdfError,
    setPdfError,
    docText,
    setDocText,
    docZoom,
    setDocZoom,
    docLive,
    setDocLive,
    goToPageInput,
    setGoToPageInput,
    hiddenPages,
    setHiddenPages,
    lockedPages,
    setLockedPages,
    selectedPage,
    setSelectedPage,
    extraPages,
    setExtraPages,
    wsAttached,
    setWsAttached,
    docScrollRef,
    docUploadRef,
    goToPage,
    loadFileForEdit,
  };
}
