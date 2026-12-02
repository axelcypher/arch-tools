// Dateien eines Projektordners mit ihrem Programm öffnen bzw. im Dateimanager zeigen – für den Projektbrowser von
// ATLAS. Per include! in die Hüllen von ATLAS und der Rahmen-App eingebunden (nach commands.rs: projekt_unterhalb).
//
// Nur innerhalb des gewählten Projektordners (kein „..“, kein absoluter Teilpfad). Geöffnet wird über die
// Shell des Systems (tauri-plugin-opener, unter Windows ShellExecute) – ohne Kommandozeile, damit Zeichen wie „&“
// oder „%“ in Dateinamen nichts auslösen. Es wird nichts geschrieben.

/// Öffnet `pfad` (relativ zu `root`, mit „/“ getrennt) mit dem Standardprogramm des Systems.
#[tauri::command]
async fn projekt_datei_oeffnen(app: tauri::AppHandle, root: String, pfad: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = projekt_unterhalb(&root, &pfad)?;
    if !p.exists() {
        return Err(format!("Nicht gefunden: {}", p.display()));
    }
    app.opener().open_path(p.to_string_lossy().to_string(), None::<&str>).map_err(|e| format!("{}: {}", p.display(), e))
}

/// Zeigt `pfad` (relativ zu `root`) im Dateimanager – den Ordner, in dem die Datei liegt, mit der Datei markiert.
#[tauri::command]
async fn projekt_datei_zeigen(app: tauri::AppHandle, root: String, pfad: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = projekt_unterhalb(&root, &pfad)?;
    if !p.exists() {
        return Err(format!("Nicht gefunden: {}", p.display()));
    }
    app.opener().reveal_item_in_dir(&p).map_err(|e| format!("{}: {}", p.display(), e))
}
