#[tauri::command]
pub async fn latest_cli_version(ai: String) -> Result<Option<String>, &'static str> {
    let platform = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "darwin_arm64",
        ("macos", "x86_64") => "darwin_amd64",
        ("windows", "aarch64") => "windows_arm64",
        ("windows", "x86_64") => "windows_amd64",
        _ => return Err("unsupported_platform"),
    };
    let (url, field) = match ai.as_str() {
        "claude" => (claude_release_url(), None),
        "codex" => ("https://releases.openai.com/codex/channels/latest".into(), Some("tag_name")),
        "gemini" => (
            format!("https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/{platform}.json"),
            Some("version"),
        ),
        _ => return Err("bad_ai"),
    };
    #[cfg(feature = "e2e")]
    {
        let _ = (url, field);
        return Ok(std::env::var_os("OFFICE_CLI_UPDATE_E2E_ROOT").map(|_| "2.0.0".into()));
    }
    #[cfg(not(feature = "e2e"))]
    {
        let fetched = fetch(&url).await?;
        parse(&fetched, field).map(Some).ok_or("invalid_version")
    }
}

fn claude_release_url() -> String {
    #[cfg(not(feature = "e2e"))]
    {
        use std::io::Read as _;
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Settings {
            auto_updates_channel: Option<String>,
        }
        let profile = std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| crate::plat::home().join(".claude"));
        let settings = std::fs::File::open(profile.join("settings.json"))
            .ok()
            .and_then(|file| serde_json::from_reader::<_, Settings>(file.take(1024 * 1024)).ok());
        if settings.and_then(|s| s.auto_updates_channel).as_deref() == Some("stable") {
            return "https://downloads.claude.ai/claude-code-releases/stable".into();
        }
    }
    "https://downloads.claude.ai/claude-code-releases/latest".into()
}

#[cfg(any(test, not(feature = "e2e")))]
fn parse(body: &[u8], field: Option<&str>) -> Option<String> {
    let json;
    let raw = if let Some(field) = field {
        json = serde_json::from_slice::<serde_json::Value>(body).ok()?;
        json.get(field)?.as_str()?
    } else {
        std::str::from_utf8(body).ok()?.trim()
    };
    let version = if field == Some("tag_name") {
        raw.strip_prefix("rust-v")?
    } else {
        raw
    };
    let parts: Vec<_> = version.split('.').collect();
    (parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.len() <= 9
                && part.bytes().all(|b| b.is_ascii_digit())
                && (part.len() == 1 || !part.starts_with('0'))
        }))
    .then(|| version.to_owned())
}

#[cfg(not(feature = "e2e"))]
async fn fetch(url: &str) -> Result<Vec<u8>, &'static str> {
    use std::time::Duration;
    const LIMIT: usize = 512 * 1024;
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let mut response = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "release_request_failed")?
        .get(url)
        .send()
        .await
        .map_err(|_| "release_request_failed")?;
    if !response.status().is_success()
        || response.content_length().is_some_and(|n| n > LIMIT as u64)
    {
        return Err("release_request_failed");
    }
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "release_request_failed")?
    {
        if body.len() + chunk.len() > LIMIT {
            return Err("release_too_large");
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
#[test]
fn parses_only_numeric_release_versions() {
    assert_eq!(parse(b"2.1.347\n", None).as_deref(), Some("2.1.347"));
    assert_eq!(
        parse(br#"{"tag_name":"rust-v0.177.4"}"#, Some("tag_name")).as_deref(),
        Some("0.177.4")
    );
    assert_eq!(
        parse(br#"{"version":"1.5.31","url":"ignored"}"#, Some("version")).as_deref(),
        Some("1.5.31")
    );
    assert_eq!(
        parse(br#"{"tag_name":"rust-v0.177.4 && cmd"}"#, Some("tag_name")),
        None
    );
    assert_eq!(parse(b"2.01.347", None), None);
}

#[cfg(all(test, not(feature = "e2e")))]
#[test]
#[ignore = "contacts official release endpoints"]
fn official_cli_release_versions() {
    tauri::async_runtime::block_on(async {
        for ai in ["claude", "codex", "gemini"] {
            let version = latest_cli_version(ai.into()).await.expect(ai).expect(ai);
            println!("{ai}: {version}");
        }
    });
}
