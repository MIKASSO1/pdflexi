import { useEffect, useState } from "react";

type Metrics = { top: number; left: number; height: number; offset: number; visible: boolean };

const THUMB_RATIO = 0.1;
const THICKNESS = 5;

function measure(el: HTMLElement): Metrics {
  const rect = el.getBoundingClientRect();
  let top = el.scrollTop;
  let max = el.scrollHeight - el.clientHeight;
  if (max <= 1) {
    const doc = document.scrollingElement as HTMLElement | null;
    if (doc) {
      top = doc.scrollTop;
      max = doc.scrollHeight - doc.clientHeight;
    }
  }
  const height = Math.max(1, Math.round(rect.height * THUMB_RATIO));
  const progress = max > 1 ? Math.min(1, Math.max(0, top / max)) : 0;
  return {
    top: rect.top,
    left: rect.right - THICKNESS,
    height,
    offset: Math.round((rect.height - height) * progress),
    visible: rect.width > 0 && rect.height > 0 && max > 1,
  };
}

function findSidebar(): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>(".leftSidebarScroll")).find(
      (node) => node.getBoundingClientRect().width > 0,
    ) ?? null
  );
}

function same(a: Metrics | null, b: Metrics | null) {
  if (!a || !b) return a === b;
  return a.top === b.top && a.left === b.left && a.height === b.height && a.offset === b.offset && a.visible === b.visible;
}

export function SidebarScrollBar() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [m, setM] = useState<Metrics | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = findSidebar();
      setEl((prev) => (prev === next ? prev : next));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  useEffect(() => {
    if (!el) {
      setM(null);
      return;
    }
    const update = () => {
      const next = measure(el);
      setM((prev) => (same(prev, next) ? prev : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    let frame = 0;
    const loop = () => {
      update();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resizeObserver.disconnect();
    };
  }, [el]);

  if (!el || !m || !m.visible) return null;

  return (
    <div
      aria-hidden="true"
      data-sidebar-scrollbar=""
      style={{
        position: "fixed",
        top: m.top,
        left: m.left,
        width: THICKNESS,
        height: m.height / THUMB_RATIO,
        background: "transparent",
        pointerEvents: "none",
        zIndex: 200,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: THICKNESS,
          height: m.height,
          background: "#7C3AED",
          borderRadius: 999,
          transform: `translateY(${m.offset}px)`,
          transition: "transform 80ms linear",
        }}
      />
    </div>
  );
}
