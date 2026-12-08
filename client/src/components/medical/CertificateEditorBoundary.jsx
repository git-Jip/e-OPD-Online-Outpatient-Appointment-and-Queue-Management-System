import { Component } from "react";

export class CertificateEditorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" className="status-error">
          <p className="font-semibold">The certificate editor could not load.</p>
          <p className="mt-1">Reload the page to try again. Unsaved changes will be lost.</p>
          <button type="button" className="quiet-action mt-3" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
