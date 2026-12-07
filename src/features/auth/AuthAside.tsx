import { initials, type Testimonial } from "../../data/testimonials";

const AVATAR_TONES = [
  "linear-gradient(135deg, #7c3aed, #4c1d95)",
  "linear-gradient(135deg, #0ea5e9, #1e3a8a)",
  "linear-gradient(135deg, #10b981, #064e3b)",
  "linear-gradient(135deg, #f59e0b, #7c2d12)",
  "linear-gradient(135deg, #ec4899, #831843)",
  "linear-gradient(135deg, #8b5cf6, #312e81)",
];

function toneFor(name: string): string {
  let sum = 0;
  for (const char of name) sum += char.charCodeAt(0);
  return AVATAR_TONES[sum % AVATAR_TONES.length]!;
}

/** The right-hand column of the sign-in sheet: one user voice per opening. */
export default function AuthAside({
  testimonial,
}: {
  testimonial: Testimonial;
}) {
  return (
    <aside className="authAside">
      <p className="authAsideEyebrow">What people do with PDFlexi</p>
      <figure className="authAsideFigure">
        <span className="authAsideQuoteMark" aria-hidden="true">
          &ldquo;
        </span>
        <blockquote className="authAsideQuote">{testimonial.quote}</blockquote>
        <figcaption className="authAsideAuthor">
          <span
            className="authAsideAvatar"
            style={{ background: toneFor(testimonial.name) }}
            aria-hidden="true"
          >
            {initials(testimonial.name)}
          </span>
          <span className="authAsideMeta">
            <span className="authAsideName">{testimonial.name}</span>
            <span className="authAsideRole">{testimonial.role}</span>
          </span>
        </figcaption>
      </figure>
    </aside>
  );
}
