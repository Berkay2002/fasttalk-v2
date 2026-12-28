import { isValidElement, type ReactNode } from "react";
import { Info } from "lucide-react";

// Rows under a title. A row is a label with one control, so clicking the
// text operates it. A hint is what is so right now. A tip explains, and shows
// when you point at the row's text.
export function Group({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="group" role={title && "group"} aria-label={title}>
      {title && <h3>{title}</h3>}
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
          <span title={tip || undefined}>
            {label}
            {tip && <Info className="why" aria-hidden />}
          </span>
        </span>
        {children}
      </Line>
      {tip && <span className="sr">{tip}</span>}
      {hint && <small>{hint}</small>}
    </div>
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
