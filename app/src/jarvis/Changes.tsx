import { Fragment, useMemo, useState } from "react";
import { ChevronRight, Copy } from "lucide-react";
import { copy } from "../components/Overlay";
import { usePrefs } from "../prefs";
import { diff, files, tally, type Edited, type Line, type Step } from "./work";

const around = 3; // Unchanged lines to show next to each change.
type Row = Line | { hidden: number; from: number };
function rows(lines: Line[], shown: Set<number>): Row[] {
  const near = new Set<number>();
  lines.forEach((l, i) => {
    if (l.sign !== " ")
      for (let n = i - around; n <= i + around; n++) near.add(n);
  });
  const out: Row[] = [];
  for (let i = 0; i < lines.length;) {
    let end = i;
    while (end < lines.length && !near.has(end)) end++;
    if (end - i > 1 && !shown.has(i)) out.push({ hidden: end - i, from: i });
    else out.push(...lines.slice(i, (end = Math.max(end, i + 1))));
    i = end;
  }
  return out;
}
export function Tally({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="tally">
      <ins>+{added}</ins> <del>−{removed}</del>
    </span>
  );
}
function File({ file, open }: { file: Edited; open: boolean }) {
  const { wrap, marks } = usePrefs();
  const parts = useMemo(
    () => file.parts.map((p) => diff(p.old, p.text)),
    [file],
  );
  const [shown, setShown] = useState<string[]>([]);
  const cut = file.path.search(/[^/\\]*$/);
  return (
    <details className="diff" open={open}>
      <summary>
        <ChevronRight className="turn-arrow" />
        <span title={file.path}>
          {file.path.slice(cut)}
          <small>{file.path.slice(0, cut).replace(/[/\\]$/, "")}</small>
        </span>
        <Tally {...tally(parts.flat())} />
        <button
          className="quiet icon"
          title="Copy path"
          aria-label="Copy path"
          onClick={(e) => {
            e.preventDefault();
            copy(file.path, "Path copied");
          }}
        >
          <Copy />
        </button>
      </summary>
      <div className={"lines " + marks + (wrap ? " wrap" : "")}>
        <div>
          {parts.map((lines, p) => (
            <Fragment key={p}>
              {rows(
                lines,
                new Set(
                  shown
                    .filter((k) => k.startsWith(p + ":"))
                    .map((k) => Number(k.split(":")[1])),
                ),
              ).map((row, i) =>
                "hidden" in row ? (
                  <button
                    key={i}
                    className="quiet"
                    onClick={() => setShown([...shown, p + ":" + row.from])}
                  >
                    {row.hidden} unchanged lines
                  </button>
                ) : (
                  <code
                    key={i}
                    className={{ "+": "add", "-": "cut", " ": "" }[row.sign]}
                  >
                    <i>{row.b ?? row.a}</i>
                    <b>{row.sign}</b>
                    {row.text || " "}
                  </code>
                ),
              )}
            </Fragment>
          ))}
        </div>
      </div>
    </details>
  );
}
export function Diffs({ files, open }: { files: Edited[]; open: boolean }) {
  return files.map((f) => <File key={f.path} file={f} open={open} />);
}

// The tab beside the chat: everything the agent says it changed.
export function ChangesPanel({ turns }: { turns: Step[][] }) {
  const [last, setLast] = useState(false);
  const { wrap } = usePrefs();
  const list = useMemo(
    () => files((last ? turns.slice(-1) : turns).flat()),
    [turns, last],
  );
  const total = useMemo(
    () =>
      tally(list.flatMap((f) => f.parts.flatMap((p) => diff(p.old, p.text)))),
    [list],
  );
  return (
    <div className="changes" data-wrap={wrap}>
      <div className="pick">
        <div role="group" aria-label="Which changes">
          <button
            className="quiet"
            aria-pressed={!last}
            onClick={() => setLast(false)}
          >
            Whole chat
          </button>
          <button
            className="quiet"
            aria-pressed={last}
            onClick={() => setLast(true)}
          >
            Last turn
          </button>
        </div>
        <Tally {...total} />
      </div>
      {list.length ? (
        <Diffs files={list} open={list.length < 6} />
      ) : (
        <small className="none-yet">No file changes reported</small>
      )}
    </div>
  );
}
