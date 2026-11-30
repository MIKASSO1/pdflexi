type Props = {
  purpose: string;
  onChange: (value: string) => void;
  remember: boolean;
  onRemember: (value: boolean) => void;
};

const PURPOSES = [
  {
    id: "work",
    name: "For work",
    desc: "Reports, invoices, contracts and anything the office sends over.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      </svg>
    ),
  },
  {
    id: "personal",
    name: "For personal life",
    desc: "Rent, insurance, visas and the forms nobody enjoys filling in.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
      </svg>
    ),
  },
  {
    id: "school",
    name: "For school",
    desc: "Lecture notes, papers and reading you need to summarise fast.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z" />
        <path d="M4 5.5v15" />
      </svg>
    ),
  },
];

export default function PersonalPurposeStep({ purpose, onChange, remember, onRemember }: Props) {
  return (
    <div>
      <div className="authChoices" role="group" aria-label="What will you use PDFlexi for?">
        {PURPOSES.map((item) => (
          <button
            key={item.id}
            type="button"
            className="authChoice"
            aria-pressed={purpose === item.id}
            onClick={() => onChange(item.id)}
          >
            <span className="authChoiceIcon" aria-hidden="true">{item.icon}</span>
            <span className="authChoiceBody">
              <span className="authChoiceName">{item.name}</span>
              <span className="authChoiceDesc">{item.desc}</span>
            </span>
          </button>
        ))}
      </div>

      <label className="authCheck">
        <input type="checkbox" checked={remember} onChange={(event) => onRemember(event.target.checked)} />
        <span>Remember my preferences so Lexi answers in the right style next time.</span>
      </label>
    </div>
  );
}
