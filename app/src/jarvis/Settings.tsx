import { isValidElement, type ReactNode } from "react";
import { Info } from "lucide-react";

// Rows under a title. A row is a label with one control, so clicking the
// text operates it. A hint is what is so right now. A tip explains, on request.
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
  tip,
  children,
}: {
  label: string;
  hint?: ReactNode;
  tip?: string | false;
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
        <span>
          {label}
          {tip && (
            <i className="why" title={tip} aria-hidden>
              <Info />
            </i>
          )}
        </span>
        {children}
      </Line>
      {tip && <span className="sr">{tip}</span>}
      {hint && <small>{hint}</small>}
    </div>
  );
}
