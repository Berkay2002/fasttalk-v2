import { isValidElement, memo, useMemo, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import gfm from "remark-gfm";
import {
  Bookmark,
  ChevronDown,
  Copy,
  GitBranch,
  Paperclip,
  Pencil,
  RotateCw,
  TextWrap,
  Volume2,
} from "lucide-react";
import { contextMenu, copy } from "../components/Overlay";
import { getPrefs, setPrefs, usePrefs } from "../prefs";
import type { Message as Saved } from "./chats";
import { colour } from "./code";
import type { Reading } from "./evidence";
import type { HelpKind } from "./memory";
import type { Step } from "./work";
import { Tally } from "./Changes";
import { diff, files, tally } from "./work";
import { Worked } from "./WorkSteps";

export type Turn = Saved & {
  owner?: number;
  delegated?: boolean;
  evidence?: Reading[];
  steps?: Step[];
  ms?: number;
  files?: string[]; // Names of what was attached.
  help?: { app: string; kind: HelpKind; id: string; title: string; at: number };
};
type Act = { label: string; icon: ReactNode; run: () => void };
export type Acts = {
  edit: (t: Turn) => void;
  again: (t: Turn) => void;
  branch: (t: Turn) => void;
  remember: (t: Turn) => void;
  speak?: (t: Turn) => void;
  changes: () => void;
};

const words = (node: ReactNode): string =>
  Array.isArray(node)
    ? node.map(words).join("")
    : isValidElement<{ children?: ReactNode }>(node)
      ? words(node.props.children)
      : String(node ?? "");
function Code({ children }: { children?: ReactNode }) {
  const { wrap } = usePrefs();
  const inner = isValidElement<{ className?: string }>(children)
    ? children
    : null;
  const language = inner?.props.className?.replace(/^language-/, "") ?? "";
  const text = words(children).replace(/\n$/, "");
  const pieces = useMemo(() => colour(text, language), [text, language]);
  return (
    <figure className="code">
      <figcaption>
        <span>{language || "Text"}</span>
        <button
          className="quiet icon"
          title={wrap ? "Don’t wrap lines" : "Wrap lines"}
          aria-label="Wrap lines"
          aria-pressed={wrap}
          onClick={() => setPrefs({ wrap: !getPrefs().wrap })}
        >
          <TextWrap />
        </button>
        <button
          className="quiet icon"
          title="Copy code"
          aria-label="Copy code"
          onClick={() => copy(text, "Code copied")}
        >
          <Copy />
        </button>
      </figcaption>
      <pre className={wrap ? "wrap" : ""}>
        <code>
          {pieces.map((p, i) =>
            p.kind ? (
              <span key={i} className={"c-" + p.kind}>
                {p.text}
              </span>
            ) : (
              p.text
            ),
          )}
        </code>
      </pre>
    </figure>
  );
}
// Answers are untrusted text: links and pictures never load or navigate the app.
const markdown: Components = {
  a: ({ children, href }) =>
    /^(https?|mailto):/i.test(href ?? "") ? (
      <button
        className="link"
        title={"Copy " + href}
        onClick={() => copy(href!, "Link copied")}
      >
        {children}
      </button>
    ) : (
      <span title={href}>{children}</span>
    ),
  img: ({ alt }) => <>{alt}</>,
  pre: ({ children }) => <Code>{children}</Code>,
  table: ({ children }) => (
    <div className="table">
      <table>{children}</table>
    </div>
  ),
};
export const Answer = memo(({ text }: { text: string }) => (
  <Markdown remarkPlugins={[gfm]} components={markdown}>
    {text}
  </Markdown>
));

// A long question folds, so the answer stays in sight.
function Said({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length < 900 && text.split("\n").length < 14) return <p>{text}</p>;
  return (
    <>
      <p className={open ? "" : "folded"}>{text}</p>
      <button
        className="quiet unfold"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Show less" : "Show more"}
        <ChevronDown />
      </button>
    </>
  );
}

function Edits({ steps, open }: { steps: Step[]; open: () => void }) {
  const list = files(steps);
  if (!list.length) return null;
  return (
    <button className="edits" onClick={open}>
      <span>
        Edited {list.length} {list.length === 1 ? "file" : "files"}
      </span>
      <Tally
        {...tally(
          list.flatMap((f) => f.parts.flatMap((p) => diff(p.old, p.text))),
        )}
      />
      <small>{list.map((f) => f.path.split(/[/\\]/).at(-1)).join(", ")}</small>
    </button>
  );
}

export const Message = memo(function Message({
  turn: t,
  acts,
  children,
}: {
  turn: Turn;
  acts: Acts;
  children?: ReactNode;
}) {
  if (t.who === "Activity")
    return (
      <div className="turn Activity">
        {t.text}
        {t.source && <small>{t.source}</small>}
      </div>
    );
  const mine = t.who === "You";
  // The list of steps already says what the agent reported.
  const [source, report] = t.steps?.length
    ? (t.source ?? "").split(/ · (?=Agent reported )/)
    : [t.source];
  const items: Act[] = [
    {
      label: "Copy",
      icon: <Copy />,
      run: () => copy(t.text, "Message copied"),
    },
    ...(mine
      ? [{ label: "Edit", icon: <Pencil />, run: () => acts.edit(t) }]
      : acts.speak
        ? [
            {
              label: "Read aloud",
              icon: <Volume2 />,
              run: () => acts.speak!(t),
            },
          ]
        : []),
    mine
      ? { label: "Ask again", icon: <RotateCw />, run: () => acts.again(t) }
      : { label: "Remember", icon: <Bookmark />, run: () => acts.remember(t) },
    {
      label: "Branch from here",
      icon: <GitBranch />,
      run: () => acts.branch(t),
    },
  ];
  return (
    <div
      className={"turn " + t.who}
      data-turn={t.id}
      onContextMenu={(e) => {
        // Leave a selection to the system's own Copy.
        if (getSelection()?.isCollapsed) contextMenu(e, items);
      }}
    >
      {!!t.files?.length && (
        <div className="attached">
          {t.files.map((name, i) => (
            <span key={i}>
              <Paperclip />
              {name}
            </span>
          ))}
        </div>
      )}
      {t.steps && !!t.steps.length && (
        <Worked steps={t.steps} ms={t.ms ?? 0} note={report} />
      )}
      {mine ? <Said text={t.text} /> : <Answer text={t.text} />}
      {t.steps && <Edits steps={t.steps} open={acts.changes} />}
      {t.evidence && (
        <details className="prior-evidence">
          <summary>Screen sources · {t.evidence.length}</summary>
          {t.evidence.map((r, j) => (
            <section key={j}>
              <b>
                {r.app} · {new Date(r.at).toLocaleTimeString()}
              </b>
              <small>{r.title}</small>
              <p>{r.text}</p>
            </section>
          ))}
        </details>
      )}
      {children}
      <div className="acts">
        <time title={new Date(t.at).toLocaleString()}>
          {new Date(t.at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        {items.map((i) => (
          <button
            key={i.label}
            className="quiet icon"
            title={i.label}
            aria-label={i.label}
            onClick={i.run}
          >
            {i.icon}
          </button>
        ))}
        {source && <small title={source}>{source}</small>}
      </div>
    </div>
  );
});
