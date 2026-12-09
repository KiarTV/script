//! One JSON file per macro in a folder (PLAN.md §2).
use crate::{Error, Macro, Result};
use std::path::{Path, PathBuf};

pub struct Storage {
    dir: PathBuf,
}

impl Storage {
    pub fn open(dir: impl Into<PathBuf>) -> Result<Self> {
        let dir = dir.into();
        std::fs::create_dir_all(&dir)?;
        Ok(Self { dir })
    }

    /// Loads every macro file. A broken file is logged and skipped, so one bad file
    /// can't hide all the others.
    pub fn load_all(&self) -> Result<Vec<Macro>> {
        let mut out = Vec::new();
        for entry in std::fs::read_dir(&self.dir)? {
            let path = entry?.path();
            if path.extension().is_some_and(|e| e == "json") {
                match std::fs::read_to_string(&path)
                    .map_err(Error::from)
                    .and_then(|s| Ok(serde_json::from_str(&s)?))
                {
                    Ok(m) => out.push(m),
                    Err(e) => tracing::warn!(file = %path.display(), "skipping macro file: {e}"),
                }
            }
        }
        out.sort_by_key(|m: &Macro| m.name.to_lowercase());
        Ok(out)
    }

    /// Writes to a temp file first, then renames over the old one: a crash mid-write
    /// never leaves a half-written macro.
    pub fn save(&self, m: &Macro) -> Result<()> {
        let path = self.path(&m.id)?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(m)?)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    }

    /// Deletes the macro file and its pictures.
    pub fn delete(&self, id: &str) -> Result<()> {
        match std::fs::remove_file(self.path(id)?) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            other => other?,
        }
        match std::fs::remove_dir_all(self.assets_dir().join(id)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            other => Ok(other?),
        }
    }

    /// Folder with every macro's pictures: `<assets>/<macro id>/<name>.png`.
    pub fn assets_dir(&self) -> PathBuf {
        self.dir.join("assets")
    }

    /// Saves a template picture for a macro and returns its file path.
    pub fn save_template(&self, id: &str, name: &str, img: &image::RgbaImage) -> Result<PathBuf> {
        let path = template_path(&self.assets_dir(), id, name)?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        img.save(&path)?;
        Ok(path)
    }

    /// Renames a macro's picture file; fails if `to` is taken.
    pub fn rename_template(&self, id: &str, from: &str, to: &str) -> Result<()> {
        let (a, b) = (
            template_path(&self.assets_dir(), id, from)?,
            template_path(&self.assets_dir(), id, to)?,
        );
        if b.exists() {
            return Err(Error::Step(format!(
                "this macro already has a picture called {to:?}"
            )));
        }
        Ok(std::fs::rename(a, b)?)
    }

    /// Deletes a macro's picture file (gone already is fine).
    pub fn delete_template(&self, id: &str, name: &str) -> Result<()> {
        match std::fs::remove_file(template_path(&self.assets_dir(), id, name)?) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            other => Ok(other?),
        }
    }

    fn path(&self, id: &str) -> Result<PathBuf> {
        check_id(id)?;
        Ok(Path::new(&self.dir).join(format!("{id}.json")))
    }
}

/// Ids come from the UI, so they're checked before they become file names.
fn check_id(id: &str) -> Result<()> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidId(id.to_owned()))
    }
}

/// Template names are file names inside the macro's folder: letters, digits, `-_.`,
/// ending in `.png`, no path parts.
pub fn template_path(assets: &Path, id: &str, name: &str) -> Result<PathBuf> {
    check_id(id)?;
    let ok = name.len() <= 64
        && name.ends_with(".png")
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !ok {
        return Err(Error::Step(format!(
            "{name:?} is not a valid picture name (use letters, digits and .png)"
        )));
    }
    Ok(assets.join(id).join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("macro-tool-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn save_load_delete_round_trip() {
        let dir = temp_dir("roundtrip");
        let store = Storage::open(&dir).unwrap();
        let mut m = Macro::new("Auto-click");
        store.save(&m).unwrap();
        m.name = "Renamed".into();
        store.save(&m).unwrap();
        assert_eq!(store.load_all().unwrap(), vec![m.clone()]);
        store.delete(&m.id).unwrap();
        store.delete(&m.id).unwrap(); // deleting twice is fine
        assert!(store.load_all().unwrap().is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn broken_file_is_skipped() {
        let dir = temp_dir("broken");
        let store = Storage::open(&dir).unwrap();
        store.save(&Macro::new("Good")).unwrap();
        std::fs::write(dir.join("bad.json"), "{ not json").unwrap();
        let all = store.load_all().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].name, "Good");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_path_like_ids() {
        let store = Storage::open(temp_dir("ids")).unwrap();
        for id in ["", "../x", "a/b", "a.json", "C:\\x"] {
            assert!(store.delete(id).is_err(), "{id:?} should be rejected");
        }
    }

    #[test]
    fn template_names_stay_inside_the_macro_folder() {
        let assets = Path::new("assets");
        assert!(template_path(assets, "abc", "bobber.png").is_ok());
        for bad in [
            "../x.png", "a/b.png", r"a\b.png", ".png", "x.exe", "C:x.png",
        ] {
            assert!(
                template_path(assets, "abc", bad).is_err(),
                "{bad:?} should be rejected"
            );
        }
        assert!(template_path(assets, "../abc", "x.png").is_err());
    }
}

#[cfg(test)]
mod example_tests {
    use super::*;

    #[test]
    fn example_macros_load_and_generate_code() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/examples");
        let all = Storage { dir }.load_all().unwrap();
        assert_eq!(all.len(), 3, "every example file should parse");
        for m in &all {
            assert!(!crate::codegen::generate(m).is_empty());
        }
    }
}
