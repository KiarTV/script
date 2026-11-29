//! Tauri commands: thin wrappers over the engine and storage.
use crate::AppState;
use engine::{Macro, codegen, hotkey::Hotkey, model::Trigger};
use tauri::State;

type CmdResult<T> = Result<T, String>;

fn msg(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub fn list_macros(state: State<AppState>) -> Vec<Macro> {
    state.engine.list()
}

#[tauri::command]
pub fn running_ids(state: State<AppState>) -> Vec<String> {
    state.engine.running_ids()
}

#[tauri::command]
pub fn create_macro(state: State<AppState>, name: String) -> CmdResult<Macro> {
    let m = Macro::new(&name);
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    Ok(m)
}

/// Validates the hotkey before anything is written, then saves and re-arms.
#[tauri::command]
pub fn save_macro(state: State<AppState>, mut m: Macro) -> CmdResult<Macro> {
    if let Trigger::Hotkey { keys, .. } = &m.trigger {
        Hotkey::parse(keys).map_err(msg)?;
    }
    m.derive_permissions();
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    Ok(m)
}

#[tauri::command]
pub fn delete_macro(state: State<AppState>, id: String) -> CmdResult<()> {
    state.storage.delete(&id).map_err(msg)?;
    state.engine.remove(&id);
    Ok(())
}

#[tauri::command]
pub fn set_enabled(state: State<AppState>, id: String, enabled: bool) -> CmdResult<Macro> {
    let m = state.engine.set_enabled(&id, enabled).map_err(msg)?;
    state.storage.save(&m).map_err(msg)?;
    Ok(m)
}

/// Test run: one pass of the steps, ignoring the loop.
#[tauri::command]
pub fn run_macro(state: State<AppState>, id: String) -> CmdResult<()> {
    state.engine.start(&id, true).map_err(msg)
}

#[tauri::command]
pub fn stop_all(state: State<AppState>) {
    state.engine.stop_all();
}

#[tauri::command]
pub fn preview_code(m: Macro) -> String {
    codegen::generate(&m)
}
