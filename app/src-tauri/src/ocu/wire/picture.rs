use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    io::Cursor,
};

pub(in crate::ocu) fn save_photo(
    folder: Option<String>,
    data: &[u8],
) -> Result<tempfile::TempPath> {
    let suffix = if data.starts_with(&[0xff, 0xd8]) {
        ".jpg"
    } else {
        ".png"
    };
    let mut f = tempfile::Builder::new()
        .prefix("Office-window-")
        .rand_bytes(18)
        .suffix(suffix)
        .tempfile_in(folder.ok_or("ocu_picture")?)
        .map_err(|_| "ocu_picture")?;
    f.write_all(data).map_err(|_| "ocu_picture")?;
    Ok(f.into_temp_path())
}

struct Frame {
    data: Vec<u8>,
    pixels: image::RgbImage,
    width: u32,
    height: u32,
    fingerprint: u64,
    top: u32,
    corner: u32,
}

impl Frame {
    fn decode(data: Vec<u8>, target: &Target) -> Result<Self> {
        let reader = || {
            image::ImageReader::new(Cursor::new(&data))
                .with_guessed_format()
                .map_err(|_| "ocu_picture")
        };
        let (width, height) = reader()?.into_dimensions().map_err(|_| "ocu_picture")?;
        let [_, _, w, h] = target.bounds;
        if width < 40
            || height < 40
            || width as u64 * height as u64 > 20_000_000
            || w < 40
            || h < 40
            || (cfg!(windows) && (w as u32 != width || h as u32 != height))
            || (width as f64 * h as f64 / (height as f64 * w as f64) - 1.).abs() > 0.02
        {
            return Err("ocu_picture");
        }
        let mut rgb = reader()?.decode().map_err(|_| "ocu_picture")?.into_rgb8();
        // 창 테두리만 보이는 검은 캡처는 사용하지 않는다.
        // RGB 평균이 비슷한 두 색도 구별한다.
        let mut ranges = [(255u8, 0u8); 3];
        'rows: for y in height / 8..height - height / 10 {
            for x in width / 10..width - width / 10 {
                for (v, (low, high)) in rgb.get_pixel(x, y).0.into_iter().zip(&mut ranges) {
                    *low = (*low).min(v);
                    *high = (*high).max(v);
                    if *high - *low > 12 {
                        break 'rows;
                    }
                }
            }
        }
        if ranges.iter().all(|(low, high)| high - low <= 12) {
            return Err("ocu_picture");
        }
        let mut hash = DefaultHasher::new();
        // 맥의 반투명 제목 표시줄과 둥근 아래 모서리는 뒤쪽의 변화도 반영해 비교와 클릭에서 제외한다.
        let top = if cfg!(target_os = "macos") {
            (height * 28).div_ceil(h as u32)
        } else {
            0
        };
        let corner = top.div_ceil(2);
        for y in height - corner..height {
            for x in 0..corner {
                rgb.put_pixel(x, y, image::Rgb([0; 3]));
                rgb.put_pixel(width - 1 - x, y, image::Rgb([0; 3]));
            }
        }
        (width, height, &rgb.as_raw()[(top * width * 3) as usize..]).hash(&mut hash);
        Ok(Self {
            data,
            pixels: rgb,
            width,
            height,
            fingerprint: hash.finish(),
            top,
            corner,
        })
    }
    fn allows(&self, x: u32, y: u32) -> bool {
        y >= self.top
            && (y < self.height - self.corner
                || (self.corner..self.width - self.corner).contains(&x))
    }
    fn same(&self, fingerprint: u64, previous: &image::RgbImage) -> bool {
        if fingerprint == self.fingerprint {
            return true;
        }
        if !cfg!(target_os = "macos") || previous.dimensions() != self.pixels.dimensions() {
            return false;
        }
        // 맥에서 같은 화면도 시간이 지나면 드문 픽셀의 색이 최대 6씩 달라진다.
        let start = (self.top * self.width * 3) as usize;
        let current = &self.pixels.as_raw()[start..];
        let mut budget = current.len() / (3 * 5000);
        let mut adjacent = 0;
        for (a, b) in current
            .chunks_exact(3)
            .zip(previous.as_raw()[start..].chunks_exact(3))
        {
            let delta = a[0]
                .abs_diff(b[0])
                .max(a[1].abs_diff(b[1]))
                .max(a[2].abs_diff(b[2]));
            if delta <= 3 {
                adjacent = 0;
                continue;
            }
            if delta > 6 || budget == 0 || adjacent == 2 {
                return false;
            }
            budget -= 1;
            adjacent += 1;
        }
        true
    }
    fn observation(self) -> Observation {
        Observation {
            text: String::new(),
            fingerprint: self.fingerprint,
            picture: Some((self.data, self.pixels)),
        }
    }
}

impl Wire<'_> {
    fn frame(&mut self) -> Result<Frame> {
        let t = &self.step.target;
        self.step.check(self)?;
        let reply = self.send("tools/call", json!({
            "name":"get_app_state",
            "arguments":{"app":app(t),"window_id":t.window,"include_screenshot":true,"max_tree_nodes":150}
        }))?;
        if reply["isError"] == true {
            return Err("ocu_picture");
        }
        let rows = reply["content"].as_array().ok_or("ocu_picture")?;
        let mut images = rows.iter().filter(|v| v["type"] == "image");
        let encoded = images
            .next()
            .and_then(|v| v["data"].as_str())
            .ok_or("ocu_picture")?;
        let mut text = rows
            .iter()
            .filter_map(|v| v["text"].as_str())
            .flat_map(str::lines);
        let first = text.next().ok_or("ocu_target")?;
        if images.next().is_some()
            || !first.starts_with("App=")
            || !first.ends_with(&format!(" (pid {})", t.pid))
            || !text.next().is_some_and(|s| s.starts_with("Window: "))
            || text.any(|s| {
                let s = s.to_lowercase();
                [
                    "popup window",
                    "secure text",
                    "password",
                    "암호",
                    "비밀번호",
                ]
                .iter()
                .any(|k| s.contains(k))
            })
        {
            return Err("ocu_target");
        }
        let frame = Frame::decode(STANDARD.decode(encoded).map_err(|_| "ocu_picture")?, t)?;
        self.step.check(self)?;
        Ok(frame)
    }
    pub(super) fn visual(&mut self) -> Result<Observation> {
        let before = self.frame()?;
        let Action::Point { x, y, value, .. } = &self.step.action else {
            return Ok(before.observation());
        };
        if !before.same(
            self.step.snapshot.ok_or("ocu_changed")?,
            self.step.previous.as_deref().ok_or("ocu_changed")?,
        ) {
            return Err("ocu_changed");
        }
        let (x, y) = (x * before.width / 1000, y * before.height / 1000);
        if !before.allows(x, y) {
            return Err("ocu_denied");
        }
        #[cfg(windows)]
        let handled = windows::webview::point(self.step, x, y, self.deadline)?;
        #[cfg(target_os = "macos")]
        let handled = if let Action::Point {
            x: sx,
            y: sy,
            drag_to: Some([a, b]),
            ..
        } = &self.step.action
        {
            let (dx, dy) = (a * before.width / 1000, b * before.height / 1000);
            if !before.allows(dx, dy) {
                return Err("ocu_denied");
            }
            windows::drag::apply(self.step, self.deadline, [*sx, *sy], [*a, *b])?;
            true
        } else if let Action::Point {
            select: Some(selection),
            ..
        } = &self.step.action
        {
            windows::selection::apply(
                self.step,
                selection,
                self.deadline,
                x as f64 / before.width as f64,
                y as f64 / before.height as f64,
            )?;
            true
        } else {
            false
        };
        #[cfg(not(any(windows, target_os = "macos")))]
        let handled = false;
        if !handled {
            self.post_point(x, y, value.as_deref())
                .map_err(|_| "ocu_unknown")?;
        }
        // 맥 Flutter 버튼이 눌린 상태의 중간 프레임을 다음 입력의 기준으로 삼지 않는다.
        #[cfg(target_os = "macos")]
        if value.is_none() {
            for _ in 0..8 {
                if self.step.cancelled() {
                    return Err("ocu_unknown");
                }
                std::thread::sleep(Duration::from_millis(40));
            }
        }
        let after = self.frame().map_err(|_| "ocu_unknown")?;
        if after.same(before.fingerprint, &before.pixels) {
            return Err("ocu_unknown");
        }
        Ok(after.observation())
    }
    fn post_point(&mut self, x: u32, y: u32, value: Option<&str>) -> Result<()> {
        let t = &self.step.target;
        // 맥에서 window_id로 지정한 창은 OCU가 sky_click만 받는다.
        let method = if cfg!(windows) {
            "app_post"
        } else {
            "sky_click"
        };
        self.tool(
            "click",
            json!({
                "app":app(t), "x":x, "y":y, "click_method":method,
                "click_count":1, "mouse_button":"left"
            }),
        )?;
        if let Some(text) = value {
            self.step.check(self)?;
            #[cfg(windows)]
            windows::type_at(self.step, x, y, text)?;
            #[cfg(not(windows))]
            self.tool(
                "type_text",
                json!({"app":app(t),"text":text,"key_method":"sky_key"}),
            )?;
        }
        Ok(())
    }
}

#[test]
fn rejects_blank_or_distorted_frames_and_detects_body_changes() {
    let target = Target {
        app: "demo".into(),
        path: "/fixture/demo".into(),
        pid: 7,
        started: 22,
        window: 31,
        title: "test".into(),
        bounds: [0, 0, 80, 80],
    };
    let mut pixels = image::RgbImage::new(80, 80);
    let decode = |pixels: &image::RgbImage, target: &Target| {
        let mut png = Cursor::new(Vec::new());
        pixels.write_to(&mut png, image::ImageFormat::Png).unwrap();
        Frame::decode(png.into_inner(), target)
    };
    assert!(decode(&pixels, &target).is_err());
    let mut blue = image::RgbImage::from_pixel(80, 80, image::Rgb([33, 150, 243]));
    assert!(decode(&blue, &target).is_err());
    blue.put_pixel(40, 40, image::Rgb([255, 152, 0]));
    assert!(decode(&blue, &target).is_ok());
    pixels.put_pixel(40, 40, image::Rgb([255; 3]));
    let original = decode(&pixels, &target).unwrap();
    let first = original.fingerprint;
    #[cfg(target_os = "macos")]
    {
        pixels.put_pixel(0, 79, image::Rgb([2; 3]));
        pixels.put_pixel(79, 79, image::Rgb([1; 3]));
        let frame = decode(&pixels, &target).unwrap();
        assert_eq!(first, frame.fingerprint);
        assert!(!frame.allows(0, 79) && !frame.allows(79, 79));
        assert!(frame.allows(40, 79));
        pixels.put_pixel(42, 42, image::Rgb([3; 3]));
        assert!(
            decode(&pixels, &target)
                .unwrap()
                .same(first, &original.pixels)
        );
        pixels.put_pixel(42, 42, image::Rgb([4; 3]));
        assert!(
            !decode(&pixels, &target)
                .unwrap()
                .same(first, &original.pixels)
        );
    }
    pixels.put_pixel(41, 40, image::Rgb([255; 3]));
    assert_ne!(first, decode(&pixels, &target).unwrap().fingerprint);
    assert!(
        decode(
            &pixels,
            &Target {
                bounds: [0, 0, 40, 80],
                ..target
            }
        )
        .is_err()
    );
}

#[cfg(target_os = "macos")]
#[test]
fn accepts_sparse_color_noise_but_rejects_local_and_widespread_changes() {
    let mut frame = Frame {
        data: vec![],
        pixels: image::RgbImage::new(200, 200),
        width: 200,
        height: 200,
        fingerprint: 1,
        top: 0,
        corner: 0,
    };
    let original = frame.pixels.clone();
    let mut compare = |x, v| {
        frame.pixels.put_pixel(x, 50, image::Rgb([v, 0, 0]));
        frame.same(0, &original)
    };
    assert!(compare(0, 6));
    assert!(!compare(1, 7));
    assert!(compare(1, 4));
    assert!(!compare(2, 4));
    assert!(compare(2, 0));
    for x in 2..8 {
        assert!(compare(x * 10, 4));
    }
    assert!(!compare(90, 4));
}
