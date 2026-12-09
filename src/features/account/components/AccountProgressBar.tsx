import { ACCENT } from "./accountStyles";

export function ProgressBar({
  value,
  total,
}: {
  value: number;
  total: number;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div
      style={{
        height: "8px",
        background: "#0F0F14",
        borderRadius: "999px",
        overflow: "hidden",
      }}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        style={{
          width: `${pct}%`,
          height: "100%",
          background: ACCENT,
          borderRadius: "999px",
        }}
      />
    </div>
  );
}
