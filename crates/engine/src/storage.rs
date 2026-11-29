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

    pub fn delete(&self, id: &str) -> Result<()> {
        match std::fs::remove_file(self.path(id)?) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            other => Ok(other?),
        }
    }

    /// Ids come from the UI, so they're checked before they become file names.
    fn path(&self, id: &str) -> Result<PathBuf> {
        let ok = !id.is_empty()
            && id.len() <= 64
            && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        if !ok {
            return Err(Error::InvalidId(id.to_owned()));
        }
        Ok(Path::new(&self.dir).join(format!("{id}.json")))
    }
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
}
