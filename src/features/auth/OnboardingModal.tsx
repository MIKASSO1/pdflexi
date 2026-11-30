import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../../styles/auth.css";
import { useAuth, type AccountType } from "./AuthProvider";
import { useModalA11y } from "./useModalA11y";
import { authErrorMessage } from "./AuthModal";
import AccountTypeStep from "./AccountTypeStep";
import PersonalPurposeStep from "./PersonalPurposeStep";
import EnterpriseIndustryStep from "./EnterpriseIndustryStep";
import InterestsStep from "./InterestsStep";

type Props = {
  onClose: () => void;
  onDone: () => void;
};

const STEPS = 3;

export default function OnboardingModal({ onClose, onDone }: Props) {
  const { profileError, status, retryProfile, saveOnboarding, session } = useAuth();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [remember, setRemember] = useState(true);
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [interestOther, setInterestOther] = useState("");
  const [otherActive, setOtherActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useModalA11y(sheetRef, onClose);

  const next = async () => {
    setStepError(null);
    setError(null);
    if (step === 0) {
      if (!accountType) {
        setStepError("Choose Company account or Personal account to continue.");
        return;
      }
      setStep(1);
      return;
    }
    if (step === 1) {
      if (accountType === "personal" && !purpose) {
        setStepError("Pick what you will mostly use PDFlexi for.");
        return;
      }
      if (accountType === "enterprise" && companyName.trim().length < 2) {
        setStepError("Add your company name (2 characters or more).");
        return;
      }
      setStep(2);
      return;
    }
    if (otherActive && interestOther.trim().length < 2) {
      setStepError("Write your field, or tap Other again to hide the box.");
      return;
    }
    setBusy(true);
    try {
      await saveOnboarding({
        accountType: accountType ?? "personal",
        workspaceName: workspaceName.trim() || undefined,
        companyName: accountType === "enterprise" ? companyName.trim() : undefined,
        purpose: accountType === "personal" ? purpose : undefined,
        industry: accountType === "enterprise" ? industry || undefined : undefined,
        interests,
        interestOther: otherActive ? interestOther : undefined,
      });
      onDone();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const title =
    step === 0
      ? "Set up your workspace"
      : step === 1
        ? accountType === "enterprise"
          ? "About your team"
          : "What keeps you busy?"
        : "Fields of interest";
  const subtitle =
    step === 0
      ? `One more minute, ${session?.user.email?.split("@")[0] ?? "friend"}. Lexi uses this to pick the right tools for you.`
      : step === 1
        ? accountType === "enterprise"
          ? "This helps us suggest templates and compliance defaults for your industry."
          : "Choose the kind of documents you handle most, so Lexi starts in the right mode."
        : "Pick the fields you work with most. Choose Other if yours is not listed.";

  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="authSheet authSheet--wide" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" ref={sheetRef}>
        <button type="button" className="authClose" onClick={onClose} aria-label="Close onboarding">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <span className="authBrand">
          <span className="authMark" aria-hidden="true">P</span> PDFlexi
        </span>

        <div className="authSteps" aria-hidden="true">
          {Array.from({ length: STEPS }, (_, index) => (
            <span className="authStep" key={index}>
              <span className={`authStepFill${index <= step ? " authStepFill--done" : ""}`} />
            </span>
          ))}
        </div>
        <p className="authHint" role="status">
          Step {step + 1} of {STEPS}
        </p>

        <h2 className="authTitle" id="onboarding-title">{title}</h2>
        <p className="authSub">{subtitle}</p>

        {status === "error" && profileError && (
          <div className="authError" role="alert">
            <span>{profileError}</span>
            <button type="button" className="authSwitchBtn" onClick={() => void retryProfile()}>Retry</button>
          </div>
        )}
        {stepError && <p className="authError" role="alert">{stepError}</p>}
        {error && <p className="authError" role="alert">{error}</p>}

        {step === 0 ? (
          <AccountTypeStep
            value={accountType}
            onChange={setAccountType}
            workspaceName={workspaceName}
            onWorkspaceName={setWorkspaceName}
          />
        ) : step === 1 ? (
          accountType === "enterprise" ? (
            <EnterpriseIndustryStep
              companyName={companyName}
              onCompanyName={setCompanyName}
              industry={industry}
              onIndustry={setIndustry}
            />
          ) : (
            <PersonalPurposeStep purpose={purpose} onChange={setPurpose} remember={remember} onRemember={setRemember} />
          )
        ) : (
          <InterestsStep
            interests={interests}
            onToggle={(value) =>
              setInterests((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]))
            }
            other={interestOther}
            onOther={setInterestOther}
            otherActive={otherActive}
            onOtherActive={(value) => {
              setOtherActive(value);
              if (!value) setInterestOther("");
            }}
          />
        )}

        <div className="authActions">
          {step > 0 && (
            <button
              type="button"
              className="authGhost"
              onClick={() => {
                setStep(Math.max(0, step - 1));
                setStepError(null);
              }}
              disabled={busy}
            >
              Back
            </button>
          )}
          <button type="button" className="authPrimary" onClick={() => void next()} disabled={busy || status === "loading"}>
            {busy ? "Saving…" : step < STEPS - 1 ? "Continue" : "Create my workspace"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
