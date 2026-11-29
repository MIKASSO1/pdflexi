export function MicButton({ recording, onClick, color, size = 36 }: { recording: boolean; onClick: () => void; color: string; size?: number }) {
  return (
    <button
      type="button"
      className={recording ? "chatMicBtn recording" : "chatMicBtn"}
      onClick={onClick}
      title={recording ? "Stop voice input" : "Voice input"}
      aria-label={recording ? "Stop voice input" : "Voice input"}
      aria-pressed={recording}
      style={{ width: `${size}px`, height: `${size}px`, borderRadius: "999px", background: "transparent", color: recording ? "#EF4444" : color, border: "none", cursor: "pointer", display: "grid", placeItems: "center", flexShrink: 0 }}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v1a7 7 0 0 1-14 0v-1" /><path d="M12 18v4" /></svg>
    </button>
  );
}

export function SpeechError({ message, onDismiss, light }: { message: string; onDismiss: () => void; light: boolean }) {
  return (
    <div role="status" style={{ display: "flex", alignItems: "flex-start", gap: "8px", background: light ? "#FFFBEB" : "rgba(245,158,11,0.12)", border: light ? "1px solid #FDE68A" : "1px solid rgba(245,158,11,0.25)", borderRadius: "10px", padding: "8px 10px", fontSize: "11.5px", lineHeight: 1.5, color: light ? "#92400E" : "#FCD34D", marginBottom: "8px" }}>
      <span style={{ flex: 1 }}>{message}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message" style={{ border: "none", background: "transparent", color: "inherit", cursor: "pointer", fontSize: "13px", lineHeight: 1, padding: "0 2px" }}>✕</button>
    </div>
  );
}
