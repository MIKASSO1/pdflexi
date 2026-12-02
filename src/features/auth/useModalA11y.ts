import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Escape to close, Tab kept inside the sheet, focus returned to the opener. */
export function useModalA11y(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const opened = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const node = ref.current;

    const items = () =>
      Array.from(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.offsetParent !== null);

    // Move the caret into the sheet once, when it opens. A later re-render (a parent
    // state change, a resize) must never pull it back out of a field the user is in.
    if (!opened.current) {
      opened.current = true;
      opener.current = document.activeElement as HTMLElement | null;
      if (!node?.contains(document.activeElement)) {
        const preferred = node?.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0];
        preferred?.focus();
      }
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = items();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // No body scroll lock: locking changes the fixed homepage layout underneath
    // the sheet, which shifted the page into overlaps. The overlay covers it.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, ref]);

  // Focus goes back to the opener only when the sheet really closes.
  useEffect(() => {
    if (!active) return;
    return () => {
      opened.current = false;
      const target = opener.current;
      opener.current = null;
      target?.focus?.();
    };
  }, [active]);
}
