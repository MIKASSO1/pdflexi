import { useCallback, useEffect, useRef, useState } from "react";

const MIC_HELP =
  "Voice needs the microphone. Tap the lock icon next to the address, allow Microphone, then tap the mic again.";
const UNSUPPORTED = "This browser can't turn speech into text. Try Chrome or Safari on your phone.";
const NO_MIC = "No microphone was found. Check that one is connected, then try again.";
const NETWORK = "The speech service can't be reached right now. Check your connection and try again.";
const STOPPED = "Recording stopped. Tap the mic to try again.";

export type SpeechToText = {
  recording: boolean;
  error: string | null;
  dismissError: () => void;
  toggle: (currentText: string) => void;
  stop: () => void;
  noteEdit: (value: string) => void;
};

type Options = {
  getText: () => string;
  setText: (value: string) => void;
};

// Shared by the homepage chat and the workspace chat so both behave the same.
export function useSpeechToText({ getText, setText }: Options): SpeechToText {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseRef = useRef("");
  const getTextRef = useRef(getText);
  getTextRef.current = getText;

  const dismissError = useCallback(() => setError(null), []);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try { rec.stop(); } catch { /* already stopped */ }
    }
    recognitionRef.current = null;
    setRecording(false);
  }, []);

  useEffect(() => stop, [stop]);

  const noteEdit = useCallback((value: string) => {
    if (recognitionRef.current) baseRef.current = value;
  }, []);

  const toggle = useCallback((currentText: string) => {
    if (recognitionRef.current) {
      stop();
      return;
    }
    const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Recognition) {
      setError(UNSUPPORTED);
      return;
    }
    setError(null);

    const begin = () => {
      const rec = new Recognition();
      rec.lang = navigator.language || "en-US";
      rec.continuous = true;
      rec.interimResults = true;
      baseRef.current = currentText;
      rec.onresult = (event: any) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal) baseRef.current = `${baseRef.current} ${result[0].transcript}`.trim();
          else interim += result[0].transcript;
        }
        setText(`${baseRef.current} ${interim}`.trim());
      };
      rec.onerror = (event: any) => {
        if (event.error === "no-speech" || event.error === "aborted") return;
        if (event.error === "not-allowed" || event.error === "service-not-allowed") setError(MIC_HELP);
        else if (event.error === "audio-capture") setError(NO_MIC);
        else if (event.error === "network") setError(NETWORK);
        else setError(STOPPED);
        stop();
      };
      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
          setRecording(false);
        }
      };
      try {
        rec.start();
        recognitionRef.current = rec;
        setRecording(true);
      } catch {
        setError(STOPPED);
      }
    };

    const media = navigator.mediaDevices;
    if (!media || !media.getUserMedia) {
      begin();
      return;
    }
    media.getUserMedia({ audio: true }).then((stream) => {
      stream.getTracks().forEach((track) => track.stop());
      begin();
    }).catch((err: any) => {
      const name = String(err?.name || "");
      setError(name === "NotFoundError" || name === "DevicesNotFoundError" ? NO_MIC : MIC_HELP);
    });
  }, [setText, stop]);

  return { recording, error, dismissError, toggle, stop, noteEdit };
}
