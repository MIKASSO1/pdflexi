import { createPortal } from "react-dom";
import AccountTypeStep from "../AccountTypeStep";
import CompanyComplianceStep from "../CompanyComplianceStep";
import PersonalPurposeStep from "../PersonalPurposeStep";
import type { useSignUpFlow } from "../hooks/useSignUp";

type Steps = ReturnType<typeof useSignUpFlow>;

export function OnboardingSteps({
  steps,
  sheetRef,
  closeIfAllowed,
  signOut,
  onClose,
}: {
  steps: Steps;
  sheetRef: React.RefObject<HTMLDivElement | null>;
  closeIfAllowed: () => void;
  signOut: () => Promise<void>;
  onClose: () => void;
}) {
  const {
    stage,
    stageIndex,
    totalSteps,
    accountType,
    setAccountType,
    workspaceName,
    setWorkspaceName,
    companyName,
    setCompanyName,
    activity,
    setActivity,
    activityError,
    setActivityError,
    activityLocked,
    interests,
    setInterests,
    interestOther,
    setInterestOther,
    otherActive,
    setOtherActive,
    purpose,
    setPurpose,
    remember,
    setRemember,
    obError,
    saving,
    companyComplete,
    onboardingLocked,
    saveCompany,
    saveDetails,
    setStage,
    backToStart,
  } = steps;

  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeIfAllowed();
      }}
    >
      <div
        className="authSheet authSheet--wide authSheet--dense"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        ref={sheetRef}
      >
        {!onboardingLocked && (
          <button
            type="button"
            className="authClose"
            onClick={closeIfAllowed}
            aria-label="Close sign in"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        <div className="authSheetTop">
          {stage === "accountType" && (
            <button
              type="button"
              className="authBackBtn"
              onClick={backToStart}
              aria-label="Back to the start"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </svg>
            </button>
          )}
          <span className="authStepLabel">
            Step {stageIndex} of {totalSteps}
          </span>
        </div>
        <div className="authStepBar" aria-hidden="true">
          {Array.from({ length: totalSteps }, (_, index) => index + 1).map(
            (n) => (
              <span
                key={n}
                className={
                  n <= stageIndex ? "authStepBarSeg is-done" : "authStepBarSeg"
                }
              />
            ),
          )}
        </div>
        {stage === "accountType" && (
          <>
            <h2 className="authTitle authTitle--center" id="auth-title">
              How will you use PDFlexi?
            </h2>
            <p className="authSub authSub--center">
              You can invite people anytime.
            </p>
            <AccountTypeStep
              value={accountType}
              onChange={setAccountType}
              workspaceName={workspaceName}
              onWorkspaceName={setWorkspaceName}
            />
            <button
              type="button"
              className="authPrimary"
              disabled={!accountType}
              onClick={() =>
                setStage(accountType === "enterprise" ? "company" : "details")
              }
              style={{ marginTop: 18 }}
            >
              Continue
            </button>
          </>
        )}

        {stage === "company" && (
          <>
            <h2 className="authTitle authTitle--center" id="auth-title">
              About your company
            </h2>
            <p className="authSub authSub--center">
              Tell us what the company does. This is checked before approval.
            </p>
            <CompanyComplianceStep
              companyName={companyName}
              onCompanyName={setCompanyName}
              activity={activity}
              onActivity={(value) => {
                setActivity(value);
                if (activityError) setActivityError(null);
              }}
              activityError={activityError}
              locked={activityLocked}
              work={interests}
              onToggleWork={(item) =>
                setInterests((prev) =>
                  prev.includes(item)
                    ? prev.filter((x) => x !== item)
                    : [...prev, item],
                )
              }
              workOther={interestOther}
              onWorkOther={setInterestOther}
              workOtherActive={otherActive}
              onWorkOtherActive={(value) => {
                setOtherActive(value);
                if (!value) setInterestOther("");
              }}
            />
            {obError && (
              <p className="authError" role="alert">
                {obError}
              </p>
            )}
            <div className="authActions">
              <button
                type="button"
                className="authGhost"
                onClick={() => setStage("accountType")}
              >
                Back
              </button>
              <button
                type="button"
                className="authPrimary"
                onClick={() => void saveCompany()}
                disabled={saving || activityLocked || !companyComplete}
              >
                {saving ? "Checking…" : "Continue"}
              </button>
            </div>
          </>
        )}

        {stage === "details" && (
          <>
            <h2 className="authTitle" id="auth-title">
              What brings you here?
            </h2>
            <p className="authSub">We tailor Lexi's help to your goal.</p>
            <PersonalPurposeStep
              purpose={purpose}
              onChange={setPurpose}
              remember={remember}
              onRemember={setRemember}
            />
            {obError && (
              <p className="authError" role="alert">
                {obError}
              </p>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
              <button
                type="button"
                className="authGhost"
                onClick={() => setStage("accountType")}
              >
                Back
              </button>
              <button
                type="button"
                className="authPrimary"
                onClick={saveDetails}
                disabled={saving}
              >
                Continue
              </button>
            </div>
          </>
        )}

        {accountType !== "enterprise" && (
          <p className="authTerms">
            You can update these answers anytime from your workspace.
          </p>
        )}
        {/* The gate cannot be dismissed, but a session that cannot finish must be
            droppable — otherwise a broken profile blocks the site for good. */}
        {onboardingLocked && (
          <button
            type="button"
            className="authBackLink"
            onClick={async () => {
              await signOut();
              onClose();
            }}
          >
            Sign out
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
