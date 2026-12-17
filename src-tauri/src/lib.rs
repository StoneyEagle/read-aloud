/// Starts the desktop window that hosts the web app.
///
/// # Panics
///
/// Panics when Tauri cannot build the application, which is fatal at start-up.
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the Read aloud application");
}
