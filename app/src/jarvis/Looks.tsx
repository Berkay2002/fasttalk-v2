import { useState } from "react";
import {
  ArchiveRestore,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { copy, toast } from "../components/Overlay";
import {
  defaults,
  presets,
  readLook,
  setPrefs,
  usePrefs,
  type Look,
  type Prefs,
} from "../prefs";
import { combos, keysOf, showKeys, usable, type Command } from "../shortcuts";
import { keys } from "../platform";
import { ago, change, type Chat } from "./chats";
import { Group, Row } from "./Settings";

function Choice<T extends string>({
  label,
  value,
  options,
  set,
}: {
  label: string;
  value: T;
  options: [T, string][];
  set: (value: T) => void;
}) {
  return (
    <span className="choice" role="radiogroup" aria-label={label}>
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === value}
          onClick={() => set(id)}
        >
          {name}
        </button>
      ))}
    </span>
  );
}
const Switch = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <input
    type="checkbox"
    className="switch"
    checked={on}
    onChange={(e) => set(e.target.checked)}
  />
);

function Theme({ side }: { side: "light" | "dark" }) {
  const look = usePrefs()[side];
  const [paste, setPaste] = useState(false);
  const set = (patch: Partial<Look>) =>
    setPrefs({ [side]: { ...look, ...patch } });
  const name = Object.keys(presets).find((n) => {
    const [bg, ink, accent] = presets[n][side];
    return look.bg === bg && look.ink === ink && look.accent === accent;
  });
  const title = side === "dark" ? "Dark theme" : "Light theme";
  const colour = (label: string, key: "accent" | "bg" | "ink") => (
    <Row label={label}>
      <span className="colour">
        {key === "accent" && look.accent && (
          <button
            type="button"
            className="quiet icon"
            title="No accent"
            aria-label="No accent"
            onClick={() => set({ accent: "" })}
          >
            <X />
          </button>
        )}
        <span className="swatch">
          <i style={{ background: look[key] || undefined }} />
          {look[key].toUpperCase() || "None"}
          <input
            type="color"
            aria-label={title + " " + label.toLowerCase()}
            value={look[key] || "#3a83f7"}
            onChange={(e) => set({ [key]: e.target.value })}
          />
        </span>
      </span>
    </Row>
  );
  return (
    <Group title={title}>
      <Row label="Theme">
        <span className="themes">
          <b
            aria-hidden
            style={{ background: look.bg, color: look.accent || look.ink }}
          >
            Aa
          </b>
          <select
            aria-label={title}
            value={name ?? ""}
            onChange={(e) => {
              const [bg, ink, accent] = presets[e.target.value][side];
              set({ bg, ink, accent });
            }}
          >
            {!name && <option value="">Your own</option>}
            {Object.keys(presets).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </span>
      </Row>
      {colour("Accent", "accent")}
      {colour("Background", "bg")}
      {colour("Text", "ink")}
      <Row label="Contrast">
        <input
          type="range"
          aria-label={title + " contrast"}
          min={0.5}
          max={2}
          step={0.1}
          value={look.k}
          onChange={(e) => set({ k: Number(e.target.value) })}
        />
      </Row>
      <Row label="Share this theme">
        <span className="pair">
          <button
            type="button"
            onClick={() => copy(JSON.stringify(look), "Theme copied")}
          >
            Copy
          </button>
          <button type="button" onClick={() => setPaste(!paste)}>
            Import
          </button>
        </span>
      </Row>
      {paste && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("theme"));
            try {
              const next = JSON.parse(text);
              if (typeof next?.bg !== "string") throw Error();
              set(readLook(next, look));
              setPaste(false);
            } catch {
              toast("That isn’t a copied theme");
            }
          }}
        >
          <input
            autoFocus
            name="theme"
            aria-label="Copied theme"
            placeholder="Paste a copied theme"
            required
          />
          <button>Use it</button>
        </form>
      )}
    </Group>
  );
}

function Font({
  label,
  name,
  size,
  min,
}: {
  label: string;
  name: "uiFont" | "codeFont";
  size: "size" | "codeSize";
  min: number;
}) {
  const prefs = usePrefs();
  return (
    <>
      <Row label={label}>
        <input
          placeholder="Default"
          value={prefs[name]}
          maxLength={80}
          onChange={(e) => setPrefs({ [name]: e.target.value })}
        />
      </Row>
      <Row label={label + " size"}>
        <input
          type="number"
          min={min}
          max={20}
          step={0.5}
          value={prefs[size]}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= min && v <= 20) setPrefs({ [size]: v });
          }}
        />
      </Row>
    </>
  );
}

export function Appearance() {
  const p = usePrefs();
  return (
    <>
      <Group title="Colors">
        <Row label="Mode">
          <span className="modes" role="radiogroup" aria-label="Color mode">
            {(["system", "light", "dark"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                title={mode[0].toUpperCase() + mode.slice(1)}
                aria-label={mode[0].toUpperCase() + mode.slice(1)}
                aria-checked={mode === p.mode}
                onClick={() => setPrefs({ mode })}
              >
                {mode !== "dark" && <i />}
                {mode !== "light" && <i className="night" />}
              </button>
            ))}
          </span>
        </Row>
      </Group>
      {p.mode !== "dark" && <Theme side="light" />}
      {p.mode !== "light" && <Theme side="dark" />}
      <Group title="Text">
        <Font label="Interface font" name="uiFont" size="size" min={11} />
        <Font label="Code font" name="codeFont" size="codeSize" min={10} />
      </Group>
      <Group title="Behavior">
        <Row label="Mark changed lines with">
          <Choice<Prefs["marks"]>
            label="Mark changed lines with"
            value={p.marks}
            set={(marks) => setPrefs({ marks })}
            options={[
              ["color", "Colors"],
              ["signs", "+ and −"],
            ]}
          />
        </Row>
        <Row label="Wrap long lines of code">
          <Switch on={p.wrap} set={(wrap) => setPrefs({ wrap })} />
        </Row>
        <Row label="Reduce motion">
          <Choice<Prefs["motion"]>
            label="Reduce motion"
            value={p.motion}
            set={(motion) => setPrefs({ motion })}
            options={[
              ["system", "System"],
              ["on", "On"],
              ["off", "Off"],
            ]}
          />
        </Row>
        <Row label="Hand pointer over buttons">
          <Switch on={p.pointer} set={(pointer) => setPrefs({ pointer })} />
        </Row>
        <Row label="Go back to the original look">
          <button
            type="button"
            onClick={() => {
              const { dark, light, uiFont, codeFont, size, codeSize } =
                defaults;
              const old = p;
              setPrefs({ dark, light, uiFont, codeFont, size, codeSize });
              toast("Look reset", () => setPrefs(old));
            }}
          >
            Reset
          </button>
        </Row>
      </Group>
    </>
  );
}

export function Typing() {
  const p = usePrefs();
  return (
    <Group title="Writing">
      <Row
        label="Send with"
        hint={
          p.send === "enter"
            ? "Shift+Enter starts a new line."
            : "Enter starts a new line."
        }
      >
        <Choice<Prefs["send"]>
          label="Send with"
          value={p.send}
          set={(send) => setPrefs({ send })}
          options={[
            ["enter", "Enter"],
            ["mod", showKeys("Mod+Enter")],
          ]}
        />
      </Row>
      <Row
        label="While an agent is working"
        hint={
          (p.followUp === "queue"
            ? "New messages wait for their turn. "
            : "New messages interrupt and change direction. ") +
          showKeys("Mod+Shift+Enter") +
          " does the opposite for one message."
        }
      >
        <Choice<Prefs["followUp"]>
          label="While an agent is working"
          value={p.followUp}
          set={(followUp) => setPrefs({ followUp })}
          options={[
            ["queue", "Queue"],
            ["steer", "Steer"],
          ]}
        />
      </Row>
      <Row label="Show how full the agent’s memory is">
        <Switch on={p.usage} set={(usage) => setPrefs({ usage })} />
      </Row>
      <Row
        label="Flash the window when an answer is ready"
        hint="Only while you are in another app."
      >
        <Switch on={p.attention} set={(attention) => setPrefs({ attention })} />
      </Row>
    </Group>
  );
}

export function Shortcuts({ commands }: { commands: Command[] }) {
  const own = usePrefs().keys;
  const [query, setQuery] = useState("");
  const [waiting, setWaiting] = useState("");
  const q = query.toLowerCase();
  const list = commands.filter(
    (c) =>
      !c.hidden &&
      (c.title.toLowerCase().includes(q) ||
        keysOf(c, own).some((k) => showKeys(k).toLowerCase().includes(q))),
  );
  const save = (id: string, combo: string) =>
    setPrefs({ keys: { ...own, [id]: combo } });
  return (
    <>
      <div className="group">
        <div>
          <div className="find">
            <div className="seek">
              <Search />
              <input
                aria-label="Search shortcuts"
                placeholder="Search shortcuts"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              disabled={!Object.keys(own).length}
              onClick={() => {
                setPrefs({ keys: {} });
                toast("Shortcuts reset", () => setPrefs({ keys: own }));
              }}
            >
              Reset all
            </button>
          </div>
        </div>
      </div>
      {[...new Set(list.map((c) => c.group))].map((group) => (
        <Group key={group} title={group}>
          {list
            .filter((c) => c.group === group)
            .map((c) => {
              const mine = keysOf(c, own);
              return (
                <Row key={c.id} label={c.title}>
                  <span className="pair shortcut">
                    {c.id in own && (
                      <button
                        type="button"
                        className="quiet icon"
                        title="Back to the original"
                        aria-label={"Reset shortcut for " + c.title}
                        onClick={() => {
                          const { [c.id]: _, ...keys } = own;
                          setPrefs({ keys });
                        }}
                      >
                        <RotateCcw />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={"Change shortcut for " + c.title}
                      className={
                        "combo " + (waiting === c.id ? "waiting" : "quiet")
                      }
                      onClick={() => setWaiting(c.id)}
                      onBlur={() => setWaiting("")}
                      onKeyDown={(e) => {
                        if (waiting !== c.id) return;
                        e.preventDefault();
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                        if (e.key === "Escape") return setWaiting("");
                        const [combo] = combos(e.nativeEvent);
                        if (!combo) return;
                        const taken = commands.find(
                          (o) => o !== c && keysOf(o, own).includes(combo),
                        );
                        if (!usable(combo))
                          return toast(
                            "Hold " +
                              keys("Ctrl") +
                              " or " +
                              keys("Alt") +
                              " too",
                          );
                        if (taken)
                          return toast(
                            showKeys(combo) +
                              " is used by “" +
                              taken.title +
                              "”",
                          );
                        save(c.id, combo);
                        setWaiting("");
                      }}
                    >
                      {waiting === c.id ? (
                        "Press the keys…"
                      ) : (
                        <>
                          {mine.length ? (
                            <kbd>{showKeys(mine[0])}</kbd>
                          ) : (
                            "None"
                          )}
                          <Pencil />
                        </>
                      )}
                    </button>
                    {!!mine.length && (
                      <button
                        type="button"
                        className="quiet icon"
                        title="Remove shortcut"
                        aria-label={"Remove shortcut for " + c.title}
                        onClick={() => save(c.id, "")}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </span>
                </Row>
              );
            })}
        </Group>
      ))}
      {!list.length && <p className="none-yet">No matching shortcuts</p>}
    </>
  );
}

export function KeptChats({
  chats,
  keep,
  set,
  setKeep,
  erase,
}: {
  chats: Chat[];
  keep: boolean;
  set: (chats: Chat[]) => void;
  setKeep: (keep: boolean) => void;
  erase: (chat: Chat) => void;
}) {
  const archived = chats.filter((c) => c.archived);
  return (
    <>
      <Group title="On this computer">
        <Row
          label="Keep chats after you quit"
          hint="Encrypted for your account. Messages with passwords or codes are left out, and so are pictures, screen text and file changes. The oldest go first when space runs out."
        >
          <Switch on={keep} set={setKeep} />
        </Row>
      </Group>
      <Group title="Archived">
        {archived.length ? (
          archived.map((c) => (
            <article key={c.id}>
              <div>
                <p>{c.title}</p>
                <small>
                  {c.project} · {ago(c.at)}
                </small>
              </div>
              <button
                className="quiet icon"
                title="Move back"
                aria-label={"Move back " + c.title}
                onClick={() => set(change(chats, c.id, { archived: false }))}
              >
                <ArchiveRestore />
              </button>
              <button
                className="quiet icon"
                title="Delete"
                aria-label={"Delete " + c.title}
                onClick={() => erase(c)}
              >
                <Trash2 />
              </button>
            </article>
          ))
        ) : (
          <Row label="No archived chats" />
        )}
      </Group>
    </>
  );
}
