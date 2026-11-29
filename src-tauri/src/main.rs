// Hides the console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(e) = macro_tool_lib::run() {
        eprintln!("Macro tool failed to start: {e}");
        std::process::exit(1);
    }
}
