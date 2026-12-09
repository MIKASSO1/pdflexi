import { useEffect, useState } from "react";
import { chatPlaceholders } from "../../data/showcase";

// Typewriter for the homepage chat placeholder. One timer at a time, cleared on
// every change; the loop index only moves once the placeholder is fully erased.
export function useTypewriter() {
  const [typedText, setTypedText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [loopNum, setLoopNum] = useState(0);
  useEffect(() => {
    const current = chatPlaceholders[loopNum % chatPlaceholders.length];
    let timeout: ReturnType<typeof setTimeout> | undefined;
    if (!isDeleting && typedText.length < current.length) {
      timeout = setTimeout(
        () => setTypedText(current.slice(0, typedText.length + 1)),
        70,
      );
    } else if (!isDeleting && typedText.length === current.length) {
      timeout = setTimeout(() => setIsDeleting(true), 2800);
    } else if (isDeleting && typedText.length > 0) {
      timeout = setTimeout(
        () => setTypedText(current.slice(0, typedText.length - 1)),
        28,
      );
    } else if (isDeleting && typedText.length === 0) {
      timeout = setTimeout(() => {
        setIsDeleting(false);
        setLoopNum((l) => l + 1);
      }, 600);
    }
    return () => clearTimeout(timeout);
  }, [typedText, isDeleting, loopNum]);
  return { typedText, isDeleting, loopNum };
}

export type TypewriterState = ReturnType<typeof useTypewriter>;
