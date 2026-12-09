import type { CSSProperties } from "react";

export const PAGE = "#0B0B0F";
export const CARD = "#16161D";
export const BORDER = "#2A2A36";
export const TEXT = "#F4F4F5";
export const MUTED = "#A1A1AA";
export const ACCENT = "#7C3AED";

export const inputStyle: CSSProperties = {
  background: "#0F0F14",
  border: `1px solid ${BORDER}`,
  borderRadius: "9px",
  color: TEXT,
  fontFamily: "inherit",
  fontSize: "13.5px",
  padding: "10px 12px",
  width: "100%",
};

export const buttonStyle: CSSProperties = {
  background: ACCENT,
  border: "none",
  borderRadius: "9px",
  color: "#FFFFFF",
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: "13px",
  fontWeight: 600,
  padding: "10px 16px",
};

export const tableHeadStyle: CSSProperties = {
  textAlign: "left",
  fontSize: "11px",
  color: MUTED,
  fontWeight: 600,
  padding: "8px 10px",
  borderBottom: `1px solid ${BORDER}`,
  whiteSpace: "nowrap",
};

export const tableCellStyle: CSSProperties = {
  fontSize: "12.5px",
  padding: "9px 10px",
  borderBottom: `1px solid ${BORDER}`,
  whiteSpace: "nowrap",
};

export const cellStyle: CSSProperties = {
  padding: "10px 12px",
  borderBottom: `1px solid ${BORDER}`,
  fontSize: "12.5px",
  textAlign: "left",
  color: TEXT,
};

export const headCellStyle: CSSProperties = {
  ...cellStyle,
  fontSize: "11px",
  letterSpacing: "0.06em",
  color: MUTED,
  textTransform: "uppercase",
};

export const ghostButtonStyle: CSSProperties = {
  ...buttonStyle,
  background: "transparent",
  border: `1px solid ${BORDER}`,
  color: TEXT,
  padding: "7px 12px",
};
