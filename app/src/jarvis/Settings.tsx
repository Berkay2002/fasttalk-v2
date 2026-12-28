import { isValidElement, type ReactNode } from "react";

// Rows under a title, as in Codex and T3 Code: a short name, one plain line on
// what it does, and one control. Clicking the name operates it. A status is
// what a check or a service just said.
export function Group({
  title,
  hint,
  children,
}: {
  title?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="group" role={title && "group"} aria-label={title}>
      {title && <h3>{title}</h3>}
      {hint && <p>{hint}</p>}
      <div>{children}</div>
    </div>
  );
}

export function Row({
  label,
  hint,
  status,
  children,
}: {
  label: string;
  hint?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
}) {
  // A button names itself. A label around it would be read out twice.
  const Line =
    isValidElement(children) &&
    ["button", "span"].includes(String(children.type))
      ? "div"
      : "label";
  return (
    <div className="row">
      <Line>
        <span>{label}</span>
        {children}
      </Line>
      {(hint || status) && (
        <small>
          {hint}
          {status && <span role="status">{status}</span>}
        </small>
      )}
    </div>
  );
}

// A folder and the button that picks another one.
export function Folder({
  path,
  name,
  disabled,
  pick,
}: {
  path?: string;
  name: string; // "agent folder"
  disabled: boolean;
  pick: () => void;
}) {
  return (
    <span className="pair folder">
      {path && (
        <code dir="rtl" title={path}>
          <bdi>{path}</bdi>
        </code>
      )}
      <button
        type="button"
        disabled={disabled}
        aria-label={(path ? "Change " : "Choose ") + name}
        onClick={pick}
      >
        {path ? "Change" : "Choose"}
      </button>
    </span>
  );
}

export const Switch = ({
  on,
  set,
  label,
  disabled,
}: {
  on: boolean;
  set: (on: boolean) => void;
  label?: string; // When it isn't alone on its row.
  disabled?: boolean;
}) => (
  <input
    type="checkbox"
    className="switch"
    aria-label={label}
    disabled={disabled}
    checked={on}
    onChange={(e) => set(e.target.checked)}
  />
);
