import { useEffect, useRef } from "react";

type Props = {
  interests: string[];
  onToggle: (value: string) => void;
  other: string;
  onOther: (value: string) => void;
  otherActive: boolean;
  onOtherActive: (value: boolean) => void;
};

const INTERESTS = [
  "Contracts & agreements",
  "Reports & presentations",
  "Invoices & billing",
  "Study & research",
  "HR documents",
  "Legal & compliance",
  "Marketing materials",
  "Technical documentation",
];

export default function InterestsStep({
  interests,
  onToggle,
  other,
  onOther,
  otherActive,
  onOtherActive,
}: Props) {
  const otherRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (otherActive) otherRef.current?.focus();
  }, [otherActive]);

  return (
    <div>
      <div className="authChips" role="group" aria-label="Fields of interest">
        {INTERESTS.map((item) => {
          const active = interests.includes(item);
          return (
            <button
              key={item}
              type="button"
              className="authChip"
              aria-pressed={active}
              onClick={() => onToggle(item)}
            >
              {item}
            </button>
          );
        })}
        <button
          type="button"
          className="authChip authChip--other"
          aria-pressed={otherActive}
          aria-expanded={otherActive}
          onClick={() => onOtherActive(!otherActive)}
        >
          Other
        </button>
      </div>

      {otherActive && (
        <label className="authField" style={{ marginTop: 14 }}>
          <span className="authLabel">Your field</span>
          <input
            ref={otherRef}
            className="authInput"
            type="text"
            value={other}
            onChange={(event) => onOther(event.target.value)}
            placeholder="e.g. Agriculture"
            maxLength={80}
          />
        </label>
      )}
    </div>
  );
}
