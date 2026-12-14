//! A plugin runs only if Kiar signed it (ADR 0034): the signature covers the manifest, and
//! the manifest pins the exe's sha256. Checked at install and again at every start.
use crate::Error;
use ed25519_dalek::{Signature, VerifyingKey};
use plugin_sdk::Manifest;
use sha2::{Digest, Sha256};

/// Kiar's plugin key (public half; the private half never leaves Kiar's PC).
/// Made by `node scripts/plugin.mjs keygen`.
pub const KIAR_KEY: [u8; 32] = [
    81, 180, 181, 16, 42, 84, 114, 56, 125, 79, 186, 228, 189, 8, 45, 63, 50, 82, 207, 206, 141,
    182, 45, 28, 226, 135, 81, 150, 161, 68, 122, 3,
];

pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The manifest, if `sig` is `key`'s signature of it and `exe` is the program it names.
pub fn verify(key: &[u8; 32], manifest: &[u8], sig: &[u8], exe: &[u8]) -> Result<Manifest, Error> {
    let refused = |why: &str| Error::Refused(why.to_owned());
    let key = VerifyingKey::from_bytes(key).map_err(|_| refused("this app has no plugin key"))?;
    let sig = Signature::from_slice(sig).map_err(|_| refused("its signature is damaged"))?;
    key.verify_strict(manifest, &sig)
        .map_err(|_| refused("it isn't signed for Macro tool"))?;
    let m: Manifest =
        serde_json::from_slice(manifest).map_err(|_| refused("its manifest can't be read"))?;
    if !valid_id(&m.id) || m.version.trim().is_empty() {
        return Err(refused("its manifest has a bad id or version"));
    }
    if sha256_hex(exe) != m.sha256.to_ascii_lowercase() {
        return Err(refused("its program was changed after signing"));
    }
    Ok(m)
}

/// Lowercase letters, digits and `_`, from a letter, up to 32: a folder name and a script name.
pub fn valid_id(id: &str) -> bool {
    let mut c = id.chars();
    c.next().is_some_and(|f| f.is_ascii_lowercase())
        && id.len() <= 32
        && c.all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_safe_folder_and_script_names() {
        assert!(valid_id("discord"));
        assert!(valid_id("wooting_rgb2"));
        for bad in ["", "Discord", "1abc", "../x", "a b", "a-b", &"a".repeat(33)] {
            assert!(!valid_id(bad), "{bad}");
        }
    }
}
