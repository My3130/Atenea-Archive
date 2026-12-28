// ============================================================================
// LIB.RS - Backend Tauri v2 de Atenea (v0.2.7)
// - Comando open_external blindado (sin cmd.exe, anti-RCE y anti-UNC)
// - Validación estricta con std::path::Path y extensiones canónicas
// - Consulta segura a Supabase con credenciales de entorno en tiempo de compilación
// - Motor Nativo Google Books Híbrido: Anónimo por IP o con Clave Personal Opcional
// ============================================================================

use std::path::Path;
use std::time::Duration;
use tauri_plugin_opener::OpenerExt;

// ----------------------------------------------------------------------------
// 1. APERTURA SEGURA DE ARCHIVOS LOCALES Y ENLACES WEB
// ----------------------------------------------------------------------------
#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let clean = url.trim().trim_matches('"').trim_matches('\'').trim();

    if clean.is_empty() {
        return Err("La ruta o URL proporcionada está vacía.".into());
    }

    // A) RECURSOS WEB (HTTP / HTTPS)
    if clean.starts_with("http://") || clean.starts_with("https://") {
        if clean.chars().any(|c| c.is_control()) {
            return Err("La URL contiene caracteres no válidos.".into());
        }

        app.opener()
            .open_url(clean, None::<&str>)
            .map_err(|e| format!("Error al abrir enlace en el navegador: {}", e))?;

        return Ok(());
    }

    // B) FILTRO DE SEGURIDAD CONTRA RUTAS DE RED (ANTI-UNC / ANTI-NTLM THEFT)
    if clean.starts_with(r"\\") || clean.starts_with("//") || clean.to_lowercase().starts_with("file:") {
        return Err("Por seguridad, no se permiten rutas de red remotas ni esquemas especiales.".into());
    }

    let path = Path::new(clean);

    // C) COMPROBACIÓN FÍSICA EN EL SISTEMA DE ARCHIVOS
    if !path.exists() {
        return Err(format!("El archivo local no existe en la ruta: {}", clean));
    }

    if !path.is_file() {
        return Err("La ruta especificada no corresponde a un archivo válido.".into());
    }

    // D) RESOLUCIÓN CANÓNICA Y NORMALIZACIÓN DE RUTA
    let canonical_path = std::fs::canonicalize(path)
        .map_err(|e| format!("No se pudo validar la ruta del archivo: {}", e))?;

    // E) VALIDACIÓN ESTRICTA DE EXTENSIONES PERMITIDAS
    let ext = canonical_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    let allowed_extensions = [
        // Documentos y libros
        "pdf", "epub", "mobi", "txt", "cbr", "cbz",
        // Audio
        "mp3", "flac", "wav", "ogg", "m4a",
        // Video
        "mp4", "mkv", "avi", "mov", "webm",
        // Imágenes
        "jpg", "jpeg", "png", "webp"
    ];

    if !allowed_extensions.contains(&ext.as_str()) {
        return Err(format!(
            "La extensión '.{}' no está permitida. Por seguridad solo se admiten documentos culturales o multimedia.",
            ext
        ));
    }

    let target_path_str = canonical_path.to_string_lossy();
    let clean_target_str = target_path_str.trim_start_matches(r"\\?\");

    // F) APERTURA CON EL LECTOR DEL SISTEMA
    app.opener()
        .open_path(clean_target_str, None::<&str>)
        .map_err(|e| format!("Error al abrir el archivo con el lector del sistema: {}", e))?;

    Ok(())
}

// ----------------------------------------------------------------------------
// 2. CONSULTA SEGURA A SUPABASE VÍA RPC (INSENSIBLE A TILDES)
// ----------------------------------------------------------------------------
#[tauri::command]
async fn search_supabase_catalog(
    query: String,
    creator: Option<String>,
    is_isbn: bool,
) -> Result<String, String> {
    const SUPABASE_URL: &str = "https://pkwriwasentlhuzzueht.supabase.co";
    // Clave anónima leída en tiempo de compilación desde .env
    const SUPABASE_ANON_KEY: &str = env!("SUPABASE_ANON_KEY");

    let clean_q = query.trim();
    if clean_q.is_empty() {
        return Ok("[]".to_string());
    }

    let payload = if is_isbn {
        serde_json::json!({
            "p_isbn": clean_q,
            "p_title": null,
            "p_author": null
        })
    } else {
        let clean_c = creator.as_deref().unwrap_or("").trim();
        serde_json::json!({
            "p_isbn": null,
            "p_title": clean_q,
            "p_author": if clean_c.is_empty() { None } else { Some(clean_c) }
        })
    };

    let endpoint = format!("{}/rest/v1/rpc/buscar_catalogo", SUPABASE_URL);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let response = client
        .post(&endpoint)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", SUPABASE_ANON_KEY))
        .header("Content-Type", "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Fallo de conexión con catálogo: {}", e))?;

    if response.status().is_success() {
        let body = response.text().await.map_err(|e| e.to_string())?;
        Ok(body)
    } else {
        let status = response.status();
        let err_text = response.text().await.unwrap_or_default();
        Err(format!("Supabase respondió con estado: {} - {}", status, err_text))
    }
}

// ----------------------------------------------------------------------------
// 3. CONSULTA NATIVA A GOOGLE BOOKS (ANÓNIMA O CON CLAVE PERSONAL OPCIONAL)
// ----------------------------------------------------------------------------
#[tauri::command]
async fn search_google_books(
    query: String,
    creator: Option<String>,
    publisher: Option<String>,
    is_isbn: bool,
    api_key: Option<String>,
) -> Result<String, String> {
    let clean_q = query.trim();
    if clean_q.is_empty() {
        return Ok("{\"items\":[]}".to_string());
    }

    let search_q = if is_isbn {
        format!("isbn:{}", clean_q)
    } else {
        let mut q = clean_q.to_string();
        if let Some(ref c) = creator {
            let clean_c = c.trim();
            if !clean_c.is_empty() {
                q.push_str(&format!(" inauthor:{}", clean_c));
            }
        }
        if let Some(ref p) = publisher {
            let clean_p = p.trim();
            if !clean_p.is_empty() {
                q.push_str(&format!(" inpublisher:{}", clean_p));
            }
        }
        q
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("AteneaCulturalApp/2.0 (contacto@atenea.local)")
        .build()
        .map_err(|e| e.to_string())?;

    let mut query_params: Vec<(&str, String)> = vec![
        ("q", search_q),
        ("maxResults", "25".to_string()),
    ];

    if let Some(ref key) = api_key {
        let clean_key = key.trim();
        if !clean_key.is_empty() {
            query_params.push(("key", clean_key.to_string()));
        }
    }

    let response = client
        .get("https://www.googleapis.com/books/v1/volumes")
        .query(&query_params)
        .send()
        .await
        .map_err(|e| format!("Fallo de conexión con Google Books: {}", e))?;

    if response.status().is_success() {
        let body = response.text().await.map_err(|e| e.to_string())?;
        Ok(body)
    } else {
        Err(format!("Google Books respondió con estado: {}", response.status()))
    }
}

// ----------------------------------------------------------------------------
// 3B. BÚSQUEDA SEGURA DE PREVIEWS DE 30S EN ITUNES (SIN CORS Y CON VALIDACIÓN)
// ----------------------------------------------------------------------------
fn is_allowed_itunes_audio_url(url: &str) -> bool {
    if let Some(rest) = url.strip_prefix("https://") {
        let host = rest.split('/').next().unwrap_or("").to_lowercase();
        return host == "audio-ssl.itunes.apple.com" || host.ends_with(".mzstatic.com");
    }
    false
}

fn extract_itunes_tracks(items: &[serde_json::Value]) -> Vec<serde_json::Value> {
    let mut out = Vec::new();
    for item in items {
        let kind = item.get("wrapperType").and_then(|v| v.as_str()).unwrap_or("");
        if kind != "track" {
            continue;
        }
        let preview = item.get("previewUrl").and_then(|v| v.as_str()).unwrap_or("");
        if !is_allowed_itunes_audio_url(preview) {
            continue;
        }
        let track_name = item.get("trackName").and_then(|v| v.as_str()).unwrap_or("Pista");
        let artist_name = item.get("artistName").and_then(|v| v.as_str()).unwrap_or("");
        let track_num = item.get("trackNumber").and_then(|v| v.as_u64()).unwrap_or((out.len() + 1) as u64);
        out.push(serde_json::json!({
            "trackNumber": track_num,
            "trackName": track_name,
            "artistName": artist_name,
            "previewUrl": preview
        }));
    }
    out
}

#[tauri::command]
async fn fetch_itunes_album_previews(
    album_title: String,
    artist: Option<String>,
) -> Result<String, String> {
    let clean_album = album_title.trim();
    if clean_album.is_empty() {
        return Ok("[]".to_string());
    }
    let clean_artist = artist.as_deref().unwrap_or("").trim();
    let term = if clean_artist.is_empty() {
        clean_album.to_string()
    } else {
        format!("{} {}", clean_artist, clean_album)
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("AteneaArchive/0.3 (contacto@atenea.local)")
        .build()
        .map_err(|e| e.to_string())?;

    // 1. Buscar álbum coincidente
    let album_resp = client
        .get("https://itunes.apple.com/search")
        .query(&[
            ("term", term.as_str()),
            ("entity", "album"),
            ("media", "music"),
            ("limit", "6"),
        ])
        .send()
        .await
        .map_err(|e| format!("Fallo de conexión con iTunes: {}", e))?;

    if album_resp.status().is_success() {
        if let Ok(json) = album_resp.json::<serde_json::Value>().await {
            if let Some(results) = json.get("results").and_then(|v| v.as_array()) {
                let target_album_low = clean_album.to_lowercase();
                let target_artist_low = clean_artist.to_lowercase();

                let best_album = results.iter().max_by_key(|a| {
                    let name = a.get("collectionName").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let art = a.get("artistName").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let mut score: i32 = 0;
                    if name == target_album_low { score += 50; }
                    else if name.contains(&target_album_low) || target_album_low.contains(&name) { score += 20; }
                    if !target_artist_low.is_empty() && (art.contains(&target_artist_low) || target_artist_low.contains(&art)) {
                        score += 30;
                    }
                    score
                });

                if let Some(col_id) = best_album.and_then(|a| a.get("collectionId")).and_then(|v| v.as_u64()) {
                    let col_id_str = col_id.to_string();
                    if let Ok(lookup_resp) = client
                        .get("https://itunes.apple.com/lookup")
                        .query(&[
                            ("id", col_id_str.as_str()),
                            ("entity", "song"),
                            ("limit", "30"),
                        ])
                        .send()
                        .await
                    {
                        if lookup_resp.status().is_success() {
                            if let Ok(l_json) = lookup_resp.json::<serde_json::Value>().await {
                                if let Some(l_results) = l_json.get("results").and_then(|v| v.as_array()) {
                                    let tracks = extract_itunes_tracks(l_results);
                                    if !tracks.is_empty() {
                                        return serde_json::to_string(&tracks).map_err(|e| e.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Respaldo directo por canciones si el álbum exacto no tuvo previews
    let song_resp = client
        .get("https://itunes.apple.com/search")
        .query(&[
            ("term", term.as_str()),
            ("entity", "song"),
            ("media", "music"),
            ("limit", "10"),
        ])
        .send()
        .await
        .map_err(|e| format!("Fallo buscando canciones en iTunes: {}", e))?;

    if song_resp.status().is_success() {
        if let Ok(s_json) = song_resp.json::<serde_json::Value>().await {
            if let Some(s_results) = s_json.get("results").and_then(|v| v.as_array()) {
                let tracks = extract_itunes_tracks(s_results);
                return serde_json::to_string(&tracks).map_err(|e| e.to_string());
            }
        }
    }

    Ok("[]".to_string())
}

// ----------------------------------------------------------------------------
// 4. PUNTO DE ENTRADA TAURI V2
// ----------------------------------------------------------------------------
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            open_external,
            search_supabase_catalog,
            search_google_books,
            fetch_itunes_album_previews
        ])
        .run(tauri::generate_context!())
        .expect("error while running atenea application");
}