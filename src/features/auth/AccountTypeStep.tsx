import type { AccountType } from "./AuthProvider";

type Props = {
  value: AccountType | null;
  onChange: (value: AccountType) => void;
  workspaceName: string;
  onWorkspaceName: (value: string) => void;
};

export default function AccountTypeStep({ value, onChange, workspaceName, onWorkspaceName }: Props) {
  const company = value === "enterprise";
  return (
    <div>
      <div className="authChoices authChoices--cards" role="group" aria-label="Account type">
        <button
          type="button"
          className="authChoice authChoice--card"
          aria-pressed={value === "personal"}
          onClick={() => onChange("personal")}
        >
          <span className="authChoiceIcon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 20a7 7 0 0 1 14 0" />
            </svg>
          </span>
          <span className="authChoiceBody">
            <span className="authChoiceName">Personal account</span>
            <span className="authChoiceDesc">For everyday documents: contracts, forms and notes.</span>
          </span>
        </button>

        <button
          type="button"
          className="authChoice authChoice--card"
          aria-pressed={company}
          onClick={() => onChange("enterprise")}
        >
          <span className="authChoiceIcon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="9" cy="8" r="3" />
              <path d="M2.5 19a6.5 6.5 0 0 1 13 0" />
              <path d="M16 5.5a3 3 0 0 1 0 5" />
              <path d="M18 19a6.6 6.6 0 0 0-2-4.7" />
            </svg>
          </span>
          <span className="authChoiceBody">
            <span className="authChoiceName">Company account</span>
            <span className="authChoiceDesc">For teams with shared workspaces and admin controls.</span>
          </span>
        </button>
      </div>

      {company && (
        <label className="authField" style={{ marginTop: 18 }}>
          <span className="authLabel">Workspace name</span>
          <input
            className="authInput"
            type="text"
            value={workspaceName}
            onChange={(event) => onWorkspaceName(event.target.value)}
            placeholder="Your company workspace"
            maxLength={60}
            data-autofocus
          />
        </label>
      )}
    </div>
  );
}
