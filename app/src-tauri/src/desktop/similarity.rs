//! Score a single bounded project snapshot. Only the read-only word table is cached.
use super::{
    Desktop, Result,
    addons::{client, json_body},
    message,
};
use serde_json::{Value, json};
use std::{collections::HashMap, path::Path, sync::OnceLock};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

const WIDTH: usize = 256;
const ROWS: usize = 29528;
struct Potion {
    vocab: HashMap<String, usize>,
    bytes: Vec<u8>,
    start: usize,
}
static TABLE: OnceLock<Potion> = OnceLock::new();
impl Potion {
    fn load(dir: &Path) -> Result<Self> {
        let bytes = std::fs::read(dir.join("model.safetensors")).map_err(message)?;
        let words = std::fs::read_to_string(dir.join("vocab.txt")).map_err(message)?;
        let vocab: HashMap<_, _> = words
            .lines()
            .enumerate()
            .map(|(i, w)| (w.to_owned(), i))
            .collect();
        if bytes.len() != 88 + ROWS * WIDTH * 4
            || vocab.len() != ROWS
            || bytes[..8] != 80u64.to_le_bytes()
        {
            return Err("Unexpected memory model. Run desktop setup again.".into());
        }
        let header: Value = serde_json::from_slice(&bytes[8..88]).map_err(message)?;
        let embedding = &header["embeddings"];
        if embedding["dtype"] != "F32"
            || embedding["shape"] != json!([ROWS, WIDTH])
            || embedding["data_offsets"] != json!([0, ROWS * WIDTH * 4])
        {
            return Err("Unexpected memory tensor.".into());
        }
        Ok(Self {
            bytes,
            start: 88,
            vocab,
        })
    }
    // English word pieces. Ignore punctuation, special tokens, and unknown words.
    fn encode(&self, text: &str) -> Vec<f32> {
        let mut vector = vec![0.; WIDTH];
        for word in text
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty() && w.len() <= 100)
        {
            let mut pieces = Vec::new();
            let mut pos = 0;
            while pos < word.len() {
                let Some((end, row)) = (pos + 1..=word.len())
                    .rev()
                    .filter(|&i| word.is_char_boundary(i))
                    .find_map(|end| {
                        let token = &word[pos..end];
                        let index = if pos == 0 {
                            self.vocab.get(token)
                        } else {
                            self.vocab.get(&format!("##{token}"))
                        };
                        index.map(|&row| (end, row))
                    })
                else {
                    pieces.clear();
                    break;
                };
                pieces.push(row);
                pos = end;
            }
            for row in pieces {
                let base = self.start + row * WIDTH * 4;
                for (out, bytes) in vector
                    .iter_mut()
                    .zip(self.bytes[base..base + WIDTH * 4].chunks_exact(4))
                {
                    *out += f32::from_le_bytes(bytes.try_into().unwrap());
                }
            }
        }
        vector
    }
    fn score(&self, query: &str, items: &[String]) -> Result<Vec<f32>> {
        let q = self.encode(query);
        items
            .iter()
            .map(|text| cosine(&q, &self.encode(text)))
            .collect()
    }
}
fn cosine(q: &[f32], v: &[f32]) -> Result<f32> {
    if q.is_empty() || q.len() > 8192 || q.len() != v.len() {
        return Err("Inconsistent embedding dimensions.".into());
    }
    let mut dot = 0.;
    let mut x = 0.;
    let mut y = 0.;
    for (&a, &b) in q.iter().zip(v) {
        dot += a * b;
        x += a * a;
        y += b * b;
    }
    let length = (x * y).sqrt();
    if !length.is_finite() || !dot.is_finite() {
        return Err("Invalid embedding.".into());
    }
    Ok(if length > 0. {
        (dot / length).clamp(-1., 1.)
    } else {
        0.
    })
}

fn unpack(mut data: Value, ollama: bool, count: usize) -> Result<Vec<Vec<f32>>> {
    let bad = "Unexpected embedding response.";
    let mut output = vec![vec![]; count];
    let entries = data[if ollama { "embeddings" } else { "data" }]
        .as_array_mut()
        .ok_or(bad)?;
    if entries.len() != count {
        return Err(bad.into());
    }
    for (i, item) in entries.iter_mut().enumerate() {
        let (index, values) = if ollama {
            (i, item.take())
        } else {
            (
                item["index"].as_u64().ok_or(bad)? as usize,
                item["embedding"].take(),
            )
        };
        let slot = output.get_mut(index).ok_or(bad)?;
        if !slot.is_empty() {
            return Err(bad.into());
        }
        *slot = serde_json::from_value(values).map_err(|_| bad)?;
        if slot.is_empty() || slot.len() > 8192 {
            return Err(bad.into());
        }
    }
    Ok(output)
}
fn endpoint(provider: &str, model: &str) -> Result<&'static str> {
    if model.is_empty()
        || model.len() > 120
        || model.to_lowercase().contains("cloud")
        || !model
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_:./".contains(&c))
    {
        return Err("Choose an installed local embedding model.".into());
    }
    match provider {
        "ollama" => Ok("http://127.0.0.1:11434/api/embed"),
        "lmstudio" => Ok("http://127.0.0.1:1234/v1/embeddings"),
        _ => Err("Unknown memory provider.".into()),
    }
}
async fn remote(
    url: &str,
    model: &str,
    query: String,
    items: Vec<String>,
    active: impl Fn() -> bool,
) -> Result<Vec<f32>> {
    let http = client(12)?;
    let ollama = url.ends_with("/api/embed");
    if let Some(base) = url.strip_suffix("/api/embed") {
        let meta = json_body(
            http.post(format!("{base}/api/show"))
                .json(&json!({"model":model})),
        )
        .await?;
        if meta.get("remote_host").is_some()
            || !meta["capabilities"]
                .as_array()
                .is_some_and(|a| a.iter().any(|c| c == "embedding"))
        {
            return Err("Select a local model with embedding support.".into());
        }
    }
    let mut result = Vec::new();
    let mut q = None;
    for batch in items.chunks(8) {
        if !active() {
            return Err("Session ended.".into());
        }
        let first = q.is_none();
        let mut input = Vec::new();
        if first {
            input.push(&query);
        }
        input.extend(batch);
        let body = json_body(http.post(url).json(&json!({"model":model,"input":input}))).await?;
        let mut vectors = unpack(body, ollama, input.len())?.into_iter();
        if first {
            q = vectors.next();
        }
        for vector in vectors {
            result.push(cosine(q.as_ref().ok_or("Missing query vector.")?, &vector)?);
        }
    }
    Ok(result)
}
#[tauri::command]
pub async fn desktop_similarity(
    app: AppHandle,
    desktop: State<'_, Desktop>,
    provider: String,
    model: String,
    query: String,
    items: Vec<String>,
    key: Option<String>,
) -> Result<Vec<f32>> {
    if items.is_empty()
        || items.len() > 250
        || query.trim().is_empty()
        || query.len() > 1500
        || items.iter().any(|s| s.len() > 3000)
    {
        return Err("Invalid search size.".into());
    }
    if provider == "builtin" {
        let dir = desktop.cache.join("potion");
        return tokio::task::spawn_blocking(move || {
            if TABLE.get().is_none() {
                let _ = TABLE.set(Potion::load(&dir)?);
            }
            TABLE.get().ok_or("Missing model.")?.score(&query, &items)
        })
        .await
        .map_err(message)?;
    }
    let url = endpoint(&provider, &model)?;
    let Some(key) = key else {
        // A provider health check is restricted to public sample text.
        return remote(url, &model, "car".into(), vec!["vehicle".into()], || true).await;
    };
    let active = || {
        desktop
            .session
            .lock()
            .is_ok_and(|session| session.as_ref().is_some_and(|s| s.key == key))
    };
    if !active() {
        return Err("Session ended.".into());
    }
    let count = items.len();
    let question = format!(
        "Send this search and {count} saved items from the current project to {url}? A local server may forward or store these texts. Cancel to search inside FastTalk."
    );
    let allow = tokio::task::spawn_blocking(move || {
        app.dialog()
            .message(question)
            .title("Use local embedding service?")
            .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
            .blocking_show()
    })
    .await
    .map_err(message)?;
    if !allow || !active() {
        return Err("External search cancelled.".into());
    }
    tokio::time::timeout(
        std::time::Duration::from_secs(30),
        remote(url, &model, query, items, active),
    )
    .await
    .map_err(|_| "Embedding service timed out.")?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checks_shape_and_reorders_api_batches() {
        assert_eq!(
            unpack(
                json!({"data":[{"index":1,"embedding":[0,1]},{"index":0,"embedding":[1,0]}]}),
                false,
                2
            )
            .unwrap()[0],
            vec![1., 0.]
        );
        assert!(
            unpack(
                json!({"data":[{"index":0,"embedding":[1]},{"index":0,"embedding":[2]}]}),
                false,
                2
            )
            .is_err()
        );
        assert_eq!(
            unpack(json!({"embeddings":[[1,2]]}), true, 1).unwrap()[0],
            vec![1., 2.]
        );
        assert!(unpack(json!({"embeddings":[[]]}), true, 1).is_err());
        assert!(cosine(&[1.], &[1., 0.]).is_err());
        assert!(endpoint("custom", "ok").is_err());
        assert!(endpoint("ollama", "cloud:text").is_err());
    }
    #[tokio::test]
    async fn local_embedding_adapters() {
        use std::{
            io::{Read, Write},
            net::TcpListener,
            time::Duration,
        };
        for ollama in [true, false] {
            let socket = TcpListener::bind("127.0.0.1:0").unwrap();
            let route = if ollama {
                "/api/embed"
            } else {
                "/v1/embeddings"
            };
            let url = format!("http://{}{route}", socket.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                for path in if ollama {
                    vec!["/api/show", route]
                } else {
                    vec![route]
                } {
                    let (mut client, _) = socket.accept().unwrap();
                    client
                        .set_read_timeout(Some(Duration::from_secs(3)))
                        .unwrap();
                    let mut request = Vec::new();
                    let mut buffer = [0; 4096];
                    let input = loop {
                        let n = client.read(&mut buffer).unwrap();
                        assert!(n > 0);
                        request.extend_from_slice(&buffer[..n]);
                        if let Some((headers, body)) =
                            String::from_utf8_lossy(&request).split_once("\r\n\r\n")
                            && let Ok(data) = serde_json::from_str::<Value>(body)
                        {
                            assert!(headers.starts_with(&format!("POST {path} ")));
                            break data;
                        }
                    };
                    assert_eq!(input["model"], "local-model");
                    let data=if path=="/api/show"{json!({"capabilities":["embedding"]})}
                    else{
                        assert_eq!(input["input"],json!(["flight","tickets","lunch"]));
                        if ollama{json!({"embeddings":[[0,1],[0,2],[1,0]]})}
                        else{json!({"data":[{"index":2,"embedding":[1,0]},{"index":1,"embedding":[0,2]},{"index":0,"embedding":[0,1]}]})}
                    }.to_string();
                    write!(
                        client,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        data.len(),
                        data
                    )
                    .unwrap();
                }
            });
            assert_eq!(
                remote(
                    &url,
                    "local-model",
                    "flight".into(),
                    vec!["tickets".into(), "lunch".into()],
                    || true
                )
                .await
                .unwrap(),
                vec![1., 0.]
            );
            server.join().unwrap();
        }
    }
    #[test]
    #[ignore = "requires the checked desktop model"]
    fn offline_search() {
        let table =
            Potion::load(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.cache/potion"))
                .unwrap();
        for (q, note) in [
            ("car repair", "Vehicle mechanic on Friday"),
            ("flight", "Plane tickets to London"),
            ("doctor", "Appointment with the physician"),
            ("shipment", "Parcel tracking number"),
            ("invoice", "Billing receipt"),
        ] {
            let scores = table
                .score(
                    q,
                    &[
                        note.into(),
                        "Buy strawberries".into(),
                        "Review the release build".into(),
                    ],
                )
                .unwrap();
            println!("{q}: {scores:?}");
            assert!(scores[0] > scores[1] && scores[0] > scores[2]);
        }
    }
}
