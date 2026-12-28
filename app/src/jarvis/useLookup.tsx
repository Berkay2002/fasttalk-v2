import { useCallback, useEffect, useRef, useState } from "react";
import {
  File,
  FileCode,
  FileImage,
  FileText,
  Folder,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Package,
  Settings,
  UserRound,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../bridge";
import type { Workspace } from "./capabilities";
import type { Suggestion } from "./Composer";
import { findFiles, mention, type Sign } from "./lookup";

type Pull = { number: number; title: string; state: string; isDraft: boolean };
type Skill = {
  name: string;
  description: string;
  scope: "Project" | "Personal" | "System";
};
type Found = {
  "@"?: string[];
  "#"?: Pull[];
  $?: Skill[];
};
const commands = {
  "@": "desktop_files",
  "#": "desktop_pull_requests",
  $: "desktop_skills",
} as const;
const kinds: [RegExp, typeof File][] = [
  [/\.(png|jpe?g|gif|svg|webp|ico|bmp|avif)$/i, FileImage],
  [/\.(md|txt|rst|pdf|docx?|csv|log)$/i, FileText],
  [/\.\w{1,5}$/, FileCode],
];
const scopes = { Project: Folder, Personal: UserRound, System: Settings };
const pull = (p: Pull) =>
  p.state === "MERGED"
    ? ([GitMerge, "merged"] as const)
    : p.state === "CLOSED"
      ? ([GitPullRequestClosed, "closed"] as const)
      : p.isDraft
        ? ([GitPullRequestDraft, "draft"] as const)
        : ([GitPullRequest, "open"] as const);

// Files, pull requests and skills of the agent's folder. They are read when you
// type their sign, and what was found before stays up until the new answer is in.
export function useLookup(workspace?: Workspace) {
  const agent = workspace?.agent;
  const cwd = workspace?.cwd;
  const [found, setFound] = useState<Found>({});
  const [failed, setFailed] = useState<Partial<Record<Sign, string>>>({});
  const place = useRef("");
  place.current = agent + "\n" + cwd;
  useEffect(() => {
    setFound({});
    setFailed({});
  }, [agent, cwd]);
  const look = useCallback(
    async (sign: Sign) => {
      if (sign === "/" || !cwd) return [];
      const at = agent + "\n" + cwd;
      try {
        const list = await invoke<unknown[]>(commands[sign], { agent, cwd });
        if (place.current !== at) return [];
        setFound((old) => ({ ...old, [sign]: list }));
        setFailed((old) => ({ ...old, [sign]: undefined }));
        return list;
      } catch (e) {
        if (place.current === at)
          setFailed((old) => ({ ...old, [sign]: errorMessage(e) }));
        return [];
      }
    },
    [agent, cwd],
  );
  function suggest(sign: Sign, query: string): Suggestion[] {
    const q = query.toLowerCase();
    if (sign === "@")
      return findFiles(found["@"] ?? [], query).map((f) => {
        const Icon =
          f.kind === "folder"
            ? Folder
            : (kinds.find(([name]) => name.test(f.name))?.[1] ?? File);
        return {
          label: f.name,
          hint: f.folder,
          icon: <Icon />,
          insert: mention(f.kind === "folder" ? f.path + "/" : f.path),
        };
      });
    if (sign === "#")
      return (found["#"] ?? [])
        .filter((p) =>
          /^\d*$/.test(q)
            ? String(p.number).startsWith(q)
            : p.title.toLowerCase().includes(q),
        )
        .slice(0, 12)
        .map((p) => {
          const [Icon, state] = pull(p);
          return {
            label: "#" + p.number,
            hint: p.title,
            icon: <Icon className={"pull " + state} aria-label={state} />,
            insert: "#" + p.number + " ",
          };
        });
    if (sign === "$")
      return (found.$ ?? [])
        .filter((s) => (s.name + " " + s.description).toLowerCase().includes(q))
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase().includes(q)) -
            Number(a.name.toLowerCase().includes(q)),
        )
        .map((s) => {
          const Icon = scopes[s.scope] ?? Package;
          return {
            label: s.name,
            hint: s.description,
            badge: (
              <>
                <Icon />
                {s.scope} Skill
              </>
            ),
            insert: "$" + s.name + " ",
          };
        });
    return [];
  }
  // Said in place of an empty list.
  const empty = (sign: Sign) =>
    sign === "/"
      ? "No matching command"
      : !cwd
        ? ""
        : failed[sign]
          ? sign === "#"
            ? "Pull requests could not be read: " + failed[sign]
            : failed[sign]
          : !found[sign]
            ? {
                "@": "Searching files…",
                "#": "Finding pull requests…",
                $: "Searching skills…",
              }[sign]
            : {
                "@": "No matching files or folders",
                "#": "No matching pull requests",
                $: "No matching skills",
              }[sign];
  const skills = async () => ((await look("$")) as Skill[]).map((s) => s.name);
  return { look, suggest, empty, skills };
}
