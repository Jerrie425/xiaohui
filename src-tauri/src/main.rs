#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
    sync::Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

struct Local(Mutex<Option<(String, std::process::Child)>>);
fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
#[tauri::command]
fn connect(local: tauri::State<Local>) -> Result<String, String> {
    let mut lock = local.0.lock().unwrap();
    if let Some((info, child)) = lock.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok(info.clone());
        }
    }
    let file = if cfg!(windows) {
        "assistant-api.exe"
    } else {
        "assistant-api"
    };
    let mut cmd = Command::new(std::env::current_exe().unwrap().with_file_name(file));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "找不到本地服务")?;
    let mut info = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut info)
        .map_err(|_| "服务未启动")?;
    if info.split_whitespace().count() != 2 {
        return Err("本地数据无法打开，请保留原数据库，检查版本或从备份恢复".into());
    }
    *lock = Some((info.clone(), child));
    Ok(info)
}
#[tauri::command]
fn clipboard(value: Option<String>) -> Result<String, String> {
    let mut c = arboard::Clipboard::new().map_err(|_| "剪贴板不可用")?;
    if let Some(v) = value {
        c.set_text(v).map_err(|_| "复制失败")?;
        Ok("已复制".into())
    } else {
        c.get_text().map_err(|_| "剪贴板中没有文本".into())
    }
}
#[tauri::command]
async fn save_backup(data: String, plain: bool) -> Result<bool, String> {
    let dialog = rfd::FileDialog::new().set_file_name(if plain {
        "wechat-export.json"
    } else {
        "wechat-backup.wca"
    });
    if let Some(path) = dialog.save_file() {
        use base64::Engine;
        use std::io::Write;
        let b = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|_| "编码错误")?;
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .and_then(|mut f| f.write_all(&b))
            .map_err(|_| "请选择新的可写文件名")?;
        return Ok(true);
    }
    Ok(false)
}
#[tauri::command]
async fn open_backup() -> Result<String, String> {
    use base64::Engine;
    use std::io::Read;
    if let Some(path) = rfd::FileDialog::new()
        .add_filter("备份", &["wca", "json"])
        .pick_file()
    {
        let m = path.symlink_metadata().map_err(|_| "不可访问")?;
        if !m.is_file() || m.len() > 25165824 {
            return Err("仅支持 24 MiB 以内的普通文件".into());
        }
        let mut b = vec![];
        std::fs::File::open(path)
            .and_then(|f| f.take(25165825).read_to_end(&mut b))
            .map_err(|_| "读取失败")?;
        if b.len() > 25165824 {
            return Err("文件过大".into());
        }
        return Ok(base64::engine::general_purpose::STANDARD.encode(b));
    }
    Ok(String::new())
}
fn tray_menu(
    app: &AppHandle,
    en: bool,
    active: u32,
    held: u32,
    ready: bool,
) -> tauri::Result<Menu<tauri::Wry>> {
    let label = |zh: &str, english: &str| {
        if en {
            english.to_string()
        } else {
            zh.to_string()
        }
    };
    let item = |id: &str, title: String, enabled: bool| {
        MenuItem::with_id(app, id, title, enabled, None::<&str>)
    };
    let home = item("xh_home", label("打开小回", "Open Xiaohui"), true)?;
    let rooms = item(
        "xh_rooms",
        if en {
            format!("Active chats · {active}")
        } else {
            format!("运行中的会话 · {active}")
        },
        true,
    )?;
    let pause = item(
        "xh_pause",
        label("暂停全部会话", "Pause all chats"),
        active > 0,
    )?;
    let resume = item(
        "xh_resume",
        label("恢复刚才暂停的会话", "Resume paused chats"),
        held > 0,
    )?;
    let text = item(
        "xh_text",
        label("当前会话改用文字", "Selected chat · Text"),
        ready,
    )?;
    let voice = item(
        "xh_voice",
        label("当前会话改用语音", "Selected chat · Voice"),
        ready,
    )?;
    let quit = item("xh_quit", label("退出小回", "Quit Xiaohui"), true)?;
    let divider = tauri::menu::PredefinedMenuItem::separator(app)?;
    let last = tauri::menu::PredefinedMenuItem::separator(app)?;
    Menu::with_items(
        app,
        &[
            &home, &rooms, &divider, &pause, &resume, &text, &voice, &last, &quit,
        ],
    )
}

#[tauri::command]
fn tray_status(
    app: AppHandle,
    en: bool,
    active: u32,
    held: u32,
    ready: bool,
) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id("assistant") {
        let menu = tray_menu(&app, en, active, held, ready).map_err(|_| "菜单栏不可用")?;
        tray.set_menu(Some(menu)).map_err(|_| "菜单栏不可用")?;
    }
    Ok(())
}

#[tauri::command]
fn desktop(
    app: AppHandle,
    tray: bool,
    start: bool,
    shortcut: String,
    apply: bool,
) -> Result<(), String> {
    if apply {
        let auto = app.autolaunch();
        if auto.is_enabled().map_err(|_| "无法读取启动设置")? != start {
            (if start { auto.enable() } else { auto.disable() }).map_err(|_| "开机启动设置失败")?;
        }
    }
    if tray && app.tray_by_id("assistant").is_none() {
        let menu = tray_menu(&app, false, 0, 0, false).map_err(|_| "菜单栏不可用")?;
        TrayIconBuilder::with_id("assistant")
            .icon(app.default_window_icon().unwrap().clone())
            .tooltip("Xiaohui")
            .menu(&menu)
            .build(&app)
            .map_err(|_| "托盘不可用")?;
    } else if !tray {
        app.remove_tray_by_id("assistant");
    }
    let g = app.global_shortcut();
    g.unregister_all().map_err(|_| "快捷键重置失败")?;
    if !shortcut.is_empty() {
        g.register(shortcut.as_str())
            .map_err(|_| "快捷键无效或已占用")?;
    }
    Ok(())
}
#[tauri::command]
fn minimize_assistant(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|_| "无法最小化助手".into())
}

#[cfg(target_os = "macos")]
fn monitoring() -> bool {
    extern "C" {
        fn wechat_active() -> i32;
    }
    unsafe { wechat_active() != 0 }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, e| {
                    if e.state() == ShortcutState::Pressed {
                        show(app)
                    }
                })
                .build(),
        )
        .manage(Local(Mutex::new(None)))
        .on_menu_event(|app, event| {
            let id = event.id.as_ref();
            match id {
                "xh_quit" => app.exit(0),
                "xh_rooms" | "xh_home" | "xh_pause" | "xh_resume" | "xh_text" | "xh_voice" => {
                    if matches!(id, "xh_rooms" | "xh_home") {
                        show(app);
                    }
                    let _ = app.emit("xiaohui-control", id);
                }
                _ => (),
            }
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.app_handle().tray_by_id("assistant").is_some() {
                    api.prevent_close();
                    let _ = w.hide();
                    return;
                }
                #[cfg(target_os = "macos")]
                if monitoring() {
                    api.prevent_close();
                    let _ = w.minimize();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            connect,
            wechat,
            minimize_assistant,
            clipboard,
            desktop,
            tray_status,
            save_backup,
            open_backup
        ])
        .build(tauri::generate_context!())
        .expect("应用启动失败")
        .run(|_, _event| {
            #[cfg(target_os = "macos")]
            if matches!(_event, tauri::RunEvent::Exit) {
                extern "C" {
                    fn studio_stop();
                }
                unsafe { studio_stop() };
            }
        });
}

#[tauri::command]
async fn wechat(payload: String) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            use std::ffi::{c_char, CStr, CString};
            extern "C" {
                fn wechat_operation(arg: *const c_char) -> *mut c_char;
                fn free(ptr: *mut std::ffi::c_void);
            }
            let arg = CString::new(payload).map_err(|_| "参数错误".to_string())?;
            unsafe {
                let ptr = wechat_operation(arg.as_ptr());
                if ptr.is_null() {
                    return Err("微信不可用".to_string());
                }
                let result = CStr::from_ptr(ptr).to_string_lossy().to_string();
                free(ptr.cast());
                Ok(result)
            }
        })
        .await
        .map_err(|_| "微信连接失败".to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = payload;
        Err("仅支持 Mac 微信".to_string())
    }
}
