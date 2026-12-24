//! Cross-platform OS background service installer (`systemd --user`, macOS `launchd`, Windows)
//! so `vigill watch` runs automatically across reboots with zero manual daemon management.

use crate::error::Result;
use std::fs;
use std::path::{Path, PathBuf};

/// Target operating system service manager.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DaemonPlatform {
    /// Linux user-level `systemd` unit (`~/.config/systemd/user/vigill-watch.service`).
    LinuxSystemd,
    /// macOS `launchd` `LaunchAgent` (`~/Library/LaunchAgents/dev.vigill.watch.plist`).
    MacOsLaunchd,
    /// Windows per-user startup launcher (`AppData/Roaming/vigill/vigill-watch.cmd`).
    WindowsStartup,
}

impl DaemonPlatform {
    /// Detects the current host OS service manager.
    #[must_use]
    pub const fn current() -> Self {
        #[cfg(target_os = "macos")]
        {
            Self::MacOsLaunchd
        }
        #[cfg(target_os = "windows")]
        {
            Self::WindowsStartup
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            Self::LinuxSystemd
        }
    }
}

/// Summary returned by [`install_daemon`], [`uninstall_daemon`], and [`daemon_status`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonReport {
    /// Target OS service manager.
    pub platform: DaemonPlatform,
    /// Path to the service unit / plist / launcher file.
    pub service_path: PathBuf,
    /// Whether the service definition is currently installed on disk.
    pub installed: bool,
    /// Optional human-readable hint to activate/reload the service on the host OS.
    pub activation_hint: String,
}

/// Outcome returned by [`activate_daemon`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonActivation {
    /// Whether the OS service manager confirmed the watcher started or registered cleanly.
    pub started: bool,
    /// Human-readable summary of the activation attempt.
    pub detail: String,
}

/// Attempts to reload and start the installed OS background watcher service.
///
/// Captures command output so headless/containerized hosts without a user service
/// manager degrade cleanly without printing noisy stderr errors.
#[must_use]
pub fn activate_daemon(platform: DaemonPlatform, service_path: &Path) -> DaemonActivation {
    match platform {
        DaemonPlatform::LinuxSystemd => {
            let reload = std::process::Command::new("systemctl")
                .args(["--user", "daemon-reload"])
                .output();
            let enable = std::process::Command::new("systemctl")
                .args(["--user", "enable", "--now", "vigill-watch.service"])
                .output();
            let restart = std::process::Command::new("systemctl")
                .args(["--user", "restart", "vigill-watch.service"])
                .output();
            let started = is_daemon_running(DaemonPlatform::LinuxSystemd);
            let detail = if started {
                "systemd --user service vigill-watch.service enabled and running".to_owned()
            } else {
                restart
                    .as_ref()
                    .ok()
                    .filter(|o| !o.status.success())
                    .or_else(|| enable.as_ref().ok().filter(|o| !o.status.success()))
                    .or_else(|| reload.as_ref().ok().filter(|o| !o.status.success()))
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "systemd --user unavailable in this environment".to_owned())
            };
            DaemonActivation { started, detail }
        }
        DaemonPlatform::MacOsLaunchd => {
            let _ = std::process::Command::new("launchctl")
                .args(["unload", &service_path.to_string_lossy()])
                .output();
            let load = std::process::Command::new("launchctl")
                .args(["load", "-w", &service_path.to_string_lossy()])
                .output();
            let load_ok = load.as_ref().is_ok_and(|o| o.status.success());
            let started = load_ok || is_daemon_running(DaemonPlatform::MacOsLaunchd);
            let detail = if started {
                "launchd agent dev.vigill.watch loaded and running".to_owned()
            } else {
                load.ok()
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "launchctl load failed".to_owned())
            };
            DaemonActivation { started, detail }
        }
        DaemonPlatform::WindowsStartup => {
            let tr = format!("\"{}\"", service_path.display());
            let out = std::process::Command::new("schtasks")
                .args([
                    "/Create",
                    "/F",
                    "/SC",
                    "ONLOGON",
                    "/TN",
                    "VigillWatch",
                    "/TR",
                    &tr,
                ])
                .output();
            let started = out.as_ref().is_ok_and(|o| o.status.success());
            let detail = if started {
                "Windows scheduled task VigillWatch registered for logon".to_owned()
            } else {
                out.ok()
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "schtasks registration failed".to_owned())
            };
            DaemonActivation { started, detail }
        }
    }
}

/// Returns the service file path for `platform` under `home`.
#[must_use]
pub fn daemon_service_path(home: &Path, platform: DaemonPlatform) -> PathBuf {
    match platform {
        DaemonPlatform::LinuxSystemd => home
            .join(".config")
            .join("systemd")
            .join("user")
            .join("vigill-watch.service"),
        DaemonPlatform::MacOsLaunchd => home
            .join("Library")
            .join("LaunchAgents")
            .join("dev.vigill.watch.plist"),
        DaemonPlatform::WindowsStartup => home
            .join("AppData")
            .join("Roaming")
            .join("vigill")
            .join("vigill-watch.cmd"),
    }
}

fn escape_xml(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn escape_double_quoted(input: &str) -> String {
    input.replace('\\', "\\\\").replace('"', "\\\"")
}

/// Checks whether the platform background watcher service appears to be actively running.
#[must_use]
pub fn is_daemon_running(platform: DaemonPlatform) -> bool {
    match platform {
        DaemonPlatform::LinuxSystemd => std::process::Command::new("systemctl")
            .args(["--user", "is-active", "--quiet", "vigill-watch.service"])
            .status()
            .is_ok_and(|s| s.success()),
        DaemonPlatform::MacOsLaunchd => std::process::Command::new("launchctl")
            .args(["list", "dev.vigill.watch"])
            .status()
            .is_ok_and(|s| s.success()),
        DaemonPlatform::WindowsStartup => false,
    }
}

/// Renders the platform-specific background service unit file for `vigill watch`.
#[must_use]
pub fn render_daemon_unit(
    platform: DaemonPlatform,
    binary_path: &Path,
    store_dir: &Path,
    workspace: &Path,
) -> String {
    let bin = binary_path.to_string_lossy();
    let store = store_dir.to_string_lossy();
    let ws = workspace.to_string_lossy();

    match platform {
        DaemonPlatform::LinuxSystemd => {
            let bin_q = escape_double_quoted(&bin);
            let store_q = escape_double_quoted(&store);
            let ws_q = escape_double_quoted(&ws);
            format!(
                "[Unit]\n\
                 Description=Vigill Autonomous Cross-Harness Memory Watcher\n\
                 After=default.target\n\
                 \n\
                 [Service]\n\
                 Type=simple\n\
                 ExecStart=\"{bin_q}\" --store \"{store_q}\" -w \"{ws_q}\" watch\n\
                 Restart=on-failure\n\
                 RestartSec=5\n\
                 \n\
                 [Install]\n\
                 WantedBy=default.target\n"
            )
        }
        DaemonPlatform::MacOsLaunchd => {
            let bin_x = escape_xml(&bin);
            let store_x = escape_xml(&store);
            let ws_x = escape_xml(&ws);
            format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
                 <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
                 <plist version=\"1.0\">\n\
                 <dict>\n\
                   <key>Label</key>\n\
                   <string>dev.vigill.watch</string>\n\
                   <key>ProgramArguments</key>\n\
                   <array>\n\
                     <string>{bin_x}</string>\n\
                     <string>--store</string>\n\
                     <string>{store_x}</string>\n\
                     <string>-w</string>\n\
                     <string>{ws_x}</string>\n\
                     <string>watch</string>\n\
                   </array>\n\
                   <key>RunAtLoad</key>\n\
                   <true/>\n\
                   <key>KeepAlive</key>\n\
                   <true/>\n\
                 </dict>\n\
                 </plist>\n"
            )
        }
        DaemonPlatform::WindowsStartup => {
            let bin_w = bin.replace('"', "");
            let store_w = store.replace('"', "");
            let ws_w = ws.replace('"', "");
            format!(
                "@echo off\r\nstart /B \"\" \"{bin_w}\" --store \"{store_w}\" -w \"{ws_w}\" watch\r\n"
            )
        }
    }
}

/// Attempts to disable, stop, and unload the installed OS background watcher service.
///
/// Captures command output so headless/containerized hosts without a user service
/// manager degrade cleanly without printing noisy stderr errors.
#[must_use]
pub fn deactivate_daemon(platform: DaemonPlatform, service_path: &Path) -> DaemonActivation {
    match platform {
        DaemonPlatform::LinuxSystemd => {
            let disable = std::process::Command::new("systemctl")
                .args(["--user", "disable", "--now", "vigill-watch.service"])
                .output();
            let _ = std::process::Command::new("systemctl")
                .args(["--user", "daemon-reload"])
                .output();
            let still_running = is_daemon_running(DaemonPlatform::LinuxSystemd);
            let detail = if !still_running {
                "systemd --user service vigill-watch.service disabled and stopped".to_owned()
            } else {
                disable
                    .ok()
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "could not stop systemd --user service".to_owned())
            };
            DaemonActivation {
                started: still_running,
                detail,
            }
        }
        DaemonPlatform::MacOsLaunchd => {
            let unload = std::process::Command::new("launchctl")
                .args(["unload", "-w", &service_path.to_string_lossy()])
                .output();
            let still_running = is_daemon_running(DaemonPlatform::MacOsLaunchd);
            let detail = if !still_running || unload.as_ref().is_ok_and(|o| o.status.success()) {
                "launchd agent dev.vigill.watch unloaded".to_owned()
            } else {
                unload
                    .ok()
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "launchctl unload failed".to_owned())
            };
            DaemonActivation {
                started: still_running,
                detail,
            }
        }
        DaemonPlatform::WindowsStartup => {
            let del = std::process::Command::new("schtasks")
                .args(["/Delete", "/TN", "VigillWatch", "/F"])
                .output();
            let ok = del.as_ref().is_ok_and(|o| o.status.success());
            let detail = if ok {
                "Windows scheduled task VigillWatch removed".to_owned()
            } else {
                del.ok()
                    .map(|o| String::from_utf8_lossy(&o.stderr).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "schtasks deletion skipped".to_owned())
            };
            DaemonActivation {
                started: false,
                detail,
            }
        }
    }
}

/// Installs the OS background service definition for `vigill watch` under `home`.
///
/// # Errors
///
/// Returns [`crate::error::VigillError::Io`] on filesystem failure.
pub fn install_daemon(
    home: &Path,
    platform: DaemonPlatform,
    binary_path: &Path,
    store_dir: &Path,
    workspace: &Path,
) -> Result<DaemonReport> {
    let service_path = daemon_service_path(home, platform);
    if let Some(parent) = service_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let content = render_daemon_unit(platform, binary_path, store_dir, workspace);
    fs::write(&service_path, content)?;

    let activation_hint = match platform {
        DaemonPlatform::LinuxSystemd => {
            "systemctl --user daemon-reload && systemctl --user enable --now vigill-watch.service"
                .to_owned()
        }
        DaemonPlatform::MacOsLaunchd => format!("launchctl load -w \"{}\"", service_path.display()),
        DaemonPlatform::WindowsStartup => format!(
            "schtasks /Create /SC ONLOGON /TN VigillWatch /TR \"{}\"",
            service_path.display()
        ),
    };

    Ok(DaemonReport {
        platform,
        service_path,
        installed: true,
        activation_hint,
    })
}

/// Removes the installed OS background service definition under `home`.
///
/// # Errors
///
/// Returns [`crate::error::VigillError::Io`] on filesystem failure.
pub fn uninstall_daemon(home: &Path, platform: DaemonPlatform) -> Result<DaemonReport> {
    let service_path = daemon_service_path(home, platform);
    if service_path.exists() {
        fs::remove_file(&service_path)?;
    }
    Ok(DaemonReport {
        platform,
        service_path,
        installed: false,
        activation_hint: "Background watcher service definition removed.".to_owned(),
    })
}

/// Inspects whether the OS background service definition is installed under `home`.
#[must_use]
pub fn daemon_status(home: &Path, platform: DaemonPlatform) -> DaemonReport {
    let service_path = daemon_service_path(home, platform);
    let installed = service_path.exists();
    let activation_hint = if installed {
        "Installed".to_owned()
    } else {
        "Not installed (run `vigill daemon install`)".to_owned()
    };
    DaemonReport {
        platform,
        service_path,
        installed,
        activation_hint,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn daemon_installer_generates_valid_systemd_and_launchd_units_and_uninstalls_cleanly() {
        let home = tempdir().expect("home");
        let bin = Path::new("/usr/local/bin/vigill");
        let store = Path::new("/home/dev/.vigill");
        let ws = Path::new("/home/dev/app");

        let linux = install_daemon(home.path(), DaemonPlatform::LinuxSystemd, bin, store, ws)
            .expect("install linux");
        assert!(linux.installed);
        let unit = fs::read_to_string(&linux.service_path).expect("read systemd");
        assert!(unit.contains("ExecStart=\"/usr/local/bin/vigill\""));
        assert!(unit.contains("watch"));

        let mac = install_daemon(home.path(), DaemonPlatform::MacOsLaunchd, bin, store, ws)
            .expect("install mac");
        assert!(mac.installed);
        let plist = fs::read_to_string(&mac.service_path).expect("read plist");
        assert!(plist.contains("<string>dev.vigill.watch</string>"));
        assert!(plist.contains("<key>KeepAlive</key>"));

        assert!(daemon_status(home.path(), DaemonPlatform::LinuxSystemd).installed);
        let removed =
            uninstall_daemon(home.path(), DaemonPlatform::LinuxSystemd).expect("uninstall");
        assert!(!removed.installed);
        assert!(!daemon_status(home.path(), DaemonPlatform::LinuxSystemd).installed);

        // Windows launcher generation, escaping, uninstall idempotency, and running probe
        let win = install_daemon(
            home.path(),
            DaemonPlatform::WindowsStartup,
            Path::new("C:\\Program Files\\Vigill\\vigill.exe"),
            store,
            ws,
        )
        .expect("install win");
        assert!(win.installed);
        let cmd = fs::read_to_string(&win.service_path).expect("read cmd");
        assert!(cmd.contains("@echo off"));
        assert!(win.activation_hint.contains("schtasks"));

        let escaped = escape_xml("a&b<c>d\"e'f");
        assert_eq!(escaped, "a&amp;b&lt;c&gt;d&quot;e&apos;f");
        let _ = DaemonPlatform::current();
        let _ = is_daemon_running(DaemonPlatform::WindowsStartup);
        let _ = is_daemon_running(DaemonPlatform::MacOsLaunchd);
        let _ = is_daemon_running(DaemonPlatform::LinuxSystemd);

        // Uninstall non-existent file is a clean no-op
        let removed_again =
            uninstall_daemon(home.path(), DaemonPlatform::LinuxSystemd).expect("uninstall 2");
        assert!(!removed_again.installed);

        // activate_daemon / deactivate_daemon degrade gracefully on missing service managers
        let _ = activate_daemon(DaemonPlatform::MacOsLaunchd, &win.service_path);
        let _ = activate_daemon(DaemonPlatform::WindowsStartup, &win.service_path);
        let _ = deactivate_daemon(DaemonPlatform::MacOsLaunchd, &win.service_path);
        let _ = deactivate_daemon(DaemonPlatform::WindowsStartup, &win.service_path);
    }
}
