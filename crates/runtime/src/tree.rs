use std::io;
use std::os::unix::process::CommandExt;
use std::process::{Child, Command, Stdio};

/// A child that leads its own process group, with everything it starts. Dropping this ends them
/// all, and so does the death of this process, whatever killed it.
/// Drop it before the child is reaped, so the id cannot belong to another process.
// shortcut: a grandchild that detached and outlived its parent is missed; use cgroups if that matters.
pub struct ProcessTree {
    leader: u32,
    watcher: Child,
}

impl ProcessTree {
    pub fn new(leader: u32) -> io::Result<Self> {
        // The shell waits on a pipe that only we hold, so a crash closes it.
        let watcher = Command::new("/bin/sh")
            .args(["-c", "read _; kill -s KILL -- \"-$0\"", &leader.to_string()])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .inspect_err(|_| kill_tree(leader))?;
        Ok(Self { leader, watcher })
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        kill_tree(self.leader);
        let _ = self.watcher.kill();
        let _ = self.watcher.wait();
    }
}

fn kill_tree(leader: u32) {
    // Agents start tools in new sessions, which a process group alone would miss.
    let listing = Command::new("ps")
        .args(["-A", "-o", "pid=,ppid="])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default();
    for pid in descendants(leader, &listing) {
        signal(pid as i32);
    }
    signal(-(leader as i32));
}

fn signal(target: i32) {
    // SAFETY: kill takes no pointers. Zero and minus one would address other processes.
    if target != 0 && target != -1 {
        unsafe { libc::kill(target, libc::SIGKILL) };
    }
}

fn descendants(leader: u32, listing: &str) -> Vec<u32> {
    let pairs: Vec<(u32, u32)> = listing
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace().map(str::parse);
            Some((fields.next()?.ok()?, fields.next()?.ok()?))
        })
        .collect();
    let mut family = vec![leader];
    let mut next = 0;
    while next < family.len() {
        for (pid, parent) in &pairs {
            if *parent == family[next] && !family.contains(pid) {
                family.push(*pid);
            }
        }
        next += 1;
    }
    family
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::time::{Duration, Instant};

    #[test]
    fn finds_nested_children_only() {
        let listing = "  1 0\n 10 1\n 11 10\n 12 11\n 20 1\nbroken\n";
        assert_eq!(descendants(10, listing), [10, 11, 12]);
    }

    #[test]
    fn children_and_detached_grandchildren_die() {
        // setsid is a Linux tool. macOS still covers the grandchild in the same group.
        let detach = if cfg!(target_os = "linux") {
            "setsid"
        } else {
            ""
        };
        let mut child = Command::new("sh")
            .args([
                "-c",
                &format!("sh -c '{detach} sleep 60 & echo $!; wait' & wait"),
            ])
            .process_group(0)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let grandchild: i32 = line.trim().parse().unwrap();
        drop(ProcessTree::new(child.id()).unwrap());
        child.wait().unwrap();
        gone(grandchild);
    }

    #[test]
    fn a_crash_ends_the_group_too() {
        let mut child = Command::new("sleep")
            .arg("60")
            .process_group(0)
            .spawn()
            .unwrap();
        let mut tree = ProcessTree::new(child.id()).unwrap();
        // What the system does to our end of the pipe when we die.
        drop(tree.watcher.stdin.take());
        assert!(tree.watcher.wait().unwrap().success());
        assert!(!child.wait().unwrap().success());
    }

    fn gone(pid: i32) {
        let until = Instant::now() + Duration::from_secs(5);
        while unsafe { libc::kill(pid, 0) } == 0 {
            assert!(Instant::now() < until, "grandchild survived");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
