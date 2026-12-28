import React from "react";
import ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";

if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("mock")) {
  const { installDevMock } = await import("./devMock");
  installDevMock();
}

// Without this, one fault in the interface leaves an empty window.
class Net extends React.Component<React.PropsWithChildren, { fault?: string }> {
  state: { fault?: string } = {};
  static getDerivedStateFromError = (e: unknown) => ({ fault: String(e) });
  // What ran for the old page would refuse the new one.
  reload = () =>
    void invoke("desktop_stop")
      .catch(() => {})
      .finally(() => location.reload());
  render() {
    if (!this.state.fault) return this.props.children;
    return (
      <div className="fault" role="alert">
        <b>FastTalk ran into a problem</b>
        <small>{this.state.fault}</small>
        <button className="primary" onClick={this.reload}>
          Reload
        </button>
      </div>
    );
  }
}

const { default: App } = await import("./App");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Net>
      <App />
    </Net>
  </React.StrictMode>,
);
