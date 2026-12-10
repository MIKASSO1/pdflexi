import { useRef, useState } from "react";

/**
 * The file queue: the names waiting, the real File objects behind them, which row menu
 * is open and the picker loading flag.
 */
export function useWorkspaceQueue() {
  const [queueFiles, setQueueFiles] = useState<string[]>([]);
  const [queueFileObjs, setQueueFileObjs] = useState<Record<string, any>>({});
  const [queueMenuOpen, setQueueMenuOpen] = useState<any>(null);
  const [queuePickerLoading, setQueuePickerLoading] = useState(false); // QUEUE ONLY
  const queueFileRef = useRef<HTMLInputElement>(null);

  const openQueuePicker = () => {
    setQueuePickerLoading(true);
    const onFocus = () => {
      window.removeEventListener("focus", onFocus);
      window.setTimeout(() => setQueuePickerLoading(false), 400);
    };
    window.addEventListener("focus", onFocus);
    queueFileRef.current?.click();
    window.setTimeout(() => {
      window.removeEventListener("focus", onFocus);
      setQueuePickerLoading(false);
    }, 60000);
  }; // QUEUE ONLY

  return {
    queueFiles,
    setQueueFiles,
    queueFileObjs,
    setQueueFileObjs,
    queueMenuOpen,
    setQueueMenuOpen,
    queuePickerLoading,
    setQueuePickerLoading,
    queueFileRef,
    openQueuePicker,
  };
}
