// The add-on chooses the upload. Only the player thread can commit a switch.
use crate::{
    catalog::{self, Song, valid_id},
    playback::{Command, Playback},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub(crate) struct Enabled(AtomicBool);

pub(crate) fn available(app: &AppHandle) -> bool {
    app.state::<Enabled>().0.load(Ordering::Acquire)
        && !crate::desktop_settings::is_offline_mode(app)
}

#[tauri::command]
pub(crate) fn enable_smart_fallback(enabled: bool, state: State<'_, Enabled>) {
    state.0.store(enabled, Ordering::Release);
}

pub(crate) struct Pending {
    pub id: String,
    pub error: String,
    pub paused: bool,
    started: Instant,
}

impl Pending {
    #[cfg(test)]
    pub(crate) fn fixture(id: &str) -> Self {
        Self {
            id: id.into(),
            error: "fixture error".into(),
            paused: false,
            started: Instant::now(),
        }
    }

    pub fn expired(&self) -> bool {
        self.started.elapsed() >= Duration::from_secs(150)
    }

    pub fn start(
        app: &AppHandle,
        song: &Song,
        error: String,
        paused: bool,
        rejected: &[String],
    ) -> Result<Self, String> {
        if !available(app) || !valid_id(&song.id) || rejected.len() >= 12 {
            return Err(error);
        }
        let id = uuid::Uuid::new_v4().to_string();
        let binding = binding_file(app)
            .and_then(|file| read_bindings(&file).remove(&song.id))
            .filter(|v| valid_id(v) && v != &song.id);
        let payload = json!({
            "requestId": id, "song": song, "binding": binding, "rejected": rejected
        });
        if app
            .emit_to("main", "smart-fallback-request", payload)
            .is_err()
        {
            return Err(error);
        }
        Ok(Self {
            id,
            error,
            paused,
            started: Instant::now(),
        })
    }
}

fn binding_file(app: &AppHandle) -> Option<PathBuf> {
    Some(
        app.path()
            .app_local_data_dir()
            .ok()?
            .join("youtube-fallback-bindings.json"),
    )
}

fn read_bindings(file: &std::path::Path) -> HashMap<String, String> {
    fs::read(file)
        .ok()
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default()
}

// Only called by the player thread after the decoder opens successfully.
// A write failure should never undo an audio switch.
pub(crate) fn remember(app: &AppHandle, song: &str, video: &str) -> Option<()> {
    let path = binding_file(app)?;
    let mut bindings = read_bindings(&path);
    if bindings.get(song).is_some_and(|id| id == video) {
        return Some(());
    }
    bindings.insert(song.into(), video.into());
    let dir = path.parent()?;
    fs::create_dir_all(dir).ok()?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).ok()?;
    serde_json::to_writer_pretty(&mut tmp, &bindings).ok()?;
    tmp.as_file().sync_all().ok()?;
    tmp.persist(path).ok()?;
    Some(())
}

#[tauri::command]
pub(crate) async fn switch_current_audio_to_video(
    app: AppHandle,
    playback: State<'_, Playback>,
    request_id: String,
    song_id: String,
    video_id: String,
) -> Result<bool, String> {
    if !valid_id(&song_id) || !valid_id(&video_id) || song_id == video_id {
        return Err("Invalid candidate".into());
    }
    let before = playback.request(Command::Snapshot).await?;
    if before.fallback_request_id.as_ref() != Some(&request_id)
        || before.current_song.as_ref().map(|song| &song.id) != Some(&song_id)
        || !available(&app)
    {
        return Ok(false);
    }
    let id = video_id.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        catalog::download_for_playback(&app, &id, None)
    })
    .await
    .map_err(|e| e.to_string())??;
    // Re-check the ticket inside the player loop, atomically with the switch.
    match playback
        .request(Command::FallbackReady {
            request_id,
            song_id,
            video_id,
            path,
        })
        .await
    {
        Err(reason) if reason == STALE => Ok(false),
        result => result.map(|_| true),
    }
}

pub(crate) const STALE: &str = "Recovery superseded";

#[tauri::command]
pub(crate) fn finish_smart_fallback(request_id: String, playback: State<'_, Playback>) {
    playback.post(Command::FallbackExhausted(request_id));
}

// Only search public metadata. The stock playback path must still succeed.
pub(crate) fn search(app: &AppHandle, query: &str) -> Result<Vec<Value>, String> {
    use std::os::windows::process::CommandExt;
    let tools = catalog::audio_tools(app)?;
    let mut command = std::process::Command::new(tools.join("yt-dlp.exe"));
    command
        .creation_flags(0x08000000)
        .args([
            "--ignore-config",
            "--no-warnings",
            "--no-progress",
            "--flat-playlist",
            "--dump-single-json",
            "--skip-download",
            "--socket-timeout",
            "10",
            "--retries",
            "1",
            "--js-runtimes",
        ])
        .arg(format!("quickjs:{}", tools.join("qjs.exe").display()));
    if let Some(proxy) = crate::settings_tools::current_proxy() {
        command.args(["--proxy", &proxy]);
    }
    command.arg("--").arg(format!("ytsearch12:{query}"));
    let output = catalog::run_ytdlp_with_timeout(command, Duration::from_secs(18))
        .ok_or("YouTube search timed out or the helper is missing")?;
    if !output.status.success() {
        return Err("YouTube search failed".into());
    }
    let data: Value = serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    Ok(public_results(&data))
}

fn public_results(data: &Value) -> Vec<Value> {
    data["entries"].as_array().into_iter().flatten().take(12)
        .filter_map(|row| {
            let id = row["id"].as_str()?;
            let title = row["title"].as_str()?.trim();
            if !valid_id(id) || title.is_empty()
                || row["availability"].as_str().is_some_and(|v| v != "public")
                || row["is_live"] == true
                || matches!(row["live_status"].as_str(), Some("is_live" | "is_upcoming"))
                || row["age_limit"].as_u64().is_some_and(|v| v >= 18) {
                return None;
            }
            let channel = row["uploader"].as_str().or_else(|| row["channel"].as_str()).unwrap_or_default();
            Some(json!({"id":id, "title":title, "detail":channel, "duration":row["duration"],
                        "availability":row["availability"], "cover":row["thumbnail"].as_str().unwrap_or_default()}))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_search_filters_ineligible_rows_and_preserves_rank_inputs() {
        let rows = public_results(&json!({"entries":[
            {"id":"aaaaaaaaaaa","title":"Test","channel":"Group","duration":180,"availability":"public"},
            {"id":"bbbbbbbbbbb","title":"Test","availability":"private"},
            {"id":"ccccccccccc","title":"Test","availability":"subscriber_only"},
            {"id":"ddddddddddd","title":"Test","live_status":"is_upcoming"},
            {"id":"eeeeeeeeeee","title":"Test","age_limit":18},
            {"id":"../bad/path","title":"Test"},
            {"id":"ffffffffff0","title":"Test","availability":null}
        ]}));
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["detail"], "Group");
        assert_eq!(rows[0]["duration"], 180);
    }
}
