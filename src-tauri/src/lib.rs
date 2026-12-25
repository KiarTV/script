//! Tauri shell: wiring, commands, events and tray. No business logic here (CLAUDE.md).
mod commands;

use engine::{Backends, Engine, EngineEvent, storage::Storage};
use serde::Serialize;
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicU8, Ordering},
};
use tauri::{
    AppHandle, Emitter, Manager, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_notification::NotificationExt;

pub struct AppState {
    pub engine: Engine,
    pub storage: Storage,
    /// The last "Capture from screen" frame, cropped from when a template is saved.
    pub frozen: Mutex<Option<image::RgbaImage>>,
    /// The G910's G-key bank (1–3) as G HUB reports it; 0 = not known (ADR 0010).
    pub bank: Arc<AtomicU8>,
    /// The keyboard's own backlight as a lighting plugin last reported it, for the board.
    pub backlight: Mutex<Option<serde_json::Value>>,
    pub plugins: plugins::Plugins,
}

#[derive(Clone, Serialize)]
struct MacroEvent {
    id: String,
    message: Option<String>,
    line: Option<u32>,
}

/// Stands in when Windows has no OCR language, so the app still starts; reading text then
/// fails with a clear message instead.
struct NoOcr(String);

impl vision::OcrBackend for NoOcr {
    fn read(&self, _: &image::RgbaImage) -> vision::Result<String> {
        Err(vision::Error::Ocr(self.0.clone()))
    }
}

const TRAY_ID: &str = "main";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        // First, as its docs require. A second launch exits; the first one shows its window.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(commands::PendingUpdate::default())
        // Size and place only, never visibility (a --hidden start stays in the tray). The
        // plugin skips a saved position that is on no connected monitor.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        // Windows starts the app with --hidden at sign-in: tray only, hotkeys armed.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(|app| {
            init_log(app.handle());
            // Built here, not from the config ("create": false), only so the page may read the
            // clipboard: pasting cards and macros (ADR 0032).
            if let Some(main) = app.config().app.windows.first() {
                tauri::WebviewWindowBuilder::from_config(app.handle(), main)?
                    .enable_clipboard_access()
                    .visible(!std::env::args().any(|a| a == "--hidden"))
                    .build()?;
            }
            setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing hides to the tray so armed hotkeys keep working; tray → Quit exits.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_macros,
            commands::running_ids,
            commands::create_macro,
            commands::save_macro,
            commands::put_macro,
            commands::delete_macro,
            commands::set_enabled,
            commands::run_macro,
            commands::stop_macro,
            commands::stop_all,
            commands::pause_hotkeys,
            commands::preview_code,
            commands::step_code,
            commands::window_programs,
            commands::capture_window,
            commands::test_look,
            commands::set_run_color,
            commands::set_plugin_light,
            commands::send_keys,
            commands::save_template,
            commands::upload_template,
            commands::template_url,
            commands::rename_picture,
            commands::delete_picture,
            commands::template_bytes,
            commands::ghub_backlight,
            commands::gkey_bank,
            commands::device_name,
            commands::plugins_list,
            commands::plugin_install_folder,
            commands::plugin_install,
            commands::plugin_check,
            commands::plugin_set_on,
            commands::plugin_remove,
            commands::plugin_setting,
            commands::plugin_action,
            commands::plugin_choices,
            commands::autostart_get,
            commands::autostart_set,
            commands::open_log_folder,
            commands::update_check,
            commands::update_install,
        ])
        .run(tauri::generate_context!())
}

/// Logs to the terminal and to `macro-tool.log` in the app's log folder, replaced at every
/// start so it stays small. Local only: nothing leaves the PC.
fn init_log(app: &AppHandle) {
    use tracing_subscriber::fmt::writer::MakeWriterExt;
    let file = app.path().app_log_dir().ok().and_then(|dir| {
        std::fs::create_dir_all(&dir).ok()?;
        std::fs::File::create(dir.join("macro-tool.log")).ok()
    });
    match file {
        Some(f) => tracing_subscriber::fmt()
            .with_ansi(false)
            .with_writer(std::io::stdout.and(std::sync::Mutex::new(f)))
            .init(),
        None => tracing_subscriber::fmt().init(),
    }
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let storage = Storage::open(app.path().app_data_dir()?.join("macros"))?;

    let ocr: Arc<dyn vision::OcrBackend> = match vision::WindowsOcr::new() {
        Ok(o) => Arc::new(o),
        Err(e) => {
            tracing::warn!("OCR unavailable: {e}");
            Arc::new(NoOcr(e.to_string()))
        }
    };
    let events = app.clone();
    let plugins = plugins::Plugins::new(
        app.path().app_data_dir()?.join("plugins"),
        plugins::KIAR_KEY,
        move |id, event, value| on_plugin_event(&events, id, event, value),
    );
    let handle = app.clone();
    let engine = Engine::new(
        Backends {
            input: Arc::new(input::EnigoInput::new()?),
            foreground: Arc::new(input::ForegroundWindow::default()),
            capture: Arc::new(vision::WgcCapture::default()),
            ocr,
            lighting: Arc::new(plugins::PluginLighting(plugins.clone())),
            plugins: Arc::new(plugins.clone()),
            blocker: Arc::new(input::KeyHook),
            assets: storage.assets_dir(),
        },
        move |event| on_engine_event(&handle, event),
    );
    for m in storage.load_all()? {
        let name = m.name.clone();
        if let Err(e) = engine.upsert(m) {
            tracing::warn!("macro {name:?} not armed: {e}");
        }
    }

    let keys = engine.clone();
    let panic = engine.clone();
    input::start_key_listener(
        move |vk, down| keys.key_event(vk, down),
        move || {
            panic.stop_all();
            tracing::info!("panic key: stopped all macros");
        },
    )?;

    let bank = Arc::new(AtomicU8::new(0));
    app.manage(AppState {
        engine,
        storage,
        frozen: Mutex::default(),
        bank,
        backlight: Mutex::default(),
        plugins: plugins.clone(),
    });
    // After AppState exists: their first events (the G-key bank) need it.
    std::thread::spawn(move || {
        plugins.start_all();
        // `pnpm plugin dev <id>` builds land here and run unsigned: never in a release app.
        #[cfg(debug_assertions)]
        plugins.watch_dev(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../target/dev-plugins"),
        );
    });
    build_tray(app)?;
    Ok(())
}

/// A plugin's event: the G-key bank goes to the engine, the backlight is kept for the
/// board; the Plugins page and the board hear all of them.
fn on_plugin_event(app: &AppHandle, id: &str, event: &str, value: serde_json::Value) {
    if let Some(state) = app.try_state::<AppState>() {
        match event {
            "bank" => {
                if let Some(b) = value.as_u64().and_then(|b| u8::try_from(b).ok()) {
                    state.bank.store(b, Ordering::Relaxed);
                    state.engine.set_bank(b);
                    let _ = app.emit("gkey-bank", b);
                }
            }
            "switch" => {
                if let (Some(action), Some(on)) = (value["action"].as_str(), value["on"].as_bool())
                {
                    state.engine.set_plugin_switch(id, action, on);
                }
            }
            "backlight" => *lock(&state.backlight) = Some(value.clone()),
            _ => {}
        }
    }
    let _ = app.emit("plugin-event", (id, event, value));
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn on_engine_event(app: &AppHandle, event: EngineEvent) {
    // Often and only for the editor: no tray update. Payload: [macro id, card from 1].
    if let EngineEvent::Step { id, n } = event {
        let _ = app.emit("macro-step", (id, n));
        return;
    }
    let ev =
        |id: String, message: Option<String>, line: Option<u32>| MacroEvent { id, message, line };
    let (name, payload) = match event {
        EngineEvent::Started { id } => ("macro-started", ev(id, None, None)),
        EngineEvent::Stopped { id } => ("macro-stopped", ev(id, None, None)),
        EngineEvent::Error { id, message, line } => {
            tracing::warn!(%id, ?line, "macro error: {message}");
            toast_if_hidden(app, &id, &message);
            ("macro-error", ev(id, Some(message), line))
        }
        EngineEvent::Trace { id, line } => ("macro-trace", ev(id, Some(line), None)),
        EngineEvent::Notify { id, text } => {
            toast_if_hidden(app, &id, &text);
            ("macro-notify", ev(id, Some(text), None))
        }
        EngineEvent::Step { .. } => return,
    };
    let _ = app.emit(name, payload);
    update_tray(app);
}

/// A Windows toast, only while the window is hidden (the page shows it otherwise). Local
/// only: nothing leaves the PC.
fn toast_if_hidden(app: &AppHandle, id: &str, text: &str) {
    let visible = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    if visible {
        return;
    }
    let title = app
        .try_state::<AppState>()
        .and_then(|s| s.storage.load_all().ok())
        .and_then(|all| all.into_iter().find(|m| m.id == id))
        .map_or_else(|| "Macro tool".to_owned(), |m| m.name);
    if let Err(e) = app.notification().builder().title(title).body(text).show() {
        // AtlasOS strips some WinRT parts, so toasts may not work on such a PC.
        tracing::warn!("toast not shown (AtlasOS may lack the Windows notification parts): {e}");
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let stop = MenuItem::with_id(app, "stop", "Stop all macros", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&stop, &show, &quit])?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Macro tool · nothing running")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "stop" => app.state::<AppState>().engine.stop_all(),
            "show" => show_main(app),
            "quit" => {
                // A moment to clean up (give the keyboard its lights back); the job object
                // ends any plugin that doesn't.
                if let Some(state) = app.try_state::<AppState>() {
                    state.plugins.stop_all();
                }
                app.exit(0);
            }
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn update_tray(app: &AppHandle) {
    let (Some(tray), Some(state)) = (app.tray_by_id(TRAY_ID), app.try_state::<AppState>()) else {
        return;
    };
    let text = match state.engine.running_ids().len() {
        0 => "Macro tool · nothing running".to_owned(),
        1 => "Macro tool · 1 running".to_owned(),
        n => format!("Macro tool · {n} running"),
    };
    let _ = tray.set_tooltip(Some(text));
}
