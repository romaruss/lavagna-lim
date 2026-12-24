use std::sync::atomic::{AtomicBool, Ordering};

use tauri::Emitter;
#[cfg(desktop)]
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Stato corrente della modalità click-through (la finestra ignora il mouse).
struct ClickThroughState(AtomicBool);

#[cfg(desktop)]
fn apply_click_through(window: &tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|error| error.to_string())
}

#[cfg(not(desktop))]
fn apply_click_through(_window: &tauri::WebviewWindow, _enabled: bool) -> Result<(), String> {
    Ok(())
}

/// Attiva/disattiva il click-through: con `true` tutti i clic attraversano la
/// finestra e raggiungono le applicazioni sottostanti.
#[tauri::command]
fn set_click_through(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, ClickThroughState>,
    enabled: bool,
) -> Result<(), String> {
    apply_click_through(&window, enabled)?;
    state.0.store(enabled, Ordering::SeqCst);
    let _ = window.emit("lavagna://click-through", enabled);
    Ok(())
}

#[tauri::command]
fn get_click_through(state: tauri::State<'_, ClickThroughState>) -> bool {
    state.0.load(Ordering::SeqCst)
}

/// Sospende temporaneamente il click-through senza cambiare la scelta
/// dell'utente, così i comandi della lavagna restano cliccabili.
#[tauri::command]
fn set_click_through_suspended(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, ClickThroughState>,
    suspended: bool,
) -> Result<(), String> {
    let desired = state.0.load(Ordering::SeqCst);
    apply_click_through(&window, desired && !suspended)
}

#[derive(serde::Serialize)]
struct CursorPosition {
    x: f64,
    y: f64,
}

#[tauri::command]
fn get_cursor_position(window: tauri::WebviewWindow) -> Result<CursorPosition, String> {
    #[cfg(desktop)]
    {
        let cursor = window.cursor_position().map_err(|error| error.to_string())?;
        let origin = window.inner_position().map_err(|error| error.to_string())?;
        let scale = window.scale_factor().map_err(|error| error.to_string())?;
        return Ok(CursorPosition {
            x: (cursor.x - origin.x as f64) / scale,
            y: (cursor.y - origin.y as f64) / scale,
        });
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("cursor position is only available on desktop".into())
    }
}

#[tauri::command]
fn start_dragging(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        return window.start_dragging().map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("window dragging is only available on desktop".into())
    }
}

#[tauri::command]
fn set_always_on_top(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        return window
            .set_always_on_top(enabled)
            .map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, enabled);
        Err("always-on-top is only available on desktop".into())
    }
}

/// Inverte lo stato di schermo intero e restituisce il nuovo valore.
#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let current = window.is_fullscreen().map_err(|error| error.to_string())?;
        window
            .set_fullscreen(!current)
            .map_err(|error| error.to_string())?;
        return Ok(!current);
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("fullscreen is only available on desktop".into())
    }
}

/// Imposta lo schermo intero senza invertirlo.
#[tauri::command]
fn set_fullscreen(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        return window
            .set_fullscreen(enabled)
            .map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, enabled);
        Err("fullscreen is only available on desktop".into())
    }
}

#[tauri::command]
fn get_app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn minimize_window(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        return window.minimize().map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("minimize is only available on desktop".into())
    }
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg(desktop)]
fn toggle_click_through_from_shortcut(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let state = app.state::<ClickThroughState>();
    let next = !state.0.load(Ordering::SeqCst);
    if apply_click_through(&window, next).is_ok() {
        state.0.store(next, Ordering::SeqCst);
        let _ = window.emit("lavagna://click-through", next);
    }
}

#[cfg(desktop)]
fn toggle_visibility_from_shortcut(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let visible = window.is_visible().unwrap_or(true);
    if visible {
        let _ = window.hide();
        return;
    }
    let state = app.state::<ClickThroughState>();
    if state.0.swap(false, Ordering::SeqCst) {
        let _ = apply_click_through(&window, false);
        let _ = window.emit("lavagna://click-through", false);
    }
    let _ = window.show();
    let _ = window.set_focus();
}

#[cfg(desktop)]
fn click_through_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM)
}

#[cfg(desktop)]
fn visibility_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyH)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().manage(ClickThroughState(AtomicBool::new(false)));

    #[cfg(desktop)]
    let builder = builder
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if *shortcut == click_through_shortcut() {
                        toggle_click_through_from_shortcut(app);
                    } else if *shortcut == visibility_shortcut() {
                        toggle_visibility_from_shortcut(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let shortcuts = app.global_shortcut();
            let _ = shortcuts.register(click_through_shortcut());
            let _ = shortcuts.register(visibility_shortcut());
            Ok(())
        });

    builder
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            get_click_through,
            set_click_through_suspended,
            get_cursor_position,
            start_dragging,
            set_always_on_top,
            toggle_fullscreen,
            set_fullscreen,
            get_app_version,
            minimize_window,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Limee");
}
