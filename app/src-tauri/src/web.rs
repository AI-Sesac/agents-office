#![cfg_attr(all(feature = "e2e", not(test)), allow(dead_code))]

use reqwest::Url;
use serde::Serialize;
use std::net::IpAddr;

const MAX_CHARS: usize = 16_000;

#[derive(Serialize)]
pub(crate) struct FetchedPage {
    url: String,
    title: String,
    text: String,
}

#[tauri::command]
pub(crate) async fn fetch_page(url: String) -> Result<Option<FetchedPage>, String> {
    #[cfg(feature = "e2e")]
    {
        let _ = url;
        Ok(None)
    }
    #[cfg(not(feature = "e2e"))]
    {
        use std::time::Duration;
        tokio::time::timeout(Duration::from_secs(10), fetch(&url))
            .await
            .map_err(|_| "page timeout".to_string())?
    }
}

fn validate_url(input: &str, base: Option<&Url>) -> Result<Url, String> {
    let invalid = || "invalid page URL".to_string();
    // The URL parser removes empty userinfo. Check the raw authority as well.
    let input = input.trim();
    if input.chars().any(|c| c.is_ascii_control()) {
        return Err(invalid());
    }
    let authority = input
        .split_once("://")
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("https"))
        .map(|(_, authority)| authority)
        .or_else(|| input.strip_prefix("//"));
    if authority.is_some_and(|s| {
        s.trim_start_matches(['/', '\\'])
            .split(['/', '\\', '?', '#'])
            .next()
            .is_some_and(|host| host.contains('@'))
    }) || (base.is_none() && authority.is_none())
    {
        return Err(invalid());
    }

    let url = match base {
        Some(base) => base.join(input),
        None => Url::parse(input),
    }
    .map_err(|_| invalid())?;
    if url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid());
    }
    Ok(url)
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => !matches!(
            ip.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 0, 0 | 2, _]
                | [192, 88, 99, _]
                | [192, 168, ..]
                | [198, 18 | 19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
        ),
        IpAddr::V6(ip) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                return is_public_ip(v4.into());
            }
            // Only consider currently allocated global unicast space, excluding special ranges.
            matches!(ip.segments(), [0x2000..=0x3fff, ..])
                && !matches!(
                    ip.segments(),
                    [0x2001, 0..=0x01ff | 0x0db8, ..] | [0x2002, ..] | [0x3fff, 0..=0x0fff, ..]
                )
        }
    }
}

#[cfg(not(feature = "e2e"))]
async fn fetch(input: &str) -> Result<Option<FetchedPage>, String> {
    use reqwest::{Client, StatusCode, header, redirect};
    use std::net::ToSocketAddrs;

    const MAX_BYTES: usize = 2 * 1024 * 1024;
    const MAX_REDIRECTS: usize = 3;

    let mut url = validate_url(input, None)?;
    // The updater also uses the ring provider, but may not have run yet.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }

    for hop in 0..=MAX_REDIRECTS {
        url.set_fragment(None);
        let host = url.host_str().ok_or("missing page host")?;
        let lookup_host = host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .to_owned();
        let port = url.port_or_known_default().ok_or("missing page port")?;
        let addresses = tauri::async_runtime::spawn_blocking(move || {
            (lookup_host.as_str(), port)
                .to_socket_addrs()
                .map(|addrs| addrs.collect::<Vec<_>>())
        })
        .await
        .map_err(|_| "page DNS failed")?
        .map_err(|_| "page DNS failed")?;
        let addr = *addresses.first().ok_or("missing page address")?;
        if !addresses.iter().all(|addr| is_public_ip(addr.ip())) {
            return Err("non-public page address".into());
        }

        let client = Client::builder()
            .user_agent("AgentOffice/0.1")
            .https_only(true)
            .no_proxy()
            .redirect(redirect::Policy::none())
            .resolve(host, addr)
            .build()
            .map_err(|_| "page client failed")?;
        let mut response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "page request failed")?;
        if matches!(
            response.status(),
            StatusCode::MOVED_PERMANENTLY
                | StatusCode::FOUND
                | StatusCode::SEE_OTHER
                | StatusCode::TEMPORARY_REDIRECT
                | StatusCode::PERMANENT_REDIRECT
        ) {
            if hop == MAX_REDIRECTS {
                return Err("too many page redirects".into());
            }
            let location = response
                .headers()
                .get(header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or("invalid page redirect")?;
            url = validate_url(location, Some(&url))?;
            continue;
        }
        if !response.status().is_success() {
            return Ok(None);
        }
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("");
        let mut parts = content_type.split(';');
        let mime = parts.next().unwrap_or_default().trim().to_ascii_lowercase();
        if !matches!(
            mime.as_str(),
            "text/html"
                | "text/plain"
                | "text/markdown"
                | "application/json"
                | "application/xml"
                | "text/xml"
        ) {
            return Ok(None);
        }
        let encoding = parts
            .find_map(|part| {
                let (name, value) = part.split_once('=')?;
                name.trim()
                    .eq_ignore_ascii_case("charset")
                    .then(|| {
                        encoding_rs::Encoding::for_label(value.trim().trim_matches('"').as_bytes())
                    })
                    .flatten()
            })
            .unwrap_or(encoding_rs::UTF_8);
        if response
            .content_length()
            .is_some_and(|size| size > MAX_BYTES as u64)
        {
            return Ok(None);
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "page body failed")? {
            if bytes.len() + chunk.len() > MAX_BYTES {
                return Ok(None);
            }
            bytes.extend_from_slice(&chunk);
        }
        let (body, _, _) = encoding.decode(&bytes);
        return Ok(page_from_body(url, &mime, &body));
    }
    unreachable!("every response either returns or follows a redirect within the limit")
}

fn page_from_body(url: Url, mime: &str, body: &str) -> Option<FetchedPage> {
    let (title, text) = if mime == "text/html" {
        let raw = body.to_ascii_lowercase();
        if [
            "_cf_chl_opt",
            "cf-browser-verification",
            "enable javascript and cookies to continue",
        ]
        .iter()
        .any(|marker| raw.contains(marker))
        {
            return None;
        }
        let (title, text, has_script) = html_to_text(body);
        if title.eq_ignore_ascii_case("just a moment...")
            || title.eq_ignore_ascii_case("just a moment…")
            || (has_script && text.chars().take(80).count() < 80)
        {
            return None;
        }
        (title, text)
    } else {
        (String::new(), body.trim().chars().take(MAX_CHARS).collect())
    };
    (!text.trim().is_empty()).then(|| FetchedPage {
        url: url.into(),
        title,
        text,
    })
}

// Find the end of a tag without treating '>' in a quoted attribute as its end.
fn tag_end(input: &str) -> Option<usize> {
    let mut quote = None;
    for (i, byte) in input.bytes().enumerate() {
        match quote {
            Some(open) if open == byte => quote = None,
            Some(_) => {}
            None if matches!(byte, b'\'' | b'"') => quote = Some(byte),
            None if byte == b'>' => return Some(i),
            None => {}
        }
    }
    None
}

fn html_to_text(html: &str) -> (String, String, bool) {
    let mut rest = html;
    let mut text = String::new();
    let mut title = String::new();
    let mut in_title = false;
    let mut has_script = false;
    let mut hidden: Vec<String> = Vec::new();

    while !rest.is_empty() {
        let (piece, tag) = rest.split_at(rest.find('<').unwrap_or(rest.len()));
        if hidden.is_empty() {
            let output = if in_title { &mut title } else { &mut text };
            output.extend(
                piece
                    .chars()
                    .map(|c| if c.is_whitespace() { ' ' } else { c }),
            );
        }
        if tag.is_empty() {
            break;
        }

        // Script/style are raw text: only their closing tag is meaningful.
        let raw = hidden
            .last()
            .filter(|name| matches!(name.as_str(), "script" | "style"));
        let after_lt = &tag[1..];
        let closing = after_lt.starts_with('/');
        let tag_body = after_lt.strip_prefix('/').unwrap_or(after_lt);
        // Invalid '<' characters and fake tags in raw text are consumed one at a time.
        if let Some(raw) = raw {
            let possible_end = closing
                && tag_body
                    .get(..raw.len())
                    .is_some_and(|name| name.eq_ignore_ascii_case(raw))
                && tag_body
                    .as_bytes()
                    .get(raw.len())
                    .is_some_and(|c| c.is_ascii_whitespace() || matches!(c, b'>' | b'/'));
            if !possible_end {
                rest = after_lt;
                continue;
            }
        }
        if let Some(comment) = after_lt.strip_prefix("!--") {
            rest = comment.split_once("-->").map_or("", |(_, tail)| tail);
            continue;
        }
        if after_lt.starts_with('!') {
            rest = tag_end(after_lt).map_or("", |end| &after_lt[end + 1..]);
            continue;
        }
        if !tag_body
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphabetic)
        {
            if hidden.is_empty() {
                (if in_title { &mut title } else { &mut text }).push('<');
            }
            rest = after_lt;
            continue;
        }
        let Some(end) = tag_end(tag_body) else { break };
        let name = tag_body[..end]
            .split(|c: char| c.is_ascii_whitespace() || c == '/')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        rest = &tag_body[end + 1..];
        if matches!(name.as_str(), "script" | "style" | "noscript" | "svg") {
            if closing {
                if hidden.last() == Some(&name) {
                    hidden.pop();
                }
            } else if name != "svg" || !tag_body[..end].ends_with('/') {
                has_script |= name == "script" && hidden.is_empty();
                hidden.push(name);
            }
            continue;
        }
        if !hidden.is_empty() {
            continue;
        }
        if name == "title" {
            in_title = !closing;
        } else if !in_title
            && matches!(
                name.as_str(),
                "p" | "br" | "div" | "li" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "tr"
            )
        {
            text.push('\n');
        }
    }

    fn clean(text: &str) -> String {
        decode_entities(text)
            .lines()
            .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join("\n")
            .chars()
            .take(MAX_CHARS)
            .collect()
    }
    (clean(&title), clean(&text), has_script)
}

fn decode_entities(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(index) = rest.find('&') {
        output.push_str(&rest[..index]);
        rest = &rest[index + 1..];
        if let Some(end) = rest.bytes().take(16).position(|byte| byte == b';') {
            let entity = &rest[..end];
            let decoded = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                _ => entity.strip_prefix('#').and_then(|number| {
                    if let Some(hex) = number.strip_prefix(['x', 'X']) {
                        u32::from_str_radix(hex, 16).ok()
                    } else {
                        number.parse().ok()
                    }
                    .and_then(char::from_u32)
                    .filter(|c| *c != '\0')
                }),
            };
            if let Some(c) = decoded {
                output.push(c);
                rest = &rest[end + 1..];
                continue;
            }
        }
        output.push('&');
    }
    output.push_str(rest);
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_ips_only() {
        for input in [
            "8.8.8.8",
            "1.1.1.1",
            "2606:4700:4700::1111",
            "::ffff:8.8.8.8",
        ] {
            assert!(is_public_ip(input.parse().unwrap()), "{input}");
        }
        for input in [
            "0.1.2.3",
            "10.0.0.1",
            "127.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "100.127.255.254",
            "192.0.2.1",
            "198.18.0.1",
            "224.0.0.1",
            "240.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "fc00::1",
            "fd00::1",
            "fe80::1",
            "ff02::1",
            "::ffff:127.0.0.1",
            "::ffff:100.64.0.1",
            "::ffff:169.254.169.254",
            "64:ff9b::a00:1",
            "2001:db8::1",
            "2002:7f00:1::1",
            "3fff::1",
        ] {
            assert!(!is_public_ip(input.parse().unwrap()), "{input}");
        }
    }

    #[test]
    fn validates_initial_and_redirect_urls() {
        let url = validate_url("https://example.org/dir/page", None).unwrap();
        assert_eq!(
            validate_url("../other", Some(&url)).unwrap().path(),
            "/other"
        );
        for input in [
            "http://example.org",
            "file:///tmp/a",
            "javascript:alert(1)",
            "https://user@example.org",
            "https://user:pass@example.org",
            "https://@example.org",
            "https:example.org",
        ] {
            assert!(validate_url(input, None).is_err(), "{input}");
        }
        for input in ["http://example.org", "//user@example.org", "//@example.org"] {
            assert!(validate_url(input, Some(&url)).is_err(), "{input}");
        }
    }

    #[test]
    fn extracts_title_and_visible_text() {
        let html = r#"<!doctype html><TITLE>한글 &amp; 문서</TITLE>
            <script>if (1 < 2) { x = '<p>스크립트</p>' }</script>
            <style>.a { display: none }</style><!-- 주석 -->
            <svg><svg><text>그림</text></svg>숨김</svg><svg/>
            <noscript>자바스크립트를 켜세요</noscript>
            <h1 data-x=">">안녕하세요&nbsp;  세상</h1><p>&lt;태그&gt; &quot;값&quot; &#39; &#54620; &#xAE00;</p>
            <br><div>다음</div>"#;
        assert_eq!(
            html_to_text(html),
            (
                "한글 & 문서".into(),
                "안녕하세요 세상\n<태그> \"값\" ' 한 글\n다음".into(),
                true
            )
        );
        assert!(
            html_to_text("<title>제목</title><div id='app'></div><script>start()</script>")
                .1
                .is_empty()
        );
    }

    #[test]
    fn skips_bot_challenges() {
        let url = Url::parse("https://example.com").unwrap();
        let article = "보".repeat(100);
        for marker in [
            "<title>Just a moment...</title>",
            "<script>window._cf_chl_opt = {};</script>",
            "<div id='cf-browser-verification'></div>",
            "<noscript>Enable JavaScript and cookies to continue</noscript>",
        ] {
            assert!(
                page_from_body(
                    url.clone(),
                    "text/html",
                    &format!("{marker}<p>{article}</p>")
                )
                .is_none()
            );
        }
    }

    #[test]
    fn skips_script_shell_even_with_title_and_loading_text() {
        let url = Url::parse("https://claude.ai/artifact/test").unwrap();
        let title = "제".repeat(100);
        for placeholder in ["", "Loading…"] {
            let html = format!(
                "<title>{title}</title><div id='root'>{placeholder}</div><SCRIPT src='/app.js'></SCRIPT>"
            );
            assert!(page_from_body(url.clone(), "text/html", &html).is_none());
        }
    }

    #[test]
    fn keeps_static_ssr_and_non_html_text() {
        let url = Url::parse("https://example.com").unwrap();
        let article = "글".repeat(80);
        let ssr = format!("<title>기사</title><p>{article}</p><script src='/hydrate.js'></script>");
        for (mime, body, expected) in [
            (
                "text/html",
                "<title>Example Domain</title><p>짧은 글</p>",
                "짧은 글",
            ),
            ("text/html", &ssr, article.as_str()),
            (
                "text/plain",
                "<script>hello</script>",
                "<script>hello</script>",
            ),
            (
                "application/json",
                r#"{"text":"Just a moment..."}"#,
                r#"{"text":"Just a moment..."}"#,
            ),
        ] {
            assert_eq!(
                page_from_body(url.clone(), mime, body).unwrap().text,
                expected
            );
        }
    }

    #[test]
    fn keeps_ssr_with_cloudflare_js_detection() {
        let url = Url::parse("https://example.com").unwrap();
        let article = "글".repeat(100);
        let html = format!(
            "<title>기사</title><p>{article}</p><script src='/cdn-cgi/challenge-platform/scripts/jsd/main.js'></script>"
        );

        assert_eq!(
            page_from_body(url, "text/html", &html).unwrap().text,
            article
        );
    }

    #[test]
    fn truncates_by_character() {
        let (_, text, _) = html_to_text(&format!("<p>{}</p>", "한".repeat(MAX_CHARS + 1)));
        assert_eq!(text, "한".repeat(MAX_CHARS));
    }
}
