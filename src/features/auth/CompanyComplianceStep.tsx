import { useEffect, useRef } from "react";

export const WORK_AREAS = ["Contracts", "Invoices", "Reports", "Forms"];
export const ACTIVITY_MIN = 2;
export const ACTIVITY_MAX = 80;

type Props = {
  companyName: string;
  onCompanyName: (value: string) => void;
  activity: string;
  onActivity: (value: string) => void;
  /** Inline validation text for the activity box; empty means valid. */
  activityError?: string | null;
  /** The database refused this sign-up, so the field can no longer be edited. */
  locked?: boolean;
  work: string[];
  onToggleWork: (value: string) => void;
  workOther: string;
  onWorkOther: (value: string) => void;
  workOtherActive: boolean;
  onWorkOtherActive: (value: boolean) => void;
};

// One field of work, decided by the database. This form only collects it: there is no
// industry picker, no product slot and no client-side approval anywhere.
export default function CompanyComplianceStep(props: Props) {
  const {
    companyName, onCompanyName,
    activity, onActivity, activityError, locked = false,
    work, onToggleWork,
    workOther, onWorkOther,
    workOtherActive, onWorkOtherActive,
  } = props;

  const workRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (workOtherActive) workRef.current?.focus();
  }, [workOtherActive]);

  const activityHintId = "auth-activity-hint";
  const activityErrorId = "auth-activity-error";
  const describedBy = [activityHintId, activityError ? activityErrorId : null]
    .filter(Boolean).join(" ");

  return (
    <div className="authCompanyForm">
      <label className="authField">
        <span className="authLabel">Company name</span>
        <input
          className="authInput"
          type="text"
          value={companyName}
          onChange={(event) => onCompanyName(event.target.value)}
          placeholder="Enter your company name"
          maxLength={80}
          autoComplete="organization"
          data-autofocus
        />
      </label>

      <label className="authField">
        <span className="authLabel">Your field of work</span>
        <input
          className={locked ? "authInput authInput--locked" : "authInput"}
          type="text"
          value={activity}
          onChange={(event) => onActivity(event.target.value)}
          placeholder="e.g. Textiles, logistics, restaurants"
          maxLength={ACTIVITY_MAX}
          readOnly={locked}
          aria-disabled={locked}
          aria-invalid={Boolean(activityError)}
          aria-describedby={describedBy}
        />
      </label>
      <p className="authHint" id={activityHintId}>
        Write your field of work in a word or two.
      </p>
      {activityError && (
        <p className="authFieldError" id={activityErrorId} role="alert">
          {activityError}
        </p>
      )}

      <div className="authGroup" role="group" aria-label="What do you work with most?">
        <span className="authLabel">What do you work with most?</span>
        <div className="authChips">
          {WORK_AREAS.map((item) => (
            <button
              key={item}
              type="button"
              className="authChip"
              aria-pressed={work.includes(item)}
              onClick={() => onToggleWork(item)}
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            className="authChip authChip--other"
            aria-pressed={workOtherActive}
            aria-expanded={workOtherActive}
            onClick={() => onWorkOtherActive(!workOtherActive)}
          >
            Other
          </button>
        </div>
        {workOtherActive && (
          <label className="authField authField--tight">
            <span className="authLabel">Your field</span>
            <input
              ref={workRef}
              className="authInput"
              type="text"
              value={workOther}
              onChange={(event) => onWorkOther(event.target.value)}
              placeholder="e.g. Purchase orders"
              maxLength={80}
            />
          </label>
        )}
      </div>
    </div>
  );
}
