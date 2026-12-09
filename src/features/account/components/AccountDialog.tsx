import { BORDER, CARD, TEXT } from "./accountStyles";

export function Scrim({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        zIndex: 300,
        display: "grid",
        placeItems: "center",
        padding: "20px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          background: CARD,
          border: `1px solid ${BORDER}`,
          borderRadius: "14px",
          padding: "22px",
          width: "100%",
          maxWidth: "400px",
          display: "grid",
          gap: "12px",
          fontFamily: "Inter, system-ui, sans-serif",
          color: TEXT,
        }}
      >
        {children}
      </div>
    </div>
  );
}
