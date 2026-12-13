//! The plugin host against the real `echo_plugin` program.
use ed25519_dalek::{Signer, SigningKey};
use engine::PluginBackend;
use plugins::{Plugins, Status, sha256_hex};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

const SEED: [u8; 32] = [7; 32];

type Events = Arc<Mutex<Vec<(String, String, Value)>>>;

fn package(exe: &[u8], id: &str) -> (Vec<u8>, Vec<u8>) {
    package_v(exe, id, "1.0.0")
}

fn package_v(exe: &[u8], id: &str, version: &str) -> (Vec<u8>, Vec<u8>) {
    let manifest = serde_json::to_vec(&json!({
        "id": id, "name": "Echo", "version": version, "sha256": sha256_hex(exe),
        "actions": [{ "id": "flip", "label": "Flip", "switch": true }],
        "settings": [{ "id": "hello", "label": "Hello" }]
    }))
    .unwrap();
    let sig = SigningKey::from_bytes(&SEED)
        .sign(&manifest)
        .to_bytes()
        .to_vec();
    (manifest, sig)
}

fn host(name: &str) -> (Plugins, PathBuf, Events) {
    let dir =
        std::env::temp_dir().join(format!("macro-tool-plugins-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let events = Arc::new(Mutex::new(Vec::new()));
    let ev = events.clone();
    let key = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let p = Plugins::new(dir.clone(), key, move |id, e, v| {
        ev.lock().unwrap().push((id.into(), e.into(), v))
    });
    (p, dir, events)
}

fn exe() -> Vec<u8> {
    std::fs::read(env!("CARGO_BIN_EXE_echo_plugin")).unwrap()
}

fn status(p: &Plugins, id: &str) -> Status {
    p.list().into_iter().find(|i| i.id == id).unwrap().status
}

#[test]
fn installs_runs_answers_and_sends_events() {
    let (p, dir, events) = host("run");
    let exe = exe();
    let (m, sig) = package(&exe, "echo");
    p.install(&m, &sig, &exe).unwrap();
    assert_eq!(status(&p, "echo"), Status::Running);
    assert_eq!(p.actions(), [("echo".to_owned(), "flip".to_owned())]);
    assert_eq!(p.action("echo", "flip", None, None), Ok(Some(true)));
    assert_eq!(p.action("echo", "flip", None, None), Ok(Some(false)));
    assert_eq!(p.action("echo", "flip", Some(true), None), Ok(Some(true)));
    assert_eq!(p.setting("echo", "hello").unwrap().message, "pressed hello");
    assert!(p.action("echo", "nope", None, None).is_err());
    // Too slow: the caller gives up, the plugin keeps working.
    let slow = p.call(
        "echo",
        plugins::Call::Action {
            action: "slow".into(),
            to: None,
            value: None,
        },
        Duration::from_millis(200),
    );
    assert!(slow.unwrap_err().to_string().contains("in time"));
    assert_eq!(p.action("echo", "flip", Some(false), None), Ok(Some(false)));
    assert!(
        events
            .lock()
            .unwrap()
            .contains(&("echo".into(), "bank".into(), json!(2)))
    );

    p.set_on("echo", false).unwrap();
    assert_eq!(status(&p, "echo"), Status::Off);
    assert!(p.actions().is_empty());
    p.set_on("echo", true).unwrap();
    assert_eq!(status(&p, "echo"), Status::Running);

    // A crash ends only the plugin; it says so.
    assert!(p.action("echo", "crash", None, None).is_err());
    std::thread::sleep(Duration::from_millis(300));
    assert!(matches!(status(&p, "echo"), Status::Stopped(_)));
    assert!(
        events
            .lock()
            .unwrap()
            .iter()
            .any(|(_, e, _)| e == "stopped")
    );

    p.remove("echo").unwrap();
    assert!(p.list().is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn refuses_wrong_signatures_and_changed_programs() {
    let (p, dir, _) = host("refuse");
    let exe = exe();
    let (m, mut sig) = package(&exe, "echo");
    sig[0] ^= 1;
    assert!(p.install(&m, &sig, &exe).is_err());
    assert!(p.list().is_empty());

    // Installed fine, then one byte of the program changes on disk: refused at the next start.
    let (m, sig) = package(&exe, "echo");
    p.install(&m, &sig, &exe).unwrap();
    p.stop_all();
    let path = dir.join("echo").join("plugin.exe");
    let mut bytes = std::fs::read(&path).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 1;
    std::fs::write(&path, bytes).unwrap();
    let key = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let fresh = Plugins::new(dir.clone(), key, |_, _, _| {});
    fresh.start_all();
    assert!(matches!(status(&fresh, "echo"), Status::Refused(_)));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn never_goes_back_to_an_older_signed_version() {
    let (p, dir, _) = host("downgrade");
    let exe = exe();
    let (m, sig) = package_v(&exe, "echo", "1.10.0");
    p.install(&m, &sig, &exe).unwrap();
    let (m, sig) = package_v(&exe, "echo", "1.9.0");
    assert!(
        p.install(&m, &sig, &exe)
            .unwrap_err()
            .to_string()
            .contains("older")
    );
    let (m, sig) = package_v(&exe, "echo", "1.10.0");
    p.install(&m, &sig, &exe).unwrap(); // the same again is fine
    let (m, sig) = package_v(&exe, "echo", "2.0.0");
    p.install(&m, &sig, &exe).unwrap();
    p.stop_all();
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_dev_build_stands_in_for_the_installed_plugin_and_restarts_on_each_build() {
    let (p, dir, _) = host("dev");
    let exe = exe();
    let (m, sig) = package(&exe, "echo");
    p.install(&m, &sig, &exe).unwrap();
    let dev = dir.join("dev");
    let build = |n: u32| {
        // What `pnpm plugin dev` writes: a new exe per build, then the manifest, unsigned.
        let folder = dev.join("echo");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join(format!("plugin-{n}.exe")), &exe).unwrap();
        let manifest = json!({ "id": "echo", "name": "Echo", "version": format!("0.0.{n}"),
            "sha256": "", "actions": [{ "id": "flip", "label": "Flip", "switch": true }] });
        std::fs::write(folder.join("manifest.json"), manifest.to_string()).unwrap();
    };
    let info = |p: &Plugins| p.list().into_iter().find(|i| i.id == "echo").unwrap();
    let wait = |what: &str, f: &dyn Fn() -> bool| {
        for _ in 0..60 {
            if f() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        panic!("never: {what}");
    };
    build(1);
    p.watch_dev(dev.clone());
    wait("dev build runs", &|| {
        info(&p).dev && info(&p).status == Status::Running
    });
    assert_eq!(p.action("echo", "flip", None, None), Ok(Some(true)));
    // It runs in the installed plugin's folder: same login (Discord's token.json).
    assert_eq!(
        PathBuf::from(p.setting("echo", "where").unwrap().message)
            .canonicalize()
            .unwrap(),
        dir.join("echo").canonicalize().unwrap()
    );
    std::thread::sleep(Duration::from_millis(1100)); // a newer file time
    build(2);
    wait("rebuilt", &|| {
        info(&p).manifest.is_some_and(|m| m.version == "0.0.2")
    });
    // A new process: its switch starts off again.
    assert_eq!(p.action("echo", "flip", None, None), Ok(Some(true)));
    std::fs::remove_file(dev.join("echo/manifest.json")).unwrap();
    wait("back to the installed one", &|| !info(&p).dev);
    assert_eq!(info(&p).manifest.unwrap().version, "1.0.0");
    assert_eq!(info(&p).status, Status::Running);
    p.stop_all();
    let _ = std::fs::remove_dir_all(dir);
}

/// Before publishing: every package in packed/ (from `scripts/plugin.mjs pack`) passes
/// the app's own check with Kiar's real key. `cargo test -p plugins -- --ignored`
#[test]
#[ignore = "needs packed plugins in packed/"]
fn packed_plugins_pass_with_kiars_key() {
    let dist = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packed");
    let mut n = 0;
    for d in std::fs::read_dir(dist).unwrap().flatten() {
        let read = |f: &str| std::fs::read(d.path().join(f)).unwrap();
        let m = plugins::verify(
            &plugins::KIAR_KEY,
            &read("manifest.json"),
            &read("manifest.sig"),
            &read("plugin.exe"),
        );
        let m = m.unwrap_or_else(|e| panic!("{}: {e}", d.path().display()));
        println!("{} {} ok", m.id, m.version);
        n += 1;
    }
    assert!(n > 0);
}
