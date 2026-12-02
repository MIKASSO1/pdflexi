import { useEffect, useRef } from "react";

type Props = {
  companyName: string;
  onCompanyName: (value: string) => void;
  industry: string;
  onIndustry: (value: string) => void;
  industryOther?: string;
  onIndustryOther?: (value: string) => void;
  industryOtherActive?: boolean;
  onIndustryOtherActive?: (value: boolean) => void;
  work?: string[];
  onToggleWork?: (value: string) => void;
  other?: string;
  onOther?: (value: string) => void;
  otherActive?: boolean;
  onOtherActive?: (value: boolean) => void;
};

export const INDUSTRIES = ["Banking & Finance", "Legal", "Healthcare", "Insurance", "Government", "Education"];
export const WORK_AREAS = ["Contracts", "Invoices", "Reports", "Forms"];

export default function EnterpriseIndustryStep({
  companyName,
  onCompanyName,
  industry,
  onIndustry,
  industryOther = "",
  onIndustryOther = () => {},
  industryOtherActive = false,
  onIndustryOtherActive = () => {},
  work = [],
  onToggleWork = () => {},
  other = "",
  onOther = () => {},
  otherActive = false,
  onOtherActive = () => {},
}: Props) {
  const industryRef = useRef<HTMLInputElement>(null);
  const workRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (industryOtherActive) industryRef.current?.focus();
  }, [industryOtherActive]);

  useEffect(() => {
    if (otherActive) workRef.current?.focus();
  }, [otherActive]);

  return (
    <div>
      <label className="authField">
        <span className="authLabel">Company name</span>
        <input
          className="authInput"
          type="text"
          value={companyName}
          onChange={(event) => onCompanyName(event.target.value)}
          placeholder="Northwind Legal"
          maxLength={80}
          data-autofocus
        />
      </label>

      <div role="group" aria-label="Industry" style={{ marginBottom: 18 }}>
        <span className="authLabel">Industry</span>
        <div className="authChips">
          {INDUSTRIES.map((item) => (
            <button
              key={item}
              type="button"
              className="authChip"
              aria-pressed={industry === item}
              onClick={() => onIndustry(industry === item ? "" : item)}
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            className="authChip authChip--other"
            aria-pressed={industryOtherActive}
            aria-expanded={industryOtherActive}
            onClick={() => {
              const next = !industryOtherActive;
              onIndustryOtherActive(next);
              if (next) onIndustry("");
            }}
          >
            Other
          </button>
        </div>
        {industryOtherActive && (
          <label className="authField" style={{ marginTop: 14, marginBottom: 0 }}>
            <span className="authLabel">Your industry</span>
            <input
              ref={industryRef}
              className="authInput"
              type="text"
              value={industryOther}
              onChange={(event) => onIndustryOther(event.target.value)}
              placeholder="e.g. Agriculture"
              maxLength={80}
            />
          </label>
        )}
      </div>

      <div role="group" aria-label="What do you work with most?" style={{ marginBottom: 4 }}>
        <span className="authLabel">What do you work with most?</span>
        <div className="authChips">
          {WORK_AREAS.map((item) => {
            const active = work.includes(item);
            return (
              <button
                key={item}
                type="button"
                className="authChip"
                aria-pressed={active}
                onClick={() => onToggleWork(item)}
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
          <label className="authField" style={{ marginTop: 14, marginBottom: 0 }}>
            <span className="authLabel">Your field</span>
            <input
              ref={workRef}
              className="authInput"
              type="text"
              value={other}
              onChange={(event) => onOther(event.target.value)}
              placeholder="e.g. Purchase orders"
              maxLength={80}
            />
          </label>
        )}
      </div>
    </div>
  );
}
