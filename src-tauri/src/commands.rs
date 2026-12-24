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
    // An empty hotkey means "not on a key yet" (ADR 0008).
    if let Trigger::Hotkey { keys, .. } = &m.trigger
        && !keys.trim().is_empty()
    {
        Hotkey::parse(keys).map_err(msg)?;
    }
    m.derive_permissions();
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    Ok(m)
}

/// Writes a macro with its pictures as they came from the cloud (sync, ADR 0012). The id and
/// picture names are checked like any other, pictures must decode, then it's saved as above.
#[tauri::command]
pub fn put_macro(
    state: State<AppState>,
    m: Macro,
    assets: Vec<(String, Vec<u8>)>,
) -> CmdResult<Macro> {
    for (name, bytes) in &assets {
        // Kept byte for byte, so its sha256 here matches the one in the cloud.
        if image::guess_format(bytes).ok() != Some(image::ImageFormat::Png) {
            return Err(format!("picture {name} is not a PNG"));
        }
        image::load_from_memory(bytes).map_err(|e| format!("picture {name}: {e}"))?;
        let path = engine::storage::template_path(&state.storage.assets_dir(), &m.id, name)
            .map_err(msg)?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(msg)?;
        }
        std::fs::write(path, bytes).map_err(msg)?;
    }
    save_macro(state, m)
}

/// A picture's file as it is on disk, for sync to hash and upload.
#[tauri::command]
pub fn template_bytes(
    state: State<AppState>,
    id: String,
    name: String,
) -> CmdResult<tauri::ipc::Response> {
    let path = engine::storage::template_path(&state.storage.assets_dir(), &id, &png_name(&name))
        .map_err(msg)?;
    Ok(tauri::ipc::Response::new(std::fs::read(path).map_err(msg)?))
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
    state.engine.test_run(&id).map_err(msg)
}

/// Stops one macro (the editor's Stop during a Test run).
#[tauri::command]
pub fn stop_macro(state: State<AppState>, id: String) {
    state.engine.stop(&id);
}

#[tauri::command]
pub fn stop_all(state: State<AppState>) {
    state.engine.stop_all();
}

/// While the editor records a hotkey, presses start no macro (for `ms`; 0 ends it).
#[tauri::command]
pub fn pause_hotkeys(state: State<AppState>, ms: u64) {
    state.engine.pause_hotkeys(ms);
}

#[tauri::command]
pub fn preview_code(m: Macro) -> String {
    codegen::generate(&m)
}

/// "Turn into code" on one card (ADR 0029).
#[tauri::command]
pub fn step_code(step: engine::model::Step) -> String {
    codegen::card_code(&step)
}

/// Programs with a window open, to pick "Only in window" from.
#[tauri::command]
pub fn window_programs() -> CmdResult<Vec<vision::capture::Program>> {
    vision::capture::window_programs().map_err(msg)
}

#[derive(serde::Serialize)]
pub struct Frozen {
    data_url: String,
    width: u32,
    height: u32,
}

#[derive(serde::Deserialize)]
pub struct PxBox {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

fn png_data_url(img: &image::RgbaImage) -> CmdResult<String> {
    use base64::Engine as _;
    use image::{
        ImageEncoder,
        codecs::png::{CompressionType, FilterType, PngEncoder},
    };
    let mut bytes = Vec::new();
    PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, FilterType::Adaptive)
        .write_image(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgba8,
        )
        .map_err(msg)?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

fn macro_of(state: &AppState, id: &str) -> CmdResult<Macro> {
    state
        .engine
        .get(id)
        .ok_or_else(|| format!("no macro with id {id:?}"))
}

fn png_name(name: &str) -> String {
    let n = name.trim();
    if n.ends_with(".png") {
        n.to_owned()
    } else {
        format!("{n}.png")
    }
}

/// Saves a picture for a macro, records the window size it came from, and re-arms it.
fn store_template(
    state: &AppState,
    id: &str,
    name: &str,
    img: &image::RgbaImage,
    window: (u32, u32),
) -> CmdResult<Macro> {
    let mut m = macro_of(state, id)?;
    let name = png_name(name);
    state.storage.save_template(id, &name, img).map_err(msg)?;
    if !m.assets.contains(&name) {
        m.assets.push(name.clone());
    }
    m.asset_info.insert(
        name,
        engine::model::AssetInfo {
            window_w: window.0,
            window_h: window.1,
        },
    );
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    Ok(m)
}

/// Freezes one frame of the macro's window. Without a window filter it captures whatever
/// is in front after `delay_ms`, so the user can switch to the game first.
#[tauri::command]
pub async fn capture_window(
    state: State<'_, AppState>,
    id: String,
    delay_ms: u64,
) -> CmdResult<Frozen> {
    let m = macro_of(&state, &id)?;
    let engine = state.engine.clone();
    // Waiting and capturing block: off the async threads, which answer every other command.
    let (shot, frozen) = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms.min(10_000)));
        let shot = engine.capture_for(&m).map_err(msg)?;
        let frozen = Frozen {
            data_url: png_data_url(&shot.image)?,
            width: shot.image.width(),
            height: shot.image.height(),
        };
        CmdResult::Ok((shot, frozen))
    })
    .await
    .map_err(msg)??;
    *state
        .frozen
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(shot.image);
    Ok(frozen)
}

/// Settings: the pulse colour for macros without their own (ADR 0024).
#[tauri::command]
pub fn set_run_color(state: State<AppState>, color: String) -> CmdResult<()> {
    let rgb = engine::light::parse_color(&color)
        .ok_or_else(|| format!("{color:?} is not a colour like #2B59FF"))?;
    state.engine.set_run_color(rgb);
    Ok(())
}

/// A rebound key's page: presses its key once, so another app's hotkey field records it.
#[tauri::command]
pub fn send_keys(state: State<AppState>, keys: String) -> CmdResult<()> {
    state.engine.send_keys(&keys).map_err(msg)
}

/// Settings → Plugins: how a plugin's keys light while on, unless the key picks its own.
#[tauri::command]
pub fn set_plugin_light(
    state: State<AppState>,
    plugin: String,
    color: String,
    pulse: bool,
) -> CmdResult<()> {
    let rgb = engine::light::parse_color(&color)
        .ok_or_else(|| format!("{color:?} is not a colour like #FF0000"))?;
    state.engine.set_plugin_light(&plugin, rgb, pulse);
    Ok(())
}

#[derive(serde::Serialize)]
pub struct Tested {
    frame: Frozen,
    #[serde(flatten)]
    look: engine::look::Look,
}

/// "Test" on a picture or text step (ADR 0023): one look with the editor's unsaved
/// settings. Waits `delay_ms` first, like `capture_window`, to switch to the game.
#[tauri::command]
pub async fn test_look(
    state: State<'_, AppState>,
    m: Macro,
    index: usize,
    delay_ms: u64,
) -> CmdResult<Tested> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms.min(10_000)));
        let look = engine.look(&m, index).map_err(msg)?;
        let frame = Frozen {
            data_url: png_data_url(&look.frame)?,
            width: look.frame.width(),
            height: look.frame.height(),
        };
        Ok(Tested { frame, look })
    })
    .await
    .map_err(msg)?
}

/// Cuts `rect` (frozen-frame pixels) out of the last capture as a template. `round` keeps
/// only the inscribed ellipse, for round icons on see-through backgrounds (ADR 0002).
#[tauri::command]
pub fn save_template(
    state: State<AppState>,
    id: String,
    name: String,
    rect: PxBox,
    round: bool,
) -> CmdResult<Macro> {
    let frame = state
        .frozen
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
        .ok_or("capture the screen first")?;
    let x = rect.x.min(frame.width().saturating_sub(1));
    let y = rect.y.min(frame.height().saturating_sub(1));
    let w = rect.w.clamp(4, frame.width() - x);
    let h = rect.h.clamp(4, frame.height() - y);
    let mut img = image::imageops::crop_imm(&frame, x, y, w, h).to_image();
    if round {
        let (cx, cy) = (w as f32 / 2.0, h as f32 / 2.0);
        for (px, py, p) in img.enumerate_pixels_mut() {
            let (dx, dy) = ((px as f32 + 0.5 - cx) / cx, (py as f32 + 0.5 - cy) / cy);
            if dx * dx + dy * dy > 1.0 {
                p.0[3] = 0;
            }
        }
    }
    store_template(&state, &id, &name, &img, frame.dimensions())
}

/// A picture from disk, or pasted with a card (ADR 0032) with the window size it was cut
/// from. Without one it's matched unscaled.
#[tauri::command]
pub fn upload_template(
    state: State<AppState>,
    id: String,
    name: String,
    bytes: Vec<u8>,
    window: Option<(u32, u32)>,
) -> CmdResult<Macro> {
    let img = image::load_from_memory(&bytes)
        .map_err(|e| format!("only PNG pictures work: {e}"))?
        .to_rgba8();
    store_template(&state, &id, &name, &img, window.unwrap_or((0, 0)))
}

/// Renames a picture of macro `id` everywhere in it: file, list, steps, code. `draft` is the
/// open editor's unsaved copy, renamed the same way and handed back (not saved).
#[tauri::command]
pub fn rename_picture(
    state: State<AppState>,
    id: String,
    from: String,
    to: String,
    draft: Option<Macro>,
) -> CmdResult<(Macro, Option<Macro>)> {
    let to = png_name(&to);
    let mut m = macro_of(&state, &id)?;
    if from == to {
        return Ok((m, draft));
    }
    if m.assets.contains(&to) {
        return Err(format!("this macro already has a picture called {to:?}"));
    }
    state
        .storage
        .rename_template(&id, &from, &to)
        .map_err(msg)?;
    m.rename_picture(&from, &to);
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    let draft = draft.map(|mut d| {
        d.rename_picture(&from, &to);
        d
    });
    Ok((m, draft))
}

/// Deletes a picture no step or code of the saved macro uses.
#[tauri::command]
pub fn delete_picture(state: State<AppState>, id: String, name: String) -> CmdResult<Macro> {
    let mut m = macro_of(&state, &id)?;
    if m.uses_picture(&name) {
        return Err(format!("{name} is still used by a step or the code"));
    }
    state.storage.delete_template(&id, &name).map_err(msg)?;
    m.assets.retain(|a| a != &name);
    m.asset_info.remove(&name);
    state.storage.save(&m).map_err(msg)?;
    state.engine.upsert(m.clone()).map_err(msg)?;
    Ok(m)
}

#[tauri::command]
pub fn template_url(state: State<AppState>, id: String, name: String) -> CmdResult<String> {
    use base64::Engine as _;
    let path = engine::storage::template_path(&state.storage.assets_dir(), &id, &png_name(&name))
        .map_err(msg)?;
    // Saved pictures are PNGs already (put_macro and save_template make sure): sent as they are.
    let bytes = std::fs::read(path).map_err(msg)?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// The keyboard's backlight as the lighting plugin read it from G HUB, so the Macros page can
/// show the real colours. `None` without the plugin or for effects the page can't show.
#[tauri::command]
pub fn ghub_backlight(state: State<AppState>) -> Option<serde_json::Value> {
    state
        .backlight
        .lock()
        .ok()?
        .clone()
        .filter(|v| !v.is_null())
}

/// This PC's name, for the Account screen's list of your PCs.
#[tauri::command]
pub fn device_name() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "This PC".into())
}

/// The G910's G-key bank (1–3) as G HUB last reported it; 0 = not known yet.
#[tauri::command]
pub fn gkey_bank(state: State<AppState>) -> u8 {
    state.bank.load(std::sync::atomic::Ordering::Relaxed)
}

/// Installed plugins and how they're doing (Settings → Plugins, ADR 0034).
#[tauri::command]
pub fn plugins_list(state: State<AppState>) -> Vec<plugins::Info> {
    state.plugins.list()
}

/// Installs a package `scripts/plugin.mjs pack` made; refused unless Kiar signed it.
#[tauri::command]
pub async fn plugin_install_folder(
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<plugins::Manifest> {
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.install_folder(std::path::Path::new(&path)))
        .await
        .map_err(msg)?
        .map_err(msg)
}

/// A package sent from the page: the program as the raw body, its manifest and signature
/// base64 in the `x-manifest` / `x-signature` headers (the store's row has them as text).
fn package(request: &tauri::ipc::Request<'_>) -> CmdResult<(Vec<u8>, Vec<u8>, Vec<u8>)> {
    use base64::Engine as _;
    let tauri::ipc::InvokeBody::Raw(exe) = request.body() else {
        return Err("expected the plugin program as raw bytes".into());
    };
    let header = |name: &str| -> CmdResult<Vec<u8>> {
        let v = request
            .headers()
            .get(name)
            .ok_or(format!("missing {name}"))?;
        base64::engine::general_purpose::STANDARD
            .decode(v.as_bytes())
            .map_err(|e| format!("{name}: {e}"))
    };
    Ok((header("x-manifest")?, header("x-signature")?, exe.clone()))
}

/// Installs (or updates) a plugin downloaded from the store; refused unless Kiar signed it.
#[tauri::command]
pub async fn plugin_install(
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> CmdResult<plugins::Manifest> {
    let (manifest, sig, exe) = package(&request)?;
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.install(&manifest, &sig, &exe))
        .await
        .map_err(msg)?
        .map_err(msg)
}

/// Checks a package against Kiar's key without installing it: Admin's "Publish a plugin"
/// refuses to upload anything the app would refuse to run.
#[tauri::command]
pub fn plugin_check(request: tauri::ipc::Request<'_>) -> CmdResult<plugins::Manifest> {
    let (manifest, sig, exe) = package(&request)?;
    plugins::verify(&plugins::KIAR_KEY, &manifest, &sig, &exe).map_err(msg)
}

#[tauri::command]
pub async fn plugin_set_on(state: State<'_, AppState>, id: String, on: bool) -> CmdResult<()> {
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.set_on(&id, on))
        .await
        .map_err(msg)?
        .map_err(msg)
}

#[tauri::command]
pub async fn plugin_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.remove(&id))
        .await
        .map_err(msg)?
        .map_err(msg)
}

/// Runs a plugin action now ("Try it" on a plugin key's page): the new state of a switch.
#[tauri::command]
pub async fn plugin_action(
    state: State<'_, AppState>,
    id: String,
    action: String,
    to: Option<bool>,
    value: Option<serde_json::Value>,
) -> CmdResult<Option<bool>> {
    use engine::PluginBackend;
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.action(&id, &action, to, value))
        .await
        .map_err(msg)?
        .map_err(msg)
}

/// The list a plugin action with `choose` offers (Discord: your voice channels).
#[tauri::command]
pub async fn plugin_choices(
    state: State<'_, AppState>,
    id: String,
    action: String,
) -> CmdResult<Vec<plugins::Choice>> {
    let p = state.plugins.clone();
    tauri::async_runtime::spawn_blocking(move || p.choices(&id, &action))
        .await
        .map_err(msg)?
        .map_err(msg)
}

/// Presses a plugin's Settings button. Macros it hands back are added (new ones only),
/// checked like any macro; the answer is its message and how many came in.
#[tauri::command]
pub async fn plugin_setting(
    state: State<'_, AppState>,
    id: String,
    setting: String,
) -> CmdResult<(String, usize)> {
    let p = state.plugins.clone();
    let result = tauri::async_runtime::spawn_blocking(move || p.setting(&id, &setting))
        .await
        .map_err(msg)?
        .map_err(msg)?;
    let have: std::collections::HashSet<String> =
        state.engine.list().into_iter().map(|m| m.id).collect();
    let mut added = 0;
    for v in result.macros {
        let mut m: Macro =
            serde_json::from_value(v).map_err(|e| format!("a plugin macro can't be read: {e}"))?;
        if have.contains(&m.id) {
            continue;
        }
        m.derive_permissions();
        state.storage.save(&m).map_err(msg)?;
        state.engine.upsert(m).map_err(msg)?;
        added += 1;
    }
    Ok((result.message, added))
}

/// Whether the app starts with Windows (a Run entry for the current user).
#[tauri::command]
pub fn autostart_get(app: tauri::AppHandle) -> CmdResult<bool> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().map_err(msg)
}

#[tauri::command]
pub fn autostart_set(app: tauri::AppHandle, on: bool) -> CmdResult<()> {
    use tauri_plugin_autostart::ManagerExt;
    let auto = app.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(msg)
}

/// Opens the folder with `macro-tool.log` in Explorer. No path comes from the page.
#[tauri::command]
pub fn open_log_folder(app: tauri::AppHandle) -> CmdResult<()> {
    use tauri::Manager;
    let dir = app.path().app_log_dir().map_err(msg)?;
    std::fs::create_dir_all(&dir).map_err(msg)?;
    std::process::Command::new("explorer.exe")
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(msg)
}

/// The update `update_check` found, kept for `update_install`.
#[derive(Default)]
pub struct PendingUpdate(std::sync::Mutex<Option<tauri_plugin_updater::Update>>);

/// Beta builds between releases (ADR 0049): one rolling GitHub prerelease, tag `beta`.
const BETA_UPDATES: &str = "https://github.com/KiarTV/script/releases/download/beta/latest.json";

/// The newer version on GitHub Releases, if there is one (ADR 0041). `beta`: from the beta
/// release instead (admin accounts, ADR 0049).
#[tauri::command]
pub async fn update_check(
    app: tauri::AppHandle,
    pending: State<'_, PendingUpdate>,
    beta: bool,
) -> CmdResult<Option<String>> {
    use tauri::Manager;
    use tauri_plugin_updater::UpdaterExt;
    let mut builder = app.updater_builder();
    if beta {
        let url = tauri::Url::parse(BETA_UPDATES).map_err(msg)?;
        builder = builder.endpoints(vec![url]).map_err(msg)?;
    }
    let update = builder
        // Windows quits the app to run the installer: let plugins give the keyboard back first.
        .on_before_exit(move || {
            if let Some(state) = app.try_state::<AppState>() {
                state.plugins.stop_all();
            }
        })
        .build()
        .map_err(msg)?
        .check()
        .await
        .map_err(|e| {
            tracing::warn!("update check failed: {e}");
            msg(e)
        })?;
    let version = update.as_ref().map(|u| u.version.clone());
    *pending
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = update;
    Ok(version)
}

/// Downloads and checks the signed installer, then runs it: the app closes and comes back
/// updated.
#[tauri::command]
pub async fn update_install(pending: State<'_, PendingUpdate>) -> CmdResult<()> {
    let update = pending
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take()
        .ok_or("No update to install")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| {
            tracing::warn!("update install failed: {e}");
            msg(e)
        })
}
