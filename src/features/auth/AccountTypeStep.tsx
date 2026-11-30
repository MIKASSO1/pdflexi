import type { AccountType } from "./AuthProvider";

type Props = {
  value: AccountType | null;
  onChange: (value: AccountType) => void;
  workspaceName: string;
  onWorkspaceName: (value: string) => void;
};

export default function AccountTypeStep({ value, onChange, workspaceName, onWorkspaceName }: Props) {
  return (
    <div>
      <div className="authChoices" role="group" aria-label="Account type">
        <button
          type="button"
          className="authChoice"
          aria-pressed={value === "enterprise"}
          onClick={() => onChange("enterprise")}
        >
          <span className="authChoiceIcon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 21h18M5 21V7l7-4 7 4v14" />
              <path d="M9 21v-6h6v6" />
            </svg>
          </span>
          <span className="authChoiceBody">
            <span className="authChoiceName">Company account</span>
            <span className="authChoiceDesc">For teams with shared workspaces, compliance and admin controls.</span>
          </span>
        </button>

        <button
          type="button"
          className="authChoice"
          aria-pressed={value === "personal"}
          onClick={() => onChange("personal")}
        >
          <span className="authChoiceIcon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 20a7 7 0 0 1 14 0" />
            </svg>
          </span>
          <span className="authChoiceBody">
            <span className="authChoiceName">Personal account</span>
            <span className="authChoiceDesc">For everyday documents: contracts, forms, study notes and CVs.</span>
          </span>
        </button>
      </div>

      <label className="authField" style={{ marginTop: 18 }}>
        <span className="authLabel">Workspace name (optional)</span>
        <input
          className="authInput"
          type="text"
          value={workspaceName}
          onChange={(event) => onWorkspaceName(event.target.value)}
          placeholder="My workspace"
          maxLength={60}
          data-autofocus
        />
      </label>
    </div>
  );
}
