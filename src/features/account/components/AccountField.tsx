import { MUTED } from "./accountStyles";

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label style={{ display: "grid", gap: "6px" }}>
      <span style={{ fontSize: "12px", color: MUTED, fontWeight: 600 }}>
        {label}
      </span>
      {children}
    </label>
  );
}
