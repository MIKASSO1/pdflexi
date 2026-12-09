import { Component, type ErrorInfo, type ReactNode } from "react";

export class SheetBoundary extends Component<
  { onClose: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Auth sheet failed to render", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="authOverlay" role="alertdialog" aria-label="Sign in">
        <div className="authSheet">
          <h2 className="authTitle">Something went wrong</h2>
          <p className="authSub">
            The sign-in sheet could not be shown. Close it and try again.
          </p>
          <button
            type="button"
            className="authPrimary"
            onClick={this.props.onClose}
          >
            Close
          </button>
        </div>
      </div>
    );
  }
}
