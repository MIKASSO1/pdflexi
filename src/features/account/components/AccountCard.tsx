import { BORDER, CARD } from "./accountStyles";

export function Card({ children }: { children: React.ReactNode }) {
  return (
    <section
      style={{
        background: CARD,
        border: `1px solid ${BORDER}`,
        borderRadius: "14px",
        padding: "18px",
      }}
    >
      {children}
    </section>
  );
}
