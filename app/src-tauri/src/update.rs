use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, async_runtime::Mutex};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    version: String,
    manual_only: bool,
}

#[derive(serde::Serialize)]
pub struct Blockers {
    working: bool,
    terms: usize,
}

#[derive(Debug, PartialEq)]
enum Endpoint {
    Disabled,
    Configured,
    Override(String),
}

fn select_endpoint(debug: bool, e2e: bool, url: Option<String>) -> Endpoint {
    if e2e {
        return url.map_or(Endpoint::Disabled, Endpoint::Override);
    }
    if debug {
        Endpoint::Disabled
    } else {
        Endpoint::Configured
    }
}

fn endpoint() -> Endpoint {
    #[cfg(feature = "e2e")]
    let url = std::env::var("OFFICE_UPDATE_URL").ok();
    #[cfg(not(feature = "e2e"))]
    let url = None;

    select_endpoint(cfg!(debug_assertions), cfg!(feature = "e2e"), url)
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Found>, String> {
    let pending = app.state::<Pending>();
    let mut slot = pending.0.lock().await;
    let endpoint = endpoint();
    if endpoint == Endpoint::Disabled {
        *slot = None;
        return Ok(None);
    }

    let check_failed = |e| format!("check_failed:{e}");
    let h = app.clone();
    let mut builder = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .on_before_exit(move || {
            crate::stop_children(&h);
            h.cleanup_before_exit();
        });
    if let Endpoint::Override(url) = endpoint {
        let url = url.parse().map_err(|e| format!("check_failed:{e}"))?;
        builder = builder.endpoints(vec![url]).map_err(check_failed)?;
    }
    let updater = builder.build().map_err(check_failed)?;
    *slot = updater.check().await.map_err(check_failed)?;
    Ok(slot.as_mut().map(|update| {
        update.timeout = Some(Duration::from_secs(600));
        Found {
            version: update.version.clone(),
            manual_only: std::env::current_exe()
                .is_ok_and(|path| crate::plat::read_only_volume(&path)),
        }
    }))
}

#[tauri::command]
pub fn update_blockers(app: AppHandle) -> Blockers {
    Blockers {
        working: crate::working(&app),
        terms: crate::term::running_count(&app.state::<crate::term::Terms>()),
    }
}

#[derive(Clone, serde::Serialize)]
struct Progress {
    got: u64,
    total: Option<u64>,
}

async fn download_and_install(app: &AppHandle, update: &Update) -> Result<(), String> {
    if crate::working(app) {
        return Err("busy".into());
    }
    let mut got = 0;
    let mut last_percent = None;
    let mut last_emit: Option<Instant> = None;
    let bytes = update
        .download(
            |size, total| {
                got += size as u64;
                let percent = total
                    .filter(|&total| total > 0)
                    .map(|total| (got.saturating_mul(100) / total).min(100));
                let changed = match percent {
                    Some(_) => percent != last_percent,
                    None => last_emit.is_none_or(|at| at.elapsed() >= Duration::from_millis(250)),
                };
                if changed {
                    last_percent = percent;
                    last_emit = Some(Instant::now());
                    let _ = app.emit("update-progress", Progress { got, total });
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("download_failed:{e}"))?;
    if crate::working(app) {
        return Err("busy".into());
    }
    let _ = app.emit("update-progress", serde_json::json!({ "installing": true }));

    #[cfg(feature = "e2e")]
    {
        drop(bytes);
        Err("not_available".into())
    }
    #[cfg(not(feature = "e2e"))]
    {
        let update = update.clone();
        let installed = tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await;
        #[cfg(windows)]
        if !matches!(installed, Ok(Ok(()))) {
            crate::show_main(app);
        }
        installed
            .map_err(|e| format!("install_failed:{e}"))?
            .map_err(|e| format!("install_failed:{e}"))?;
        #[cfg(target_os = "macos")]
        app.request_restart();
        Ok(())
    }
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    if endpoint() == Endpoint::Disabled {
        return Err("not_available".into());
    }
    let pending = app.state::<Pending>();
    // 설치 중에 확인 명령이 다시 Pending을 채우지 않도록 같은 잠금을 유지한다.
    let mut slot = pending.0.lock().await;
    let update = slot.take().ok_or("no_update")?;
    let result = download_and_install(&app, &update).await;
    if result.is_err() {
        *slot = Some(update);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_release_and_configured_e2e_check_for_updates() {
        assert_eq!(select_endpoint(true, false, None), Endpoint::Disabled);
        assert_eq!(select_endpoint(true, true, None), Endpoint::Disabled);
        assert_eq!(select_endpoint(false, true, None), Endpoint::Disabled);
        let url = "http://127.0.0.1:8765/latest.json".to_string();
        assert_eq!(
            select_endpoint(true, true, Some(url.clone())),
            Endpoint::Override(url.clone())
        );
        assert_eq!(
            select_endpoint(false, false, Some(url)),
            Endpoint::Configured
        );
    }
}
