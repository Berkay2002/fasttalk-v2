import { useRef, useState } from "react";
import { excerpts } from "./markdown.ts";
import { retain, type Book } from "./memory.ts";
import { Row } from "./Settings";

export function MarkdownNotes({
  book,
  save,
}: {
  book: Book;
  save: (next: Book) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<{
    name: string;
    parts: string[];
    index: number;
  }>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const clear = () => {
    setNote(undefined);
    setMessage("");
  };
  const read = async (file: File) => {
    clear();
    setLoading(true);
    try {
      if (file.size > 65536) throw Error("Choose a note up to 64 KB.");
      setNote({
        name: file.name,
        parts: excerpts(file.name, await file.text()),
        index: 0,
      });
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const current = note?.parts[note.index];
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        aria-label="Markdown file"
        accept=".md,.markdown"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void read(f);
        }}
      />
      {!note && (
        <Row
          label="Markdown file"
          hint="Pick passages from a file to save as notes"
          status={message}
        >
          <button
            type="button"
            disabled={loading}
            onClick={() => input.current?.click()}
          >
            Choose
          </button>
        </Row>
      )}
      {note && current && (
        <article className="import-note">
          <small>
            {note.name} · Excerpt {note.index + 1} of {note.parts.length}
          </small>
          <p>{current}</p>
          <small>
            Only this excerpt and the file name will be saved to {book.project}.
            Check for private details before saving.
          </small>
          <div className="pair">
            <button
              disabled={!note.index}
              onClick={() => setNote({ ...note, index: note.index - 1 })}
            >
              Previous
            </button>
            <button
              disabled={note.index + 1 === note.parts.length}
              onClick={() => setNote({ ...note, index: note.index + 1 })}
            >
              Next
            </button>
          </div>
          <div className="pair">
            <button
              className="primary"
              onClick={() => {
                const next = retain(
                  book,
                  "note",
                  current,
                  "Markdown · " + note.name,
                );
                if (next === book) {
                  setMessage("Duplicate or memory full.");
                  return;
                }
                save(next);
                clear();
              }}
            >
              Save excerpt
            </button>
            <button onClick={clear}>Discard</button>
          </div>
        </article>
      )}
      {note && message && <small role="status">{message}</small>}
    </>
  );
}
