//! Finds programs the user installed. Looks at files only and never starts a process.
use std::{
    env,
    path::{Path, PathBuf},
};
#[cfg(not(windows))]
use std::{ffi::OsString, process::Command};

/// PATH, plus the usual install folders on Unix: a desktop launcher starts apps without the
/// shell profile that puts Node, Homebrew and npm programs on PATH.
pub fn search_path() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = env::var_os("PATH")
        .map(|path| env::split_paths(&path).collect())
        .unwrap_or_default();
    if cfg!(unix)
        && let Some(home) = env::home_dir()
    {
        dirs.extend(install_dirs(&home));
    }
    let bundle = env::var_os("APPDIR").map(PathBuf::from);
    dirs.retain(|dir| {
        dir.is_absolute()
            && !bundle
                .as_ref()
                .is_some_and(|bundle| dir.starts_with(bundle))
    });
    dirs
}

/// Starts a program as the user's own shell would: with the folders above, and without the
/// libraries, Python and GTK of an AppImage, which break everything outside it.
#[cfg(not(windows))]
pub fn as_user(command: &mut Command) -> &mut Command {
    if let Some(bundle) = env::var_os("APPDIR") {
        for (name, rest) in bundled(env::vars_os(), Path::new(&bundle)) {
            match rest {
                Some(value) => command.env(name, value),
                None => command.env_remove(name),
            };
        }
    }
    // Agents and npm scripts start node, git and shells by name.
    if let Ok(path) = env::join_paths(search_path()) {
        command.env("PATH", path);
    }
    command
}

/// The variables that point into the bundle, with what is left of them.
#[cfg(not(windows))]
pub fn bundled(
    variables: impl IntoIterator<Item = (OsString, OsString)>,
    bundle: &Path,
) -> Vec<(OsString, Option<OsString>)> {
    variables
        .into_iter()
        .filter_map(|(name, value)| {
            let (inside, rest): (Vec<_>, Vec<_>) = env::split_paths(&value)
                .filter(|path| !path.as_os_str().is_empty())
                .partition(|path| path.starts_with(bundle));
            let rest = (!rest.is_empty()).then(|| env::join_paths(rest).ok());
            (!inside.is_empty()).then_some((name, rest.flatten()))
        })
        .collect()
}

pub fn executable(name: &str) -> Option<PathBuf> {
    let file = format!("{name}{}", env::consts::EXE_SUFFIX);
    search_path()
        .into_iter()
        .map(|dir| dir.join(&file))
        .find(|path| runnable(path))
}

fn runnable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    path.is_file()
}

fn install_dirs(home: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(settings) = std::fs::read_to_string(home.join(".npmrc")) {
        dirs.extend(settings.lines().filter_map(|line| {
            let (name, value) = line.split_once('=')?;
            let value = value.trim().trim_matches('"');
            let value = value.replace("${HOME}", &home.to_string_lossy());
            let prefix = match value.strip_prefix("~/") {
                Some(rest) => home.join(rest),
                None => PathBuf::from(value),
            };
            (name.trim() == "prefix").then(|| prefix.join("bin"))
        }));
    }
    dirs.extend(
        [
            ".local/bin",
            ".npm-global/bin",
            ".volta/bin",
            ".bun/bin",
            ".local/share/pnpm",
            "Library/pnpm",
            ".local/share/mise/shims",
            ".asdf/shims",
            ".local/share/fnm/aliases/default/bin",
            "Library/Application Support/fnm/aliases/default/bin",
        ]
        .map(|dir| home.join(dir)),
    );
    // nvm has no stable link to its default version, so prefer the newest one.
    let mut versions: Vec<_> = std::fs::read_dir(home.join(".nvm/versions/node"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .collect();
    versions.sort_by_key(|path| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let numbers = name.trim_start_matches('v').split('.');
        std::cmp::Reverse(
            numbers
                .map(|n| n.parse().unwrap_or(0))
                .collect::<Vec<u32>>(),
        )
    });
    dirs.extend(versions.into_iter().map(|path| path.join("bin")));
    dirs.extend(
        [
            "/opt/homebrew/bin",
            "/home/linuxbrew/.linuxbrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/snap/bin",
        ]
        .map(PathBuf::from),
    );
    dirs
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[cfg(not(windows))]
    fn an_appimage_keeps_its_libraries_to_itself() {
        let variables = [
            ("PYTHONHOME", "/tmp/.mount_a/usr/"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_a/usr/lib/::/opt/lib"),
            ("HOME", "/home/me"),
        ]
        .map(|(name, value)| (name.into(), value.into()));
        let expected: Vec<(OsString, Option<OsString>)> = vec![
            ("PYTHONHOME".into(), None),
            ("LD_LIBRARY_PATH".into(), Some("/opt/lib".into())),
        ];
        assert_eq!(bundled(variables, Path::new("/tmp/.mount_a")), expected);
    }
    #[test]
    fn finds_node_managers_without_a_shell_profile() {
        let home = tempfile::tempdir().unwrap();
        let nvm = home.path().join(".nvm/versions/node");
        for version in ["v9.11.2", "v24.1.0", "v22.20.0"] {
            std::fs::create_dir_all(nvm.join(version)).unwrap();
        }
        std::fs::write(home.path().join(".npmrc"), "a=b\nprefix = ~/npm\n").unwrap();
        let dirs = install_dirs(home.path());
        assert_eq!(dirs[0], home.path().join("npm/bin"));
        let managed: Vec<_> = dirs.iter().filter(|d| d.starts_with(&nvm)).collect();
        assert_eq!(managed[0], &nvm.join("v24.1.0/bin"));
        assert_eq!(managed[2], &nvm.join("v9.11.2/bin"));
    }
}
