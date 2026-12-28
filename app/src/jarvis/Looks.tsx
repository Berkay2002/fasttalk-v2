import { useState } from "react";
import {
  ChevronRight,
  Copy,
  Download,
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
  useScheme,
  type Look,
  type Prefs,
} from "../prefs";
import { combos, keysOf, showKeys, usable, type Command } from "../shortcuts";
import { keys } from "../platform";
import { ago, change, type Chat } from "./chats";
import { Group, Row, Switch } from "./Settings";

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

const presetOf = (look: Look, side: "dark" | "light") =>
  Object.keys(presets).find((n) => {
    const [bg, ink, accent] = presets[n][side];
    return look.bg === bg && look.ink === ink && look.accent === accent;
  });

// The colours of the mode on screen now. A preset has a light and a dark
// side. The other one follows, unless you made it yourself.
function Theme() {
  const prefs = usePrefs();
  const side = useScheme();
  const look = prefs[side];
  const [paste, setPaste] = useState(false);
  const set = (patch: Partial<Look>) =>
    setPrefs({ [side]: { ...look, ...patch } });
  const name = presetOf(look, side);
  const colour = (
    label: string,
    key: "accent" | "bg" | "ink",
    hint: string,
  ) => (
    <Row label={label} hint={hint}>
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
            aria-label={label}
            value={look[key] || "#3a83f7"}
            onChange={(e) => set({ [key]: e.target.value })}
          />
        </span>
      </span>
    </Row>
  );
  return (
    <>
      <Row label="Theme" hint="Start with a preset, then change its colors">
        <span className="pair">
          <button
            type="button"
            className="quiet icon"
            title="Import theme"
            aria-label="Import theme"
            aria-expanded={paste}
            onClick={() => setPaste(!paste)}
          >
            <Download />
          </button>
          <button
            type="button"
            className="quiet icon"
            title="Copy theme"
            aria-label="Copy theme"
            onClick={() => copy(JSON.stringify(look), "Theme copied")}
          >
            <Copy />
          </button>
          <span className="themes">
            <b
              aria-hidden
              style={{ background: look.bg, color: look.accent || look.ink }}
            >
              Aa
            </b>
            <select
              aria-label="Theme"
              value={name ?? ""}
              onChange={(e) => {
                const sides = presets[e.target.value];
                const of = (s: "dark" | "light") => {
                  if (s !== side && !presetOf(prefs[s], s)) return prefs[s];
                  const [bg, ink, accent] = sides[s];
                  return { ...prefs[s], bg, ink, accent };
                };
                setPrefs({ dark: of("dark"), light: of("light") });
              }}
            >
              {!name && <option value="">Custom</option>}
              {Object.keys(presets).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </span>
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
          <button>Import</button>
        </form>
      )}
      {colour("Accent", "accent", "Set the color of highlights and switches")}
      {colour("Background", "bg", "Set the color behind the app")}
      {colour("Text", "ink", "Set the main text color")}
      <Row label="Contrast" hint="Make lines and quiet text easier to see">
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.1}
          value={look.k}
          onChange={(e) => set({ k: Number(e.target.value) })}
        />
      </Row>
    </>
  );
}

function Font({
  label,
  hint,
  name,
  size,
  min,
}: {
  label: string;
  hint: string;
  name: "uiFont" | "codeFont";
  size: "size" | "codeSize";
  min: number;
}) {
  const prefs = usePrefs();
  return (
    <Row label={label} hint={hint}>
      <span className="pair">
        <input
          aria-label={label}
          placeholder="Default"
          value={prefs[name]}
          maxLength={80}
          onChange={(e) => setPrefs({ [name]: e.target.value })}
        />
        <input
          type="number"
          aria-label={label + " size"}
          title="Size"
          min={min}
          max={20}
          step={0.5}
          value={prefs[size]}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= min && v <= 20) setPrefs({ [size]: v });
          }}
        />
        <small>px</small>
      </span>
    </Row>
  );
}

export function Appearance() {
  const p = usePrefs();
  return (
    <>
      <Group title="Visual style">
        <Row
          label="Color mode"
          hint="Use light or dark colors, or follow your system"
        >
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
        <Theme />
        <Font
          label="Font"
          hint="Set the font for menus, controls and chats"
          name="uiFont"
          size="size"
          min={11}
        />
      </Group>
      <details className="group">
        <summary>
          Advanced
          <ChevronRight className="turn-arrow" />
        </summary>
        <div>
          <Font
            label="Code font"
            hint="Set the font for code and file changes"
            name="codeFont"
            size="codeSize"
            min={10}
          />
          <Row
            label="Change markers"
            hint="Show changed lines with colors or + and − signs"
          >
            <Choice<Prefs["marks"]>
              label="Change markers"
              value={p.marks}
              set={(marks) => setPrefs({ marks })}
              options={[
                ["color", "Color"],
                ["signs", "+/−"],
              ]}
            />
          </Row>
          <Row
            label="Wrap code"
            hint="Break long lines instead of scrolling sideways"
          >
            <Switch on={p.wrap} set={(wrap) => setPrefs({ wrap })} />
          </Row>
          <Row
            label="Reduce motion"
            hint="Use fewer animations, or follow your system"
          >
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
          <Row
            label="Pointer cursor"
            hint="Show a hand when you point at something you can click"
          >
            <Switch on={p.pointer} set={(pointer) => setPrefs({ pointer })} />
          </Row>
          <Row
            label="Reset appearance"
            hint="Go back to the original colors and fonts"
          >
            <button
              type="button"
              onClick={() => {
                const { dark, light, uiFont, codeFont, size, codeSize } =
                  defaults;
                const old = p;
                setPrefs({ dark, light, uiFont, codeFont, size, codeSize });
                toast("Appearance reset", () => setPrefs(old));
              }}
            >
              Reset
            </button>
          </Row>
        </div>
      </details>
    </>
  );
}

export function Typing() {
  const p = usePrefs();
  return (
    <Group title="Composer">
      <Row
        label="Send message"
        hint="Choose when Enter sends a message or starts a new line"
      >
        <Choice<Prefs["send"]>
          label="Send message"
          value={p.send}
          set={(send) => setPrefs({ send })}
          options={[
            ["enter", "Enter"],
            ["mod", showKeys("Mod+Enter")],
          ]}
        />
      </Row>
      <Row
        label="Follow-up behavior"
        hint={
          "Queue new messages while an agent works, or steer it right away. " +
          showKeys("Mod+Shift+Enter") +
          " does the opposite for one message"
        }
      >
        <Choice<Prefs["followUp"]>
          label="Follow-up behavior"
          value={p.followUp}
          set={(followUp) => setPrefs({ followUp })}
          options={[
            ["queue", "Queue"],
            ["steer", "Steer"],
          ]}
        />
      </Row>
    </Group>
  );
}
export const Attention = () => (
  <Row
    label="Answer alert"
    hint="Flash the window when an answer is ready and you’re in another app"
  >
    <Switch
      on={usePrefs().attention}
      set={(attention) => setPrefs({ attention })}
    />
  </Row>
);

export function Shortcuts({ commands }: { commands: Command[] }) {
  const own = usePrefs().keys;
  const [query, setQuery] = useState("");
  const [waiting, setWaiting] = useState("");
  const [kind, setKind] = useState("All");
  const q = query.toLowerCase();
  const list = commands.filter(
    (c) =>
      !c.hidden &&
      (kind === "All" || c.group === kind) &&
      (c.title.toLowerCase().includes(q) ||
        keysOf(c, own).some((k) => showKeys(k).toLowerCase().includes(q))),
  );
  const save = (id: string, combo: string) =>
    setPrefs({ keys: { ...own, [id]: combo } });
  return (
    <>
      <div className="group">
        <div className="tools">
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
            {!!Object.keys(own).length && (
              <button
                type="button"
                onClick={() => {
                  setPrefs({ keys: {} });
                  toast("Shortcuts reset", () => setPrefs({ keys: own }));
                }}
              >
                Reset all
              </button>
            )}
          </div>
          <div className="chips" role="radiogroup" aria-label="Show">
            {[
              "All",
              ...new Set(commands.filter((c) => !c.hidden).map((c) => c.group)),
            ].map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={k === kind}
                onClick={() => setKind(k)}
              >
                {k}
              </button>
            ))}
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
                    <button
                      type="button"
                      title="Change"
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
                      ) : mine.length ? (
                        <kbd>{showKeys(mine[0])}</kbd>
                      ) : (
                        "Unassigned"
                      )}
                    </button>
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
      <Group>
        <Row
          label="Keep chats after you quit"
          hint="Encrypted on this computer, without passwords, pictures or screen text"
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
                type="button"
                aria-label={"Unarchive " + c.title}
                onClick={() => set(change(chats, c.id, { archived: false }))}
              >
                Unarchive
              </button>
              <button
                type="button"
                className="remove"
                aria-label={"Delete " + c.title}
                onClick={() => erase(c)}
              >
                Delete
              </button>
            </article>
          ))
        ) : (
          <Row
            label="No archived chats"
            hint="Chats you archive in the sidebar stay here"
          />
        )}
      </Group>
    </>
  );
}
