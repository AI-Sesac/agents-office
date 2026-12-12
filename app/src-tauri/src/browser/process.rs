use super::*;
use std::process::Stdio;

impl Browser {
    #[cfg(target_os = "macos")]
    pub(super) fn remember_pid(&mut self, deadline: Instant) {
        self.pid = self
            .call(deadline, None, "SystemInfo.getProcessInfo", json!({}))
            .ok()
            .and_then(|info| {
                info["processInfo"].as_array()?.iter().find_map(|process| {
                    if process["type"] != "browser" {
                        return None;
                    }
                    i32::try_from(process["id"].as_u64()?)
                        .ok()
                        .filter(|pid| *pid > 0)
                })
            });
    }

    pub(super) fn shutdown(&mut self) -> Result<()> {
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut connected = self.send(None, "Browser.close", json!({})).is_ok();
        while Instant::now() < deadline {
            let child_running = self
                .child
                .as_mut()
                .is_some_and(|child| child.try_wait().map_or(true, |status| status.is_none()));
            #[cfg(target_os = "macos")]
            let child_running = child_running
                || self.pid.is_some_and(|pid| {
                    // The DevTools socket may close before Chrome flushes the profile.
                    (unsafe { libc::kill(pid, 0) }) == 0
                });
            if !connected && !child_running {
                self.child = None;
                return Ok(());
            }
            if connected {
                connected = self.transport.recv().is_ok();
            } else {
                thread::sleep(TICK);
            }
        }
        if self.child.is_some() {
            kill_child(self.child.take());
            Ok(())
        } else {
            Err("browser_close_timeout".into())
        }
    }
}

fn kill_child(child: Option<Child>) {
    if let Some(mut child) = child {
        if child.try_wait().ok().flatten().is_none() {
            plat::kill_group(child.id());
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Browser {
    fn drop(&mut self) {
        kill_child(self.child.take());
    }
}

pub(super) fn start_browser(
    chosen: &plat::BrowserApp,
    root: &Path,
    deadline: Instant,
    app: Option<AppHandle>,
    stopping: Arc<AtomicBool>,
) -> Result<Browser> {
    let profile = root.join(chosen.id);
    fs::create_dir_all(&profile).map_err(io_error)?;
    let mut user_data = std::ffi::OsString::from("--user-data-dir=");
    user_data.push(&profile);
    let mut command = plat::browser_command(chosen).map_err(io_error)?;
    command
        .arg(user_data)
        .arg("--remote-debugging-port=0")
        .args([
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--hide-crash-restore-bubble",
            "--window-size=1280,800",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if cfg!(feature = "e2e") {
        command.arg("--headless=new");
    }
    command.arg("about:blank");

    let port_file = profile.join("DevToolsActivePort");
    let (child, transport) = if let Some(transport) = connect_profile(&port_file) {
        (None, transport)
    } else {
        match fs::remove_file(&port_file) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(io_error(e)),
        }
        let mut child = Some(command.spawn().map_err(io_error)?);
        let transport = loop {
            if let Some(launcher) = child.as_mut()
                && let Some(status) = launcher.try_wait().map_err(io_error)?
            {
                // LaunchServices owns Chrome. A successful `open` exit only finishes launching it.
                if cfg!(windows) || !status.success() {
                    return Err("launch_failed".into());
                }
                child = None;
            }
            if (cfg!(windows) || child.is_none())
                && let Some(transport) = connect_profile(&port_file)
            {
                break transport;
            }
            if stopping.load(Ordering::Acquire) || Instant::now() >= deadline {
                kill_child(child);
                return Err("launch_failed".into());
            }
            thread::sleep(Duration::from_millis(100));
        };
        (child, transport)
    };
    let mut browser = Browser::new(chosen.id, transport, child, app, stopping);
    #[cfg(target_os = "macos")]
    browser.remember_pid(deadline.min(Instant::now() + Duration::from_millis(300)));
    if let Err(error) = browser.setup(deadline) {
        let _ = browser.shutdown();
        return Err(error);
    }
    Ok(browser)
}

pub(super) fn connect_profile(port_file: &Path) -> Option<Transport> {
    let contents = fs::read_to_string(port_file).ok()?;
    let (port, path) = active_port(&contents)?;
    websocket(port, path).ok()
}
