import { useState } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Brain,
  ChevronRight,
  Ellipsis,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  ListFilter,
  LoaderCircle,
  PanelBottomClose,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings2,
  SquarePen,
  Trash2,
} from "lucide-react";
import { os } from "../platform";
import { Resizer } from "../components/Resizer";
import {
  askFor,
  contextMenu,
  openMenu,
  type Item,
} from "../components/Overlay";
import { setPrefs, usePrefs } from "../prefs";
import { ago, order, type Chat } from "./chats";

const hideLabel = os === "macos" ? "Hide in menu bar" : "Hide in tray";
const first = 5; // Chats to show per project before "Show more".

type Props = {
  project: string;
  projects: string[];
  chats: Chat[];
  current: string;
  state: "" | "working" | "waiting"; // What the open chat's agent is doing.
  loaded: boolean;
  kept: boolean; // Chats survive a restart.
  keep: () => void;
  menu: (chat: Chat) => Item[];
  pin: (chat: Chat) => void;
  archive: (chat: Chat) => void;
  open: (chat: Chat) => void;
  create: (project?: string) => void;
  add: (name: string) => void;
  rename: (from: string, to: string) => void;
  remove: (project: string) => void;
  search: () => void;
  back?: () => void;
  forward?: () => void;
  settings: (section?: string) => void;
  workflows?: () => void;
  hide: () => void;
  close: () => void;
  tip: (id: string, text: string) => string; // Adds a command's shortcut.
};

export function Sidebar(p: Props) {
  const { group, sort, closed } = usePrefs();
  const [all, setAll] = useState<string[]>([]);
  const chats = order(
    p.chats.filter((c) => !c.archived),
    sort,
  );
  const pinned = chats.filter((c) => c.pinned);
  const rest = chats.filter((c) => !c.pinned);
  const row = (chat: Chat) => {
    const mine = chat.id === p.current;
    const state = mine ? p.state : "";
    return (
      <div
        key={chat.id}
        className={"chat" + (chat.unread ? " unread" : "")}
        onContextMenu={(e) => contextMenu(e, p.menu(chat))}
      >
        <button
          className="quiet item"
          aria-current={mine || undefined}
          title={chat.title.length > 26 ? chat.title : undefined}
          onClick={() => p.open(chat)}
          onDoubleClick={() => {
            const rename = p
              .menu(chat)
              .find((i) => i !== "-" && "label" in i && i.label === "Rename");
            if (rename && rename !== "-" && "run" in rename) rename.run?.();
          }}
        >
          <span>{chat.title}</span>
          {state === "working" ? (
            <LoaderCircle className="spin" aria-label="Working" />
          ) : state === "waiting" ? (
            <small className="needs">Needs you</small>
          ) : chat.unread ? (
            <i aria-label="Unread" />
          ) : (
            <small>{ago(chat[sort])}</small>
          )}
        </button>
        <div>
          <button
            className="quiet icon"
            title={chat.pinned ? "Unpin" : "Pin"}
            aria-label={(chat.pinned ? "Unpin " : "Pin ") + chat.title}
            onClick={() => p.pin(chat)}
          >
            {chat.pinned ? <PinOff /> : <Pin />}
          </button>
          <button
            className="quiet icon"
            title="Archive"
            aria-label={"Archive " + chat.title}
            onClick={() => p.archive(chat)}
          >
            <Archive />
          </button>
        </div>
      </div>
    );
  };
  const some = (key: string, list: Chat[]) => (
    <>
      {list.slice(0, all.includes(key) ? undefined : first).map(row)}
      {list.length > first && (
        <button
          className="quiet item more"
          onClick={() =>
            setAll(
              all.includes(key) ? all.filter((k) => k !== key) : [...all, key],
            )
          }
        >
          {all.includes(key) ? "Show less" : "Show more"}
        </button>
      )}
    </>
  );
  const projectMenu = (name: string): Item[] => [
    {
      label: "New chat",
      icon: <SquarePen />,
      run: () => p.create(name),
    },
    {
      label: "Rename",
      icon: <Pencil />,
      off: name === "General" && "This one keeps its name",
      run: async () => {
        const to = await askFor({
          title: "Rename project",
          value: name,
          action: "Rename",
        });
        if (to && to !== name) p.rename(name, to);
      },
    },
    "-",
    {
      label: "Remove",
      icon: <Trash2 />,
      danger: true,
      off: name === "General" && "This one always stays",
      run: () => p.remove(name),
    },
  ];
  const addProject = async () => {
    const name = await askFor({
      title: "New project",
      body: "Chats, notes and agents are kept per project.",
      value: "",
      action: "Create",
    });
    if (name) p.add(name);
  };
  return (
    <nav className="sidebar" aria-label="FastTalk">
      <div className="bar" data-tauri-drag-region>
        <button
          className="quiet icon"
          title={p.tip("sidebar", "Hide sidebar")}
          aria-label="Hide sidebar"
          onClick={p.close}
        >
          <PanelLeft />
        </button>
        <button
          className="quiet icon"
          title={p.tip("back", "Back")}
          aria-label="Back"
          disabled={!p.back}
          onClick={p.back}
        >
          <ArrowLeft />
        </button>
        <button
          className="quiet icon"
          title={p.tip("forward", "Forward")}
          aria-label="Forward"
          disabled={!p.forward}
          onClick={p.forward}
        >
          <ArrowRight />
        </button>
      </div>
      <div className="lists foot">
        <button className="quiet item" onClick={() => p.create()}>
          <SquarePen />
          <span>New chat</span>
        </button>
        <button className="quiet item" onClick={p.search}>
          <Search />
          <span>Search</span>
        </button>
        <button
          className="quiet item"
          disabled={!p.loaded}
          onClick={() => p.settings("memory")}
        >
          <Brain />
          <span>Memory</span>
        </button>
        <button
          className="quiet item"
          disabled={!p.workflows}
          title={p.workflows ? undefined : "Stop the conversation to open it"}
          onClick={p.workflows}
        >
          <FlaskConical />
          <span>Workflow lab</span>
        </button>
      </div>
      <div className="lists chats">
        {!!pinned.length && (
          <>
            <h2>Pinned</h2>
            {pinned.map(row)}
          </>
        )}
        <h2>
          {group === "project" ? "Projects" : "Chats"}
          <span>
            <button
              className="quiet icon"
              title="Sort and group"
              aria-label="Sort and group chats"
              onClick={(e) =>
                openMenu(e.currentTarget, [
                  { heading: "Group" },
                  {
                    label: "By project",
                    on: group === "project",
                    run: () => setPrefs({ group: "project" }),
                  },
                  {
                    label: "In one list",
                    on: group === "list",
                    run: () => setPrefs({ group: "list" }),
                  },
                  "-",
                  { heading: "Sort by" },
                  {
                    label: "Last used",
                    on: sort === "at",
                    run: () => setPrefs({ sort: "at" }),
                  },
                  {
                    label: "Created",
                    on: sort === "created",
                    run: () => setPrefs({ sort: "created" }),
                  },
                  "-",
                  {
                    label: "Archived chats",
                    icon: <Archive />,
                    run: () => p.settings("chats"),
                  },
                ])
              }
            >
              <ListFilter />
            </button>
            <button
              className="quiet icon"
              title="New project"
              aria-label="Add a project"
              disabled={!p.loaded || p.projects.length >= 24}
              onClick={() => void addProject()}
            >
              <FolderPlus />
            </button>
          </span>
        </h2>
        {group === "list"
          ? some("", rest)
          : p.projects.map((name) => {
              const list = rest.filter((c) => c.project === name);
              const shut = closed.includes(name);
              return (
                <section key={name} aria-label={name}>
                  <div
                    className="chat project"
                    onContextMenu={(e) => contextMenu(e, projectMenu(name))}
                  >
                    <button
                      className="quiet item"
                      aria-expanded={!shut}
                      title={name.length > 24 ? name : undefined}
                      onClick={() =>
                        setPrefs({
                          closed: shut
                            ? closed.filter((c) => c !== name)
                            : [...closed, name],
                        })
                      }
                    >
                      {shut ? <Folder /> : <FolderOpen />}
                      <span>{name}</span>
                      <ChevronRight className="turn-arrow" />
                    </button>
                    <div>
                      <button
                        className="quiet icon"
                        title="Project menu"
                        aria-label={"Menu for " + name}
                        onClick={(e) =>
                          openMenu(e.currentTarget, projectMenu(name))
                        }
                      >
                        <Ellipsis />
                      </button>
                      <button
                        className="quiet icon"
                        title={"New chat in " + name}
                        aria-label={"New chat in " + name}
                        onClick={() => p.create(name)}
                      >
                        <SquarePen />
                      </button>
                    </div>
                  </div>
                  {!shut &&
                    (list.length ? (
                      some(name, list)
                    ) : (
                      <small className="none-yet">No chats</small>
                    ))}
                </section>
              );
            })}
      </div>
      <div className="lists foot">
        {p.loaded && !p.kept && !!chats.length && (
          <div className="keep">
            <small>Chats go away when you quit.</small>
            <button className="quiet" onClick={p.keep}>
              Keep chats
            </button>
          </div>
        )}
        <div>
          <button
            className="quiet item"
            aria-label="Settings and memory"
            title={p.tip("settings", "Settings")}
            disabled={!p.loaded}
            onClick={() => p.settings()}
          >
            <Settings2 />
            <span>Settings</span>
          </button>
          <button
            className="quiet icon"
            title={hideLabel}
            aria-label={hideLabel}
            onClick={p.hide}
          >
            <PanelBottomClose />
          </button>
        </div>
      </div>
      <Resizer panel="nav" label="Sidebar width" close={p.close} />
    </nav>
  );
}
