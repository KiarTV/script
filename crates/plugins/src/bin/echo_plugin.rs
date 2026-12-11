//! A test plugin for the host's own tests: a switch, a slow action, a crash, a button.
use plugin_sdk::{Plugin, SettingResult, emit, serve};

#[derive(Default)]
struct Echo {
    on: bool,
}

impl Plugin for Echo {
    fn action(
        &mut self,
        action: &str,
        to: Option<bool>,
        _value: Option<serde_json::Value>,
    ) -> Result<Option<bool>, String> {
        match action {
            "flip" => {
                self.on = to.unwrap_or(!self.on);
                Ok(Some(self.on))
            }
            "slow" => {
                std::thread::sleep(std::time::Duration::from_secs(2));
                Ok(None)
            }
            "crash" => std::process::exit(3),
            other => Err(format!("no action {other:?}")),
        }
    }
    fn setting(&mut self, id: &str) -> Result<SettingResult, String> {
        Ok(SettingResult {
            message: format!("pressed {id}"),
            macros: Vec::new(),
        })
    }
}

fn main() {
    emit("bank", 2.into());
    serve(Echo::default());
}
