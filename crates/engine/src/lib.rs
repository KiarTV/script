//! Macro engine: model, storage, hotkeys and the runner. No Tauri, no Windows code:
//! platform pieces come in through the traits in [`runner`].

pub mod codegen;
pub mod ghub;
pub mod ghub_lighting;
pub mod gkeys;
mod host;
pub mod hotkey;
pub mod light;
pub mod look;
pub mod model;
pub mod runner;
pub mod storage;

pub use model::Macro;
pub use runner::{
    Backends, Button, Engine, EngineEvent, Foreground, InputBackend, LightingBackend, NoPlugins,
    PluginBackend, Press, code_of,
};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("file error: {0}")]
    Io(#[from] std::io::Error),
    #[error("macro file is not valid: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Hotkey(String),
    #[error("macro id {0:?} is not valid")]
    InvalidId(String),
    #[error("no macro with id {0:?}")]
    NotFound(String),
    #[error("input failed: {0}")]
    Input(String),
    #[error("{0}")]
    Step(String),
    #[error(transparent)]
    Vision(#[from] vision::Error),
    #[error("picture could not be saved: {0}")]
    Image(#[from] image::ImageError),
}

pub type Result<T> = std::result::Result<T, Error>;
