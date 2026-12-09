import { useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { saveGuestFile } from "./guestSession";

// File intake for the homepage upload card and chat composer: the chosen file,
// the message and tool waiting for it, and the pickers that feed them.
export function useFileIntake({ session }: { session: Session | null }) {
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // Mirror of pendingFile for effects that must read it without re-running on every file.
  const pendingFileRef = useRef<File | null>(null);
  const [pendingMsg, setPendingMsg] = useState<string | undefined>(undefined);
  const [fileName, setFileName] = useState("No file selected yet");
  const [dragOver, setDragOver] = useState(false);
  const [homePickerLoading, setHomePickerLoading] = useState(false); // HOMEPAGE ONLY — upload card: instant feedback while the native file picker opens.
  const fileRef = useRef<HTMLInputElement>(null);
  const chatFileRef = useRef<HTMLInputElement>(null);
  const pendingIntentRef = useRef<{
    name?: string;
    msg?: string;
    tool?: string;
  } | null>(null);
  // FIX-SPLIT-UPLOAD: Workspace mounts only when view === 'workspace', so the ref is
  // null while the homepage is visible. Hand the file to Workspace via props it
  // consumes on mount, instead of the (previously dropped) imperative ref call.
  // ORIGINAL BEHAVIOR: picking a file on the homepage only stages it (name + viewer
  // state) and does NOT navigate; the first chat message or tool click routes.
  const loadFileForEdit = (f: File) => {
    setFileName(f.name || "");
    setPendingFile(f);
    pendingFileRef.current = f;
    setPendingMsg(undefined);
    // GUEST: the bytes must survive a Google redirect, so keep them until a session exists.
    if (!session) void saveGuestFile(f);
    // Prefetch the workspace chunk while the user is still on the homepage, so the
    // editor (and its pdf.js dependency) is already downloaded when they open it.
    import("../features/workspace/Workspace").catch(() => {});
  };
  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) {
      if (f.name.toLowerCase().match(/\.(pdf|txt|rtf|md|json|csv)$/)) {
        loadFileForEdit(f);
      } else {
        alert("Unsupported file type. Try PDF, TXT, RTF, MD, JSON or CSV.");
      }
    }
  };
  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    setHomePickerLoading(false);
    const f = e.target.files?.[0];
    if (f) {
      if (f.name.toLowerCase().match(/\.(pdf|txt|rtf|md|json|csv)$/)) {
        loadFileForEdit(f);
      } else {
        alert("Unsupported file type. Try PDF, TXT, RTF, MD, JSON or CSV.");
      }
    }
  };
  const openHomePicker = () => {
    setHomePickerLoading(true);
    const onFocus = () => {
      window.removeEventListener("focus", onFocus);
      window.setTimeout(() => setHomePickerLoading(false), 400);
    };
    window.addEventListener("focus", onFocus);
    fileRef.current?.click();
    window.setTimeout(() => {
      window.removeEventListener("focus", onFocus);
      setHomePickerLoading(false);
    }, 60000);
  }; // HOMEPAGE ONLY
  return {
    pendingFile,
    setPendingFile,
    pendingFileRef,
    pendingMsg,
    setPendingMsg,
    fileName,
    setFileName,
    dragOver,
    setDragOver,
    homePickerLoading,
    setHomePickerLoading,
    fileRef,
    chatFileRef,
    pendingIntentRef,
    loadFileForEdit,
    handleDrop,
    handleFile,
    openHomePicker,
  };
}

export type FileIntakeState = ReturnType<typeof useFileIntake>;
