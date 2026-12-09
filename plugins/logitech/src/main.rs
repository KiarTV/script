//! The Logitech plugin (ADR 0034): key lights through the LED SDK, the G-key bank from
//! G HUB, "Import from G HUB" and "Set them in G HUB". Runs as its own program; Macro tool
//! starts it from `<app data>/plugins/logitech/`.
mod backlight;
mod bank;
mod ghub;
mod gkeys;
mod led;

use engine::LightingBackend;
use plugin_sdk::{Plugin, SettingResult, emit, serve};
use std::{collections::HashSet, path::PathBuf};

struct Logitech {
    led: led::Logitech,
}

impl Plugin for Logitech {
    fn light(&mut self, key: &str, rgb: Option<(u8, u8, u8)>, pulse: bool) -> Result<(), String> {
        match (rgb, pulse) {
            (None, _) => self.led.clear(key),
            (Some(c), true) => self.led.pulse(key, c),
            (Some(c), false) => self.led.set(key, c),
        }
        Ok(())
    }

    fn setting(&mut self, id: &str) -> Result<SettingResult, String> {
        match id {
            "import" => import(),
            "set_gkeys" => set_gkeys(),
            other => Err(format!("no setting {other:?}")),
        }
    }
}

fn lghub() -> Result<PathBuf, String> {
    let local = std::env::var_os("LOCALAPPDATA").ok_or("no LOCALAPPDATA folder")?;
    Ok(PathBuf::from(local).join("LGHUB"))
}

/// G HUB's settings, read from a copy in `scratch` (one per caller: they run at the same time).
fn settings_json(scratch: &str) -> Result<String, String> {
    let scratch = std::env::temp_dir().join(scratch);
    ghub::read_settings(&lghub()?, &scratch).map_err(|e| e.to_string())
}

/// G HUB's macros as Macro tool macros; the app adds the ones it doesn't have yet.
fn import() -> Result<SettingResult, String> {
    let report = ghub::import(&settings_json("macro-tool-ghub")?, &HashSet::new())
        .map_err(|e| e.to_string())?;
    let n = report.imported.len();
    let on_keys = report.imported.iter().filter(|m| m.enabled).count();
    let mut message = match n {
        0 => "G HUB has no macros to bring over.".to_owned(),
        1 => "Found 1 macro in G HUB.".to_owned(),
        n => format!("Found {n} macros in G HUB."),
    };
    if n > 0 {
        message.push_str(" Ones you already have stay as they are.");
    }
    if on_keys > 0 {
        message.push_str(" One step left: press \"Set them in G HUB\" so each G-key sends its key to Macro tool.");
    }
    for (name, why) in &report.skipped {
        message.push_str(&format!("\nLeft out: {name}: {why}"));
    }
    let macros = report
        .imported
        .iter()
        .map(serde_json::to_value)
        .collect::<Result<_, _>>();
    Ok(SettingResult {
        message,
        macros: macros.map_err(|e| e.to_string())?,
    })
}

/// Every G-key (G1–G9 on M1–M3) sends its Macro tool hotkey (ADR 0011), after a backup of
/// G HUB's settings next to the app's data (not in the plugin's folder: Remove deletes that).
fn set_gkeys() -> Result<SettingResult, String> {
    let slots: Vec<(u8, u8)> = (1..=3)
        .flat_map(|bank| (1..=9).map(move |g| (g, bank)))
        .collect();
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let here = std::env::current_dir().map_err(|e| e.to_string())?;
    // <app data>/plugins/logitech → <app data>
    let data = here
        .ancestors()
        .nth(2)
        .ok_or("the plugin isn't in Macro tool's plugin folder")?;
    let backup = data.join("ghub-backup").join(secs.to_string());
    ghub::copy_settings(&lghub()?, &backup).map_err(|e| e.to_string())?;
    let n = gkeys::set_ghub_gkeys(&slots).map_err(|e| e.to_string())?;
    Ok(SettingResult {
        message: format!(
            "Done: G HUB sends Macro tool's keys on {n} G-keys. Its old settings are backed up in {}.",
            backup.display()
        ),
        macros: Vec::new(),
    })
}

/// The board shows the keyboard in G HUB's own colours: sent now and whenever G HUB's
/// settings file changes (checked every few seconds).
fn watch_backlight() {
    std::thread::spawn(|| {
        let mut seen = None;
        loop {
            let stamp = lghub().ok().and_then(|d| {
                let m = |n: &str| std::fs::metadata(d.join(n)).and_then(|m| m.modified()).ok();
                Some((m("settings.db")?, m("settings.db-wal")))
            });
            if stamp.is_some() && stamp != seen {
                seen = stamp;
                if let Ok(json) = settings_json("macro-tool-ghub-light") {
                    let v = serde_json::to_value(backlight::backlight(&json)).unwrap_or_default();
                    emit("backlight", v);
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(3));
        }
    });
}

fn main() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .init();
    watch_backlight();
    bank::watch_ghub_bank(|b| emit("bank", b.into()));
    serve(Logitech {
        led: led::Logitech::default(),
    });
}
