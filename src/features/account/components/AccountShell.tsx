import { MUTED, PAGE, TEXT } from "./accountStyles";

export function Shell({
  title,
  subtitle,
  onBack,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: PAGE,
        color: TEXT,
        fontFamily: "Inter, system-ui, sans-serif",
        padding: "28px 20px 64px",
      }}
    >
      <div style={{ maxWidth: "880px", margin: "0 auto" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            background: "none",
            border: "none",
            color: MUTED,
            fontSize: "13px",
            cursor: "pointer",
            padding: "4px 0",
            fontFamily: "inherit",
          }}
        >
          ← Back to site
        </button>
        <h1 style={{ fontSize: "24px", fontWeight: 700, margin: "14px 0 4px" }}>
          {title}
        </h1>
        {subtitle && (
          <p style={{ margin: 0, color: MUTED, fontSize: "13.5px" }}>
            {subtitle}
          </p>
        )}
        <div style={{ marginTop: "22px", display: "grid", gap: "14px" }}>
          {children}
        </div>
      </div>
    </main>
  );
}
