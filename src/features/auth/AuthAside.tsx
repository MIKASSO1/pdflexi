import type { AuthShowcaseItem } from "../../data/authShowcase";

/** The right-hand column of the sign-in sheet: one service per page load. */
export default function AuthAside({ item }: { item: AuthShowcaseItem }) {
  return (
    <aside className="authAside">
      <p className="authAsideEyebrow">What you can do with PDFlexi</p>
      <div className="authAsideFigure" key={item.code}>
        <p className="authAsideSentence">{item.sentence}</p>
        <div className="authAsideAuthor">
          <span className="authAsideBadge" aria-hidden="true">
            {item.code}
          </span>
          <span className="authAsideLabel">{item.label}</span>
        </div>
      </div>
    </aside>
  );
}
