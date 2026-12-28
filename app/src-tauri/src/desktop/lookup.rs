//! What the message field can point at in an agent's folder: files, pull requests and skills.
use super::{Result, message, programs};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::VecDeque,
    env, fs,
    io::Read,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

// shortcut: larger folders are listed in part, search in Rust once that gets in the way.
const MOST_FILES: usize = 20_000;

fn checked(cwd: &Path) -> Result<()> {
    if cwd.is_absolute() && cwd.is_dir() {
        Ok(())
    } else {
        Err("Choose an existing project folder in settings.".into())
    }
}

/// The folder of a project that was given none, so an agent always has somewhere to work.
#[tauri::command]
pub fn desktop_folder(project: String) -> Result<PathBuf> {
    let home = env::home_dir().ok_or("Cannot find your home folder.")?;
    let folder = home.join("FastTalk").join(folder_name(&project));
    fs::create_dir_all(&folder).map_err(message)?;
    Ok(folder)
}

/// One folder name that every system accepts, never a path.
fn folder_name(project: &str) -> String {
    let name: String = project
        .chars()
        .take(60)
        .map(|c| {
            if c.is_alphanumeric() || " -_.".contains(c) {
                c
            } else {
                '-'
            }
        })
        .collect();
    let name = name.trim_matches([' ', '.']);
    // Windows keeps these names for devices, also with an ending.
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_lowercase();
    let device = ["con", "prn", "aux", "nul"].contains(&stem.as_str())
        || (stem.len() == 4
            && (stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.ends_with(|c: char| c.is_ascii_digit()));
    match name {
        "" => "General".into(),
        _ if device => format!("_{name}"),
        _ => name.into(),
    }
}

async fn run(program: &str, args: &[&str], cwd: &Path, seconds: u64) -> Result<Vec<u8>> {
    let path = programs::executable(program).ok_or(format!("{program} is not installed."))?;
    let mut command = tokio::process::Command::new(path);
    command
        .args(args)
        .current_dir(cwd)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GH_PROMPT_DISABLED", "1")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    #[cfg(not(windows))]
    programs::as_user(command.as_std_mut());
    let output = tokio::time::timeout(Duration::from_secs(seconds), command.output())
        .await
        .map_err(|_| format!("{program} took too long."))?
        .map_err(message)?;
    if !output.status.success() {
        let text = String::from_utf8_lossy(&output.stderr);
        return Err(text
            .lines()
            .next()
            .unwrap_or("It failed.")
            .chars()
            .take(200)
            .collect());
    }
    Ok(output.stdout)
}

/// Files under the folder, relative and with forward slashes. Git leaves out what it ignores.
#[tauri::command]
pub async fn desktop_files(cwd: PathBuf) -> Result<Vec<String>> {
    checked(&cwd)?;
    // Asking first also keeps macOS from offering to install its developer tools.
    if cwd.ancestors().any(|dir| dir.join(".git").exists()) {
        // The folder's own settings may name a program for Git to start. This one is not needed.
        let args = [
            "-c",
            "core.fsmonitor=false",
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--deduplicate",
        ];
        if let Ok(listed) = run("git", &args, &cwd, 10).await {
            return Ok(listed
                .split(|byte| *byte == 0)
                .filter_map(|name| std::str::from_utf8(name).ok())
                .filter(|name| !name.is_empty() && !name.contains(char::is_control))
                .take(MOST_FILES)
                .map(str::to_owned)
                .collect());
        }
    }
    tauri::async_runtime::spawn_blocking(move || walk(&cwd))
        .await
        .map_err(message)
}

/// Nearest files first, without hidden folders, links or what tools generate.
fn walk(root: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let mut queue = VecDeque::from([root.to_owned()]);
    let mut seen = 0;
    while let Some(dir) = queue.pop_front() {
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            seen += 1;
            if seen > MOST_FILES {
                return files;
            }
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if name.starts_with('.') || name.contains(char::is_control) {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if !["node_modules", "target", "dist", "__pycache__"].contains(&name) {
                    queue.push_back(entry.path());
                }
            } else if kind.is_file()
                && let Ok(path) = entry.path().strip_prefix(root)
            {
                files.push(path.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    files
}

/// The newest pull requests of the folder's repository, through GitHub's own command.
#[tauri::command]
pub async fn desktop_pull_requests(cwd: PathBuf) -> Result<Value> {
    checked(&cwd)?;
    let args = [
        "pr",
        "list",
        "--state",
        "all",
        "--limit",
        "99",
        "--json",
        "number,title,state,isDraft",
    ];
    serde_json::from_slice(&run("gh", &args, &cwd, 20).await?).map_err(message)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Skill {
    name: String,
    description: String,
    scope: &'static str,
}

/// Skills the agent reads from your account and from the folder. The folder's own win.
// shortcut: skills inside Claude plugins are not listed, add them when someone misses one.
#[tauri::command]
pub async fn desktop_skills(agent: String, cwd: PathBuf) -> Result<Vec<Skill>> {
    checked(&cwd)?;
    let home = env::home_dir().ok_or("Cannot find your home folder.")?;
    let own = |variable: &str, folder: &str| {
        env::var_os(variable)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .unwrap_or_else(|| home.join(folder))
            .join("skills")
    };
    let places = match agent.as_str() {
        "claude" => vec![
            (cwd.join(".claude/skills"), "Project"),
            (own("CLAUDE_CONFIG_DIR", ".claude"), "Personal"),
        ],
        "codex" => vec![
            (cwd.join(".agents/skills"), "Project"),
            (cwd.join(".codex/skills"), "Project"),
            (home.join(".agents/skills"), "Personal"),
            (own("CODEX_HOME", ".codex"), "Personal"),
            (own("CODEX_HOME", ".codex").join(".system"), "System"),
        ],
        "hermes" => vec![(own("HERMES_HOME", ".hermes"), "Personal")],
        _ => return Err("Unknown agent".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut skills: Vec<Skill> = Vec::new();
        for (place, scope) in places {
            for skill in skills_in(&place, scope, agent == "hermes") {
                if !skills.iter().any(|s| s.name == skill.name) {
                    skills.push(skill);
                }
            }
        }
        skills.sort_by(|a, b| a.name.cmp(&b.name));
        skills
    })
    .await
    .map_err(message)
}

fn skills_in(place: &Path, scope: &'static str, grouped: bool) -> Vec<Skill> {
    let mut found = Vec::new();
    for entry in fs::read_dir(place)
        .into_iter()
        .flatten()
        .flatten()
        .take(500)
    {
        let dir = entry.path();
        let mut text = String::new();
        let opened = fs::File::open(dir.join("SKILL.md"));
        match opened {
            Ok(file) => {
                // Only the start is needed, and a cut in the middle of a letter does no harm.
                let mut bytes = Vec::new();
                if file.take(16_000).read_to_end(&mut bytes).is_ok() {
                    text = String::from_utf8_lossy(&bytes).into_owned();
                }
            }
            // Hermes sorts its skills into folders by subject.
            Err(_) if grouped => found.extend(skills_in(&dir, scope, false)),
            Err(_) => {}
        }
        let folder = entry.file_name().to_string_lossy().into_owned();
        found.extend(describe(&text, &folder, scope));
    }
    found
}

/// The name and description between the first two `---` lines.
fn describe(text: &str, folder: &str, scope: &'static str) -> Option<Skill> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let mut fields: Vec<(String, String)> = Vec::new();
    for line in lines.take_while(|line| line.trim_end() != "---") {
        if line.starts_with([' ', '\t']) {
            // A value may go on over several indented lines.
            if let Some((_, value)) = fields.last_mut() {
                if !value.is_empty() {
                    value.push(' ');
                }
                value.push_str(line.trim());
            }
        } else if let Some((key, value)) = line.split_once(':') {
            let value = value.trim();
            let value = if [">", ">-", "|", "|-"].contains(&value) {
                ""
            } else {
                value
            };
            fields.push((key.trim().into(), value.into()));
        }
    }
    let field = |name: &str| {
        fields
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.trim_matches(['"', '\'']).to_owned())
            .filter(|value| !value.is_empty())
    };
    if field("user-invocable").as_deref() == Some("false") {
        return None;
    }
    let name = field("name").unwrap_or_else(|| folder.into());
    name.chars()
        .all(|c| c.is_alphanumeric() || "-_:.".contains(c))
        .then(|| Skill {
            name,
            description: field("description")
                .unwrap_or_default()
                .chars()
                .take(300)
                .collect(),
            scope,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_a_skill_says_about_itself() {
        let skill = |text| describe(text, "folder", "Personal");
        let plain = skill("---\nname: review\ndescription: \"Reads: a diff\"\n---\n# Hi").unwrap();
        assert_eq!(
            (plain.name.as_str(), plain.description.as_str()),
            ("review", "Reads: a diff")
        );
        let folded = skill("---\r\ndescription: >-\r\n  Two\r\n  lines\r\n---\r\n").unwrap();
        assert_eq!(
            (folded.name.as_str(), folded.description.as_str()),
            ("folder", "Two lines")
        );
        assert_eq!(skill("---\nname: x\nuser-invocable: false\n---"), None);
        assert_eq!(skill("---\nname: rm -rf\n---"), None);
        assert_eq!(skill("# No header"), None);
    }

    #[test]
    fn a_project_name_never_becomes_a_path() {
        for (project, folder) in [
            ("General", "General"),
            ("Årsmöte 2.4", "Årsmöte 2.4"),
            ("../../etc", "-..-etc"),
            ("C:\\Windows", "C--Windows"),
            ("..", "General"),
            ("  ", "General"),
            ("nul", "_nul"),
            ("COM1.txt", "_COM1.txt"),
            ("Console", "Console"),
            ("done.", "done"),
        ] {
            assert_eq!(folder_name(project), folder);
        }
    }

    #[test]
    fn lists_a_folder_with_and_without_git() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src/deep")).unwrap();
        fs::create_dir_all(root.join("node_modules/x")).unwrap();
        for name in ["a.md", "src/deep/b.ts", "node_modules/x/c.js", ".env"] {
            fs::write(root.join(name), "").unwrap();
        }
        assert_eq!(walk(root), ["a.md", "src/deep/b.ts"]);
        let list = || tauri::async_runtime::block_on(desktop_files(root.to_owned())).unwrap();
        assert_eq!(list(), ["a.md", "src/deep/b.ts"]);
        let git = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(root)
            .status();
        if git.is_ok_and(|status| status.success()) {
            fs::write(root.join(".gitignore"), "node_modules\n.env\n").unwrap();
            assert_eq!(list(), [".gitignore", "a.md", "src/deep/b.ts"]);
        }
    }
}
