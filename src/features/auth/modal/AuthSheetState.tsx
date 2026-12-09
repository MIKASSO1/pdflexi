import { createPortal } from "react-dom";

type ProfileErrorProps = {
  session: unknown;
  needsOnboarding: boolean;
  status: "loading" | "ready" | "error";
  profileError: string | null;
  sheetRef: React.RefObject<HTMLDivElement | null>;
  closeIfAllowed: () => void;
  onClose: () => void;
  signOut: () => Promise<void>;
  retryProfile: () => void;
};

// The profile read failed: the sheet says so instead of showing a form that cannot
// work, and offers a retry plus a way out.
export function profileErrorScreen({
  session,
  needsOnboarding,
  status,
  profileError,
  sheetRef,
  closeIfAllowed,
  onClose,
  signOut,
  retryProfile,
}: ProfileErrorProps) {
  if (!(session && needsOnboarding && status === "error" && profileError))
    return null;
  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeIfAllowed();
      }}
    >
      <div
        className="authSheet authSheet--dense"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        ref={sheetRef}
      >
        <div className="authLogo">
          <img
            className="authLogoImg"
            src="/favicon.svg"
            alt="PDFlexi"
            width={44}
            height={44}
          />
        </div>
        <h2 className="authTitle authTitle--center" id="auth-title">
          We could not open your account
        </h2>
        <p className="authSub authSub--center">{profileError}</p>
        <button type="button" className="authPrimary" onClick={retryProfile}>
          Try again
        </button>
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
      </div>
    </div>,
    document.body,
  );
}

// The answers saved before the provider round trip are being written now: show a
// short finishing screen, never the steps the user already answered.
export function finishingScreen({
  finishingOnboarding,
  session,
  needsOnboarding,
  sheetRef,
  closeIfAllowed,
}: {
  finishingOnboarding: boolean;
  session: unknown;
  needsOnboarding: boolean;
  sheetRef: React.RefObject<HTMLDivElement | null>;
  closeIfAllowed: () => void;
}) {
  if (!(finishingOnboarding && session && needsOnboarding)) return null;
  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeIfAllowed();
      }}
    >
      <div
        className="authSheet authSheet--dense"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        aria-busy="true"
        ref={sheetRef}
      >
        <div className="authLogo">
          <img
            className="authLogoImg"
            src="/favicon.svg"
            alt="PDFlexi"
            width={44}
            height={44}
          />
        </div>
        <span className="authSpinner" aria-hidden="true" />
        <h2 className="authTitle authTitle--center" id="auth-title">
          Finishing your account
        </h2>
        <p className="authSub authSub--center">
          Saving the details you chose. This takes a moment.
        </p>
      </div>
    </div>,
    document.body,
  );
}
