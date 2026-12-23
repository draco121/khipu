//! Backward-compatible `khipu` CLI alias that delegates to the sibling `vigill` binary.

use std::env;
use std::process::{Command, ExitCode};

fn main() -> ExitCode {
    let target = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|dir| dir.join("vigill")))
        .filter(|p| p.exists())
        .unwrap_or_else(|| "vigill".into());

    match Command::new(target).args(env::args_os().skip(1)).status() {
        Ok(status) => {
            let code = status.code().unwrap_or(1);
            ExitCode::from(u8::try_from(code).unwrap_or(1))
        }
        Err(err) => {
            eprintln!("failed to launch vigill binary: {err}");
            ExitCode::FAILURE
        }
    }
}
