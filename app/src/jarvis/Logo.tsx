import type { AgentId } from "./capabilities";

// Who makes the model. Without an agent it is the one on this computer.
export const Logo = ({ of }: { of?: AgentId | "" }) => (
  <i className="logo" data-of={of || "local"} aria-hidden />
);
