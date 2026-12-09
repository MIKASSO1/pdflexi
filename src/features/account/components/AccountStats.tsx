import type { UsagePoint } from "../../../lib/accountData";
import { ACCENT, MUTED } from "./accountStyles";

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "grid", gap: "4px" }}>
      <span style={{ fontSize: "11.5px", color: MUTED }}>{label}</span>
      <span style={{ fontSize: "20px", fontWeight: 700 }}>{value}</span>
    </div>
  );
}

export function Row({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: "12px",
        flexWrap: "wrap",
      }}
    >
      <span style={{ color: MUTED }}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** Area+line SVG chart over the real per-day usage points (oldest → newest). */
export function UsageChart({ points }: { points: UsagePoint[] }) {
  if (points.length < 2) return null;
  const w = 640;
  const h = 200;
  const pad = { top: 14, right: 8, bottom: 26, left: 8 };
  const max = Math.max(...points.map((p) => p.credits_used), 1);
  const x = (i: number) =>
    pad.left + (i / (points.length - 1)) * (w - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - v / max) * (h - pad.top - pad.bottom);
  const line = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.credits_used).toFixed(1)}`,
    )
    .join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${h - pad.bottom} L${x(0).toFixed(1)},${h - pad.bottom} Z`;
  const fmt = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: "100%", height: "auto", display: "block" }}
      role="img"
      aria-label={`Credit usage over the last ${points.length} days, peak ${max} credits in one day`}
    >
      <path d={area} fill="rgba(124,58,237,0.18)" />
      <path
        d={line}
        fill="none"
        stroke={ACCENT}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <text x={x(0)} y={h - 8} fontSize="11" fill={MUTED}>
        {fmt(points[0].day)}
      </text>
      <text
        x={x(points.length - 1)}
        y={h - 8}
        fontSize="11"
        fill={MUTED}
        textAnchor="end"
      >
        {fmt(points[points.length - 1].day)}
      </text>
    </svg>
  );
}

export function csvDownload(name: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
