use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Stato corrente della modalità click-through (la finestra ignora il mouse).
struct ClickThroughState(AtomicBool);

fn apply_click_through(window: &tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|error| error.to_string())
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
    let cursor = window.cursor_position().map_err(|error| error.to_string())?;
    let origin = window.inner_position().map_err(|error| error.to_string())?;
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    Ok(CursorPosition {
        x: (cursor.x - origin.x as f64) / scale,
        y: (cursor.y - origin.y as f64) / scale,
    })
}

#[tauri::command]
fn start_dragging(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_always_on_top(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_always_on_top(enabled)
        .map_err(|error| error.to_string())
}

/// Inverte lo stato di schermo intero e restituisce il nuovo valore.
#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    let current = window.is_fullscreen().map_err(|error| error.to_string())?;
    window
        .set_fullscreen(!current)
        .map_err(|error| error.to_string())?;
    Ok(!current)
}

/// Imposta lo schermo intero senza invertirlo.
#[tauri::command]
fn set_fullscreen(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_fullscreen(enabled)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn minimize_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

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

fn click_through_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM)
}

fn visibility_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyH)
}

pub fn run() {
    tauri::Builder::default()
        .manage(ClickThroughState(AtomicBool::new(false)))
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
        })
        .invoke_handler(tauri::generate_handler![
            set_click_through,
            get_click_through,
            set_click_through_suspended,
            get_cursor_position,
            start_dragging,
            set_always_on_top,
            toggle_fullscreen,
            set_fullscreen,
            minimize_window,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Limee");
}
