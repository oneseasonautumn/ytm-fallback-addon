use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Component, Path, PathBuf},
};
use tauri::{AppHandle, Manager};

const BUILTIN: &str = "ytm-smart-fallback";
const MAX_ADDON_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    pub entry: String,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
}
fn default_enabled() -> bool {
    true
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub enabled: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonSource {
    pub manifest: AddonInfo,
    pub source: String,
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("addons");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create add-on directory: {e}"))?;
    Ok(dir)
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}
fn safe_entry(entry: &str) -> Result<PathBuf, String> {
    let path = Path::new(entry);
    if path.is_absolute()
        || path
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("Add-on entry must be a relative path without '..'".into());
    }
    Ok(path.to_path_buf())
}
fn read_manifest(dir: &Path) -> Result<Manifest, String> {
    let raw = fs::read(dir.join("manifest.json"))
        .map_err(|e| format!("Cannot read manifest.json: {e}"))?;
    if raw.len() > 32 * 1024 {
        return Err("Add-on manifest is too large".into());
    }
    let m: Manifest =
        serde_json::from_slice(&raw).map_err(|e| format!("Invalid manifest.json: {e}"))?;
    if !valid_id(&m.id)
        || m.name.trim().is_empty()
        || m.name.len() > 100
        || m.version.trim().is_empty()
        || m.version.len() > 32
    {
        return Err("Invalid add-on identity or version".into());
    }
    let entry = safe_entry(&m.entry)?;
    if !dir.join(entry).is_file() {
        return Err("Add-on entry file is missing".into());
    }
    Ok(m)
}
fn info(m: Manifest) -> AddonInfo {
    AddonInfo {
        id: m.id,
        name: m.name,
        version: m.version,
        description: m.description,
        enabled: m.enabled,
    }
}
fn copy_tree(src: &Path, dst: &Path, total: &mut u64) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for item in fs::read_dir(src).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let ty = item.file_type().map_err(|e| e.to_string())?;
        if ty.is_symlink() {
            return Err("Symbolic links are not allowed in add-ons".into());
        }
        let from = item.path();
        let to = dst.join(item.file_name());
        if ty.is_dir() {
            copy_tree(&from, &to, total)?;
        } else if ty.is_file() {
            let size = item.metadata().map_err(|e| e.to_string())?.len();
            *total = total.saturating_add(size);
            if *total > MAX_ADDON_BYTES {
                return Err("Add-on exceeds the 8 MiB size limit".into());
            }
            fs::copy(from, to).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn addons_list(app: AppHandle) -> Result<Vec<AddonInfo>, String> {
    let mut out = Vec::new();
    for item in fs::read_dir(root(&app)?).map_err(|e| e.to_string())? {
        let path = item.map_err(|e| e.to_string())?.path();
        if path.is_dir() {
            if let Ok(m) = read_manifest(&path)
                && path.ends_with(&m.id)
            {
                out.push(info(m));
            }
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

#[tauri::command]
pub fn addons_install(app: AppHandle, source_dir: String) -> Result<AddonInfo, String> {
    let source = PathBuf::from(source_dir);
    if !source.is_dir() {
        return Err("Choose an extracted add-on folder".into());
    }
    let manifest = read_manifest(&source)?;
    let dest = root(&app)?.join(&manifest.id);
    let staging = root(&app)?.join(format!(".install-{}", manifest.id));
    let canonical = fs::canonicalize(&source).map_err(|e| e.to_string())?;
    if fs::canonicalize(root(&app)?)
        .map_err(|e| e.to_string())?
        .starts_with(&canonical)
    {
        return Err(
            "Select an extracted add-on folder outside the parent of the add-on directory".into(),
        );
    }
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|e| e.to_string())?;
    }
    let mut total = 0;
    copy_tree(&source, &staging, &mut total)?;
    let verified = read_manifest(&staging)?;
    if verified.id != manifest.id {
        let _ = fs::remove_dir_all(staging);
        return Err("Manifest changed during install".into());
    }
    if dest.exists() {
        fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
    }
    fs::rename(&staging, &dest).map_err(|e| e.to_string())?;
    if verified.id == BUILTIN {
        let _ = fs::remove_file(root(&app)?.join(".fallback-removed"));
    }
    Ok(info(verified))
}

#[tauri::command]
pub fn addons_set_enabled(app: AppHandle, id: String, enabled: bool) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Invalid add-on ID".into());
    }
    let dir = root(&app)?.join(id);
    let mut m = read_manifest(&dir)?;
    m.enabled = enabled;
    let raw = serde_json::to_vec_pretty(&m).map_err(|e| e.to_string())?;
    fs::write(dir.join("manifest.json"), raw).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn addons_remove(app: AppHandle, id: String) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Invalid add-on ID".into());
    }
    let base = root(&app)?;
    if id == BUILTIN {
        fs::write(base.join(".fallback-removed"), b"").map_err(|e| e.to_string())?;
    }
    let dir = base.join(id);
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn addons_enabled_sources(app: AppHandle) -> Result<Vec<AddonSource>, String> {
    let mut out = Vec::new();
    for item in fs::read_dir(root(&app)?).map_err(|e| e.to_string())? {
        let dir = item.map_err(|e| e.to_string())?.path();
        if !dir.is_dir() {
            continue;
        }
        let Ok(m) = read_manifest(&dir) else { continue };
        if !m.enabled || !dir.ends_with(&m.id) {
            continue;
        }
        let entry = safe_entry(&m.entry)?;
        let source = fs::read_to_string(dir.join(entry))
            .map_err(|e| format!("Cannot read {}: {e}", m.id))?;
        if source.len() > MAX_ADDON_BYTES as usize {
            continue;
        }
        out.push(AddonSource {
            manifest: info(m),
            source,
        });
    }
    Ok(out)
}

// Upgrade only scripts shipped by earlier releases. Preserve custom scripts,
// earlier enablement, localStorage and the fork's binding file.
fn is_stock_v1(source: &str) -> bool {
    use sha2::{Digest, Sha256};
    let hash = format!(
        "{:x}",
        Sha256::digest(source.replace("\r\n", "\n").as_bytes())
    );
    matches!(
        hash.as_str(),
        "8a273531e4ce0e298cf49076b72a98552072c644b37b0b1f3d0b8c37b3571da2"
            | "01c7b6dd40e5f35c01d583baac36e421f0df651d8dbecb7f2aaddd1fdcb0f88f"
            | "ceabfb7637b711dec2a8636a4faef65018f868e76a597f16f0340975492bdb5a"
            | "3c1c5dcb43e431d10931985b25e7375e822cdbcdaa8e0189e84a8825c7f99068"
    )
}

pub fn install_builtin_addon(app: &AppHandle) -> Result<(), String> {
    install_builtin_at(&root(app)?)
}

fn install_builtin_at(base: &Path) -> Result<(), String> {
    if base.join(".fallback-removed").exists() {
        return Ok(());
    }
    let destination = base.join(BUILTIN);
    let script = destination.join("index.js");
    let manifest = destination.join("manifest.json");
    let bundled = include_str!("../../addons/ytm-smart-fallback/index.js");
    let mut next: Manifest = serde_json::from_str(include_str!(
        "../../addons/ytm-smart-fallback/manifest.json"
    ))
    .map_err(|e| e.to_string())?;
    if manifest.is_file() {
        let Ok(prev) = read_manifest(&destination) else {
            return Ok(());
        };
        if prev.id != BUILTIN || prev.version != "1.0.0" || prev.entry != "index.js" {
            return Ok(());
        }
        let old = fs::read_to_string(&script).map_err(|e| e.to_string())?;
        if old != bundled && !is_stock_v1(&old) {
            return Ok(());
        }
        next.enabled = prev.enabled;
    } else if script.exists() && fs::read_to_string(&script).ok().as_deref() != Some(bundled) {
        return Ok(());
    }
    fs::create_dir_all(&destination).map_err(|e| e.to_string())?;
    let write = |path: &Path, data: &[u8]| -> Result<(), String> {
        use std::io::Write;
        let mut temp = tempfile::NamedTempFile::new_in(&destination).map_err(|e| e.to_string())?;
        temp.write_all(data).map_err(|e| e.to_string())?;
        temp.persist(path).map_err(|e| e.to_string())?;
        Ok(())
    };
    write(&script, bundled.as_bytes())?;
    write(
        &manifest,
        &serde_json::to_vec_pretty(&next).map_err(|e| e.to_string())?,
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn smart_fallback_install_preserves_edits_and_removal() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        install_builtin_at(base).unwrap();
        let folder = base.join(BUILTIN);
        let mut old = read_manifest(&folder).unwrap();
        assert_eq!(old.version, "1.1.0");
        old.version = "1.0.0".into();
        old.enabled = false;
        fs::write(
            folder.join("manifest.json"),
            serde_json::to_vec(&old).unwrap(),
        )
        .unwrap();
        install_builtin_at(base).unwrap();
        assert!(!read_manifest(&folder).unwrap().enabled);
        fs::write(
            folder.join("manifest.json"),
            serde_json::to_vec(&old).unwrap(),
        )
        .unwrap();
        fs::write(folder.join("index.js"), "custom").unwrap();
        install_builtin_at(base).unwrap();
        assert_eq!(
            fs::read_to_string(folder.join("index.js")).unwrap(),
            "custom"
        );
        fs::remove_dir_all(&folder).unwrap();
        fs::write(base.join(".fallback-removed"), b"").unwrap();
        install_builtin_at(base).unwrap();
        assert!(!folder.exists());
    }
}
