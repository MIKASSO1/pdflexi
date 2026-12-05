import { useRef } from "react";

export const ACTIVITY_MIN = 10;
export const ACTIVITY_MAX = 600;

type Props = {
  companyName: string;
  onCompanyName: (value: string) => void;
  activity: string;
  onActivity: (value: string) => void;
  /** Inline validation text for the activity box; empty means valid. */
  activityError?: string | null;
};

// One sentence, decided by the database. This form only collects it: no industry
// picker, no product slot, no chips and no client-side approval anywhere.
export default function CompanyComplianceStep(props: Props) {
  const { companyName, onCompanyName, activity, onActivity, activityError } = props;

  const activityRef = useRef<HTMLTextAreaElement>(null);

  const remaining = ACTIVITY_MAX - activity.length;
  const activityHintId = "auth-activity-hint";
  const activityCountId = "auth-activity-count";
  const activityErrorId = "auth-activity-error";
  const describedBy = [
    activityHintId,
    activityCountId,
    activityError ? activityErrorId : null,
  ].filter(Boolean).join(" ");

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
        <textarea
          ref={activityRef}
          className="authInput authTextarea"
          value={activity}
          onChange={(event) => onActivity(event.target.value)}
          placeholder="We sell clothing and textiles to retailers."
          rows={4}
          maxLength={ACTIVITY_MAX}
          aria-invalid={Boolean(activityError)}
          aria-describedby={describedBy}
        />
      </label>
      <p className="authHint" id={activityHintId}>
        Describe your business activity in one sentence.
      </p>
      <p className="authHint authHint--quiet" id={activityCountId} aria-live="polite">
        {remaining >= 0 ? `${activity.length} / ${ACTIVITY_MAX} characters` : `${-remaining} over the limit`}
      </p>
      {activityError && (
        <p className="authFieldError" id={activityErrorId} role="alert">
          {activityError}
        </p>
      )}
    </div>
  );
}
