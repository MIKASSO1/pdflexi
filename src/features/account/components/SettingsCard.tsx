import type { ReactNode } from "react";
import { S } from "./SettingsFrame";

/**
 * One bordered settings panel: icon + title + description header, a body, and an optional
 * footer row split by a hairline. Matches the reference screen's card shape.
 */
export function SettingsCard({
  id,
  icon,
  title,
  description,
  action,
  children,
  footer,
}: {
  id?: string;
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section
      id={id}
      style={{
        background: S.card,
        border: `1px solid ${S.border}`,
        borderRadius: "14px",
        overflow: "hidden",
        marginBottom: "22px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          padding: "16px 18px",
          borderBottom: `1px solid ${S.divider}`,
          background: S.cardHead,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: "34px",
            height: "34px",
            flex: "0 0 34px",
            borderRadius: "10px",
            background: S.input,
            border: `1px solid ${S.border}`,
            display: "grid",
            placeItems: "center",
            color: S.text,
          }}
        >
          {icon}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: "14px", fontWeight: 600 }}>
            {title}
          </span>
          <span
            style={{
              display: "block",
              fontSize: "12.5px",
              color: S.muted,
              marginTop: "2px",
            }}
          >
            {description}
          </span>
        </span>
        {action}
      </div>
      <div style={{ padding: "18px" }}>{children}</div>
      {footer ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            justifyContent: "space-between",
            flexWrap: "wrap",
            padding: "14px 18px",
            borderTop: `1px solid ${S.divider}`,
          }}
        >
          {footer}
        </div>
      ) : null}
    </section>
  );
}
