import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/**
 * Panel layout: which panel a phone shows, whether the row is narrow, the divider
 * width, the drag handle and the visual fit scale. No document or chat state here.
 */
export function useWorkspaceLayout({
  docScrollRef,
  containerRef,
}: {
  docScrollRef: RefObject<HTMLDivElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const [wsMobileTab, setWsMobileTab] = useState<"doc" | "lexi" | "queue">(
    "doc",
  ); // phone only: which panel is visible
  const [wsNarrow, setWsNarrow] = useState(false); // workspace only: <900px => one panel at a time, document 100%
  const [leftWidth, setLeftWidth] = useState(40);
  const [isDragging, setIsDragging] = useState(false);
  const [autoFit, setAutoFit] = useState(1); // desktop 1, phone/tablet <1 — scales page visually, never reflows text
  const narrowRef = useRef(false);

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return;
      const r = containerRef.current.getBoundingClientRect();
      setLeftWidth(
        Math.min(60, Math.max(25, ((e.clientX - r.left) / r.width) * 100)),
      );
    };
    const up = () => setIsDragging(false);
    if (isDragging) {
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    }
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, [isDragging, containerRef]);

  useEffect(() => {
    const el = docScrollRef.current;
    if (!el) return;
    const update = () => {
      // Workspace only: desktop => 1 (zoom is exactly docZoom, stable). Phone => fit to window, never reflow.
      const ww = el.clientWidth || window.innerWidth;
      const s = ww > 900 ? 1 : Math.min(1, Math.max(0.35, (ww - 32) / 580));
      setAutoFit(s);
      // Workspace narrow detection: container width < 900 => stacked layout (document 100%, queue below, never squeezed)
      const cw = (containerRef.current as any)?.clientWidth || ww;
      narrowRef.current = cw < 900;
      setWsNarrow(cw < 900);
    };
    update();
    const ro = (window as any).ResizeObserver
      ? new (window as any).ResizeObserver(update)
      : null;
    if (ro) {
      ro.observe(el);
      if (containerRef.current) ro.observe(containerRef.current);
    }
    window.addEventListener("resize", update);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [docScrollRef, containerRef]);

  return {
    wsMobileTab,
    setWsMobileTab,
    wsNarrow,
    narrowRef,
    leftWidth,
    setLeftWidth,
    isDragging,
    setIsDragging,
    autoFit,
    containerRef,
  };
}
