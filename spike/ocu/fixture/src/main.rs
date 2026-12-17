#![cfg_attr(windows, windows_subsystem = "windows")]
use std::{fs, thread, time::Duration};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
#[tauri::command]
fn save(window: tauri::WebviewWindow, data: String) {
    fs::write(format!("{}.state", window.label()), data).unwrap();
}
fn create(app: &tauri::AppHandle, label: &str, x: f64) {
    let page = if std::env::var_os("OFFICE_OCU_GESTURE").is_some() {
        "gesture"
    } else if std::env::var_os("OFFICE_OCU_CANVAS").is_some() {
        "canvas"
    } else {
        "index"
    };
    let variant = if label == "B" && std::env::var_os("OFFICE_OCU_MAC_DRAG").is_some() {
        "#capture"
    } else {
        ""
    };
    let w = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App(format!("{page}.html?{label}{variant}").into()),
    )
    .title("Office OCU Test")
    .position(x, 150.)
    .inner_size(340., 230.)
    .build()
    .unwrap();
    fs::write(
        format!("{label}.scale"),
        w.scale_factor().unwrap().to_string(),
    )
    .unwrap();
}
fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save])
        .setup(|app| {
            let h = app.handle().clone();
            create(&h, "A", 55.);
            create(&h, "B", 440.);
            thread::spawn(move || loop {
                thread::sleep(Duration::from_millis(100));
                if let Ok(s) = fs::read_to_string("probe.cmd") {
                    let _ = fs::remove_file("probe.cmd");
                    if s.trim() == "exit" {
                        h.exit(0);
                        break;
                    }
                    if s.trim() == "new" {
                        create(&h, "A", 55.);
                        continue;
                    }
                    if let Some(w) = h.get_webview_window(if s.trim() == "B" { "B" } else { "A" }) {
                        let _ = match s.trim() {
                            "min" => w.minimize(),
                            "show" => w.unminimize(),
                            "close" => w.close(),
                            "edit" => w.eval("memo.value='수동 편집'; report()"),
                            "A" | "B" => w.set_focus(),
                            _ => continue,
                        };
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap()
}
