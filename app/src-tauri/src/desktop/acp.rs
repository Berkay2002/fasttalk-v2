//! Process transport only. The upstream ACP SDK owns the wire protocol.
#[cfg(not(windows))]
use super::programs::as_user;
use super::{Desktop, Result, message, programs::executable};
#[cfg(not(windows))]
use fasttalk_runtime::ProcessTree as OwnedHandle;
#[cfg(windows)]
use std::os::windows::io::{FromRawHandle, OwnedHandle};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
};
use tauri::{
    State,
    ipc::{Channel, Response},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::{Child, ChildStdin, Command},
    sync::Mutex,
};
#[cfg(windows)]
use windows::Win32::{Foundation::HANDLE, System::JobObjects::*};

pub(super) struct Adapter {
    id: String,
    input: Arc<Mutex<ChildStdin>>,
    // Fields drop in order. The tree has to end before its parent is reaped.
    _tree: OwnedHandle,
    _child: Child,
}

// Dropping a session also stops adapter children such as the Codex app server.
#[cfg(not(windows))]
fn process_tree(child: &Child) -> Result<OwnedHandle> {
    OwnedHandle::new(child.id().ok_or("Agent already exited")?).map_err(message)
}
#[cfg(windows)]
fn process_tree(child: &Child) -> Result<OwnedHandle> {
    let process = child.raw_handle().ok_or("Agent already exited")?;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: the job is newly allocated, transferred once to OwnedHandle, and
    // both handles and the limits buffer remain live through these calls.
    unsafe {
        let job = CreateJobObjectW(None, None).map_err(message)?;
        let owned = OwnedHandle::from_raw_handle(job.0);
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of_val(&limits) as u32,
        )
        .map_err(message)?;
        AssignProcessToJobObject(job, HANDLE(process)).map_err(message)?;
        Ok(owned)
    }
}

// Discovery builds launch specifications only. Never start a process just to open settings.
fn launcher(agent: &str) -> Result<Command> {
    if agent == "hermes" {
        if let Some(path) = env::var_os("FASTTALK_HERMES_ACP").map(PathBuf::from) {
            if !path.is_absolute() || !path.is_file() {
                return Err(format!(
                    "FASTTALK_HERMES_ACP must point to hermes-acp{}",
                    env::consts::EXE_SUFFIX
                ));
            }
            return Ok(Command::new(path));
        }
        if let Some(path) = executable("hermes-acp") {
            return Ok(Command::new(path));
        }
        let path = executable("hermes").ok_or_else(|| {
            format!(
                "Install Hermes with ACP support and add hermes-acp{} to PATH.",
                env::consts::EXE_SUFFIX
            )
        })?;
        let mut cmd = Command::new(path);
        cmd.arg("acp");
        return Ok(cmd);
    }
    let (package, variable, cli) = match agent {
        "claude" => ("claude-agent-acp", "CLAUDE_CODE_EXECUTABLE", "claude"),
        "codex" => ("codex-acp", "CODEX_PATH", "codex"),
        _ => return Err("Unknown agent".into()),
    };
    let node = executable("node").ok_or("Install Node.js and restart FastTalk.")?;
    let script = adapter(package)?;
    // npm links the script itself. Other package managers install a runnable shim.
    let mut cmd = if script.extension().is_some_and(|e| e == "js") {
        let mut cmd = Command::new(node);
        cmd.arg(script);
        cmd
    } else {
        Command::new(script)
    };
    if env::var_os(variable).is_none()
        && let Some(path) = executable(cli)
    {
        cmd.env(variable, path);
    }
    Ok(cmd)
}

fn missing(package: &str) -> String {
    format!("Missing agent adapter. Run npm install -g @agentclientprotocol/{package}")
}

/// A chosen prefix wins. Otherwise use the command that a global npm install puts on PATH.
#[cfg(not(windows))]
fn adapter(package: &str) -> Result<PathBuf> {
    let prefix = [
        "FASTTALK_ADAPTER_PREFIX",
        "NPM_CONFIG_PREFIX",
        "npm_config_prefix",
    ]
    .iter()
    .find_map(env::var_os)
    .map(PathBuf::from)
    .filter(|p| p.is_absolute());
    let script = Path::new("node_modules/@agentclientprotocol")
        .join(package)
        .join("dist/index.js");
    prefix
        .into_iter()
        .flat_map(|root| [root.join("lib").join(&script), root.join(&script)])
        .find(|path| path.is_file())
        .or_else(|| executable(package)?.canonicalize().ok())
        .ok_or_else(|| missing(package))
}

#[cfg(windows)]
fn adapter(package: &str) -> Result<PathBuf> {
    let root = env::var_os("FASTTALK_ADAPTER_PREFIX")
        .or_else(|| env::var_os("NPM_CONFIG_PREFIX"))
        .map(PathBuf::from)
        .or_else(|| env::var_os("APPDATA").map(|p| PathBuf::from(p).join("npm")))
        .filter(|p| p.is_absolute())
        .ok_or("Cannot find the npm prefix.")?;
    let script = root
        .join("node_modules/@agentclientprotocol")
        .join(package)
        .join("dist/index.js");
    if !script.is_file() {
        return Err(missing(package));
    }
    Ok(script)
}

#[tauri::command]
pub fn desktop_agent_discover(agent: String) -> Result<()> {
    launcher(&agent).map(drop)
}

fn command(agent: &str, cwd: &Path) -> Result<Command> {
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err("Choose an existing project folder in settings.".into());
    }
    let mut cmd = launcher(agent)?;
    cmd.env_remove("FASTTALK_ADAPTER_PREFIX")
        .env_remove("FASTTALK_HERMES_ACP")
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    #[cfg(not(windows))]
    as_user(cmd.process_group(0).as_std_mut());
    Ok(cmd)
}

#[tauri::command]
pub fn desktop_agent_open(
    desktop: State<Desktop>,
    key: String,
    id: String,
    agent: String,
    cwd: PathBuf,
    output: Channel<Response>,
) -> Result<()> {
    let mut cmd = command(&agent, &cwd)?;
    let mut guard = desktop.session.lock().map_err(message)?;
    let mut asked = desktop.asked.lock().map_err(message)?;
    let agents = if key.is_empty() {
        // Before a conversation, only to say which models it has. A reload can leave one behind.
        if asked.len() >= 3 {
            asked.remove(0);
        }
        &mut *asked
    } else {
        &mut guard
            .as_mut()
            .filter(|s| s.key == key)
            .ok_or("Start a conversation first.")?
            .agents
    };
    // Four live conversation slots plus one independent task adapter.
    if agents.len() >= 5 || agents.iter().any(|a| a.id == id) {
        return Err("Agent already connected.".into());
    }
    // Unix pipes register with the async runtime, which this thread is not part of.
    #[cfg(not(windows))]
    let _runtime = tauri::async_runtime::handle().inner().enter();
    let mut child = cmd.spawn().map_err(message)?;
    let tree = process_tree(&child)?;
    let input = child.stdin.take().ok_or("No agent input")?;
    let mut stdout = child.stdout.take().ok_or("No agent output")?;
    agents.push(Adapter {
        id,
        input: Arc::new(Mutex::new(input)),
        _tree: tree,
        _child: child,
    });
    tauri::async_runtime::spawn(async move {
        let mut bytes = [0u8; 16384];
        while let Ok(n) = stdout.read(&mut bytes).await {
            if n == 0 || output.send(Response::new(bytes[..n].to_vec())).is_err() {
                break;
            }
        }
        let _ = output.send(Response::new(Vec::<u8>::new()));
    });
    Ok(())
}

#[tauri::command]
pub async fn desktop_agent_write(
    desktop: State<'_, Desktop>,
    id: String,
    data: String,
) -> Result<()> {
    let input = {
        let session = desktop.session.lock().map_err(message)?;
        let asked = desktop.asked.lock().map_err(message)?;
        session
            .iter()
            .flat_map(|s| &s.agents)
            .chain(asked.iter())
            .find(|a| a.id == id)
            .map(|a| a.input.clone())
            .ok_or("Agent disconnected")?
    };
    input
        .lock()
        .await
        .write_all(data.as_bytes())
        .await
        .map_err(message)
}

#[tauri::command]
pub fn desktop_agent_close(desktop: State<Desktop>, id: String) -> Result<()> {
    if let Some(session) = desktop.session.lock().map_err(message)?.as_mut() {
        session.agents.retain(|a| a.id != id);
    }
    desktop
        .asked
        .lock()
        .map_err(message)?
        .retain(|a| a.id != id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_adapters_and_absolute_folders() {
        assert!(command("node", &env::current_dir().unwrap()).is_err());
        assert!(command("codex", Path::new(".")).is_err());
    }
}
