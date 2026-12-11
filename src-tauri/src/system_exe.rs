//! v1.8.0 E1/E2: the Windows programs the app starts itself, by their place in the Windows folder
//! (`%SystemRoot%`), not by whatever file of that name is found first on the search path
//! (敵対的レビュー C-1・M-6).

use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

fn in_windows(parts: &[&str], plain: &str) -> PathBuf {
    match std::env::var_os("SystemRoot").filter(|root| !root.is_empty()) {
        Some(root) => parts
            .iter()
            .fold(PathBuf::from(root), |path, part| path.join(part)),
        None => PathBuf::from(plain),
    }
}

/// `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`.
pub fn powershell() -> PathBuf {
    in_windows(
        &["System32", "WindowsPowerShell", "v1.0", "powershell.exe"],
        "powershell.exe",
    )
}

/// `%SystemRoot%\explorer.exe`.
pub fn explorer() -> PathBuf {
    in_windows(&["explorer.exe"], "explorer.exe")
}

/// v1.8.0 E2 (敵対的レビュー H-14): runs a helper program (an icon's PowerShell) and gives up on
/// it after `timeout`, so a program that hangs (a network drive, a broken icon handler) does not
/// keep an icon request waiting for ever. The program is stopped when it runs out of time.
pub fn output_with_timeout(command: &mut Command, timeout: Duration) -> std::io::Result<Output> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let stdout = child.stdout.take().map(read_in_background);
    let stderr = child.stderr.take().map(read_in_background);
    let deadline = Instant::now() + timeout;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                format!("did not finish within {} seconds", timeout.as_secs()),
            ));
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    let collect = |reader: Option<std::thread::JoinHandle<Vec<u8>>>| {
        reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default()
    };
    Ok(Output {
        status,
        stdout: collect(stdout),
        stderr: collect(stderr),
    })
}

fn read_in_background(mut pipe: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        bytes
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_programs_are_in_the_windows_folder_when_it_is_known() {
        if let Some(root) = std::env::var_os("SystemRoot").filter(|root| !root.is_empty()) {
            assert_eq!(
                powershell(),
                PathBuf::from(&root)
                    .join("System32")
                    .join("WindowsPowerShell")
                    .join("v1.0")
                    .join("powershell.exe")
            );
            assert_eq!(explorer(), PathBuf::from(&root).join("explorer.exe"));
        } else {
            assert_eq!(powershell(), PathBuf::from("powershell.exe"));
            assert_eq!(explorer(), PathBuf::from("explorer.exe"));
        }
    }

    #[cfg(not(windows))]
    #[test]
    fn a_helper_that_runs_too_long_is_stopped() {
        let started = Instant::now();
        let error = output_with_timeout(Command::new("sleep").arg("5"), Duration::from_millis(200))
            .expect_err("the helper ran too long");
        assert_eq!(error.kind(), std::io::ErrorKind::TimedOut);
        assert!(started.elapsed() < Duration::from_secs(3));

        let output =
            output_with_timeout(Command::new("echo").arg("ok"), Duration::from_secs(5)).unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "ok");
    }
}
