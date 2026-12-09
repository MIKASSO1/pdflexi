import { MUTED } from "./accountStyles";

export function Notice({
  children,
  tone = "info",
}: {
  children: React.ReactNode;
  tone?: "info" | "error" | "ok";
}) {
  const color =
    tone === "error" ? "#FCA5A5" : tone === "ok" ? "#86EFAC" : MUTED;
  return (
    <p
      style={{ margin: 0, fontSize: "12.5px", color }}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </p>
  );
}
