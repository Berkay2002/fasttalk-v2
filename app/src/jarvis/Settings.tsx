import { isValidElement, type ReactNode } from "react";

// Rows under a title. A row is a label with one control, so clicking the
// text operates it.
export function Group({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="group" role="group" aria-label={title}>
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  );
}

export function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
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
      {hint && <small>{hint}</small>}
    </div>
  );
}
