mod common;

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

use rocketdebug_mcp::{handle_line_with, serve, Settings, MAX_BODY_BYTES};
use serde_json::json;

use common::{call_request, demo_project, make_db, parse_response, TempDir};

const GET_HEALTH: &[u8] = b"GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
const GET_UNKNOWN: &[u8] = b"GET /otra HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";

fn start(settings: Settings) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("ligo un puerto efimero");
    let port = listener.local_addr().expect("direccion local").port();
    let _ = std::thread::spawn(move || {
        let _ = serve(listener, settings);
    });
    port
}

#[derive(Debug)]
struct Response {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

impl Response {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn json(&self) -> serde_json::Value {
        parse_response(&self.body)
    }
}

fn parse(raw: &[u8]) -> Response {
    let text = String::from_utf8(raw.to_vec()).expect("la respuesta es UTF-8");
    let (head, body) = text
        .split_once("\r\n\r\n")
        .unwrap_or_else(|| panic!("la respuesta no separa cabecera y cuerpo: {text}"));

    let mut lines = head.split("\r\n");
    let status_line = lines
        .next()
        .unwrap_or_else(|| panic!("sin linea de estado"));
    let status = status_line
        .split(' ')
        .nth(1)
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or_else(|| panic!("la linea de estado no trae codigo: {status_line}"));
    let headers = lines
        .filter_map(|line| {
            line.split_once(':')
                .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        })
        .collect();

    Response {
        status,
        headers,
        body: body.to_string(),
    }
}

fn exchange(port: u16, pieces: &[&[u8]]) -> Response {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("conecto al servidor");
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .expect("plazo de lectura");
    stream
        .set_write_timeout(Some(Duration::from_secs(10)))
        .expect("plazo de escritura");

    for piece in pieces {
        stream.write_all(piece).expect("escribo el trozo");
        stream.flush().expect("vacio el buffer");
        std::thread::sleep(Duration::from_millis(5));
    }

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).expect("leo hasta el cierre");
    parse(&raw)
}

fn request(method: &str, path: &str, body: &str) -> Vec<u8> {
    let mut bytes = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n",
        body.len()
    )
    .into_bytes();
    bytes.extend_from_slice(body.as_bytes());
    bytes
}

#[test]
fn initialize_por_http_contesta_lo_mismo_que_stdio() {
    let settings = Settings::hermetic();
    let port = start(settings.clone());
    let line = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "test", "version": "0"},
        },
    })
    .to_string();

    let request = request("POST", "/mcp", &line);
    let response = exchange(port, &[&request]);

    assert_eq!(response.status, 200);
    assert_eq!(response.header("content-type"), Some("application/json"));
    assert_eq!(
        response.header("connection"),
        Some("close"),
        "una peticion por conexion: no hay keep-alive"
    );

    let value = response.json();
    assert_eq!(value["jsonrpc"], "2.0");
    assert_eq!(value["id"], 1);
    assert_eq!(value["result"]["protocolVersion"], "2024-11-05");
    assert_eq!(value["result"]["serverInfo"]["name"], "rocket_debugger");
    assert_eq!(
        value["result"]["serverInfo"]["version"],
        env!("CARGO_PKG_VERSION")
    );

    assert_eq!(
        response.body,
        handle_line_with(&line, &settings).expect("initialize responde")
    );
}

#[test]
fn health_contesta_200_con_ok_y_su_identidad() {
    let port = start(Settings::hermetic());
    let response = exchange(port, &[GET_HEALTH]);

    assert_eq!(response.status, 200);
    assert_eq!(response.header("content-type"), Some("application/json"));

    let value = response.json();
    assert_eq!(value["ok"], true);
    assert_eq!(value["name"], "rocket_debugger");
    assert_eq!(value["version"], env!("CARGO_PKG_VERSION"));
}

#[test]
fn un_metodo_o_una_ruta_que_no_toca_dan_405_y_404() {
    let port = start(Settings::hermetic());

    let put = request("PUT", "/mcp", "{}");
    let response = exchange(port, &[&put]);
    assert_eq!(response.status, 405);
    assert_eq!(
        response.header("allow"),
        Some("POST"),
        "el 405 dice que metodo si vale"
    );

    let response = exchange(port, &[GET_UNKNOWN]);
    assert_eq!(response.status, 404);
}

#[test]
fn un_cuerpo_de_mas_de_un_mib_da_413() {
    let port = start(Settings::hermetic());

    let head = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n",
        MAX_BODY_BYTES + 1
    );

    let response = exchange(port, &[head.as_bytes()]);
    assert_eq!(response.status, 413);
}

#[test]
fn una_notificacion_da_202_y_cuerpo_vacio() {
    let port = start(Settings::hermetic());
    let line = json!({"jsonrpc": "2.0", "method": "notifications/initialized"}).to_string();

    let request = request("POST", "/mcp", &line);
    let response = exchange(port, &[&request]);

    assert_eq!(response.status, 202);
    assert!(
        response.body.is_empty(),
        "una notificacion no lleva respuesta, llego {:?}",
        response.body
    );
    assert_eq!(response.header("content-length"), Some("0"));
}

#[test]
fn un_cuerpo_troceado_y_con_acentos_se_atiende_igual() {
    let port = start(Settings::hermetic());
    let line = json!({
        "jsonrpc": "2.0",
        "id": 7,
        "method": "initialize",
        "params": {"clientInfo": {"name": "sesión de José: ñandú"}},
    })
    .to_string();
    let request = request("POST", "/mcp", &line);

    let inside_char = request
        .iter()
        .position(|byte| *byte == 0xC3)
        .expect("el cuerpo lleva acentos")
        + 1;
    let mut pieces: Vec<&[u8]> = Vec::new();
    let mut from = 0;
    for cut in [11usize, 63, inside_char, request.len()] {
        let to = cut.min(request.len());
        if to > from {
            pieces.push(&request[from..to]);
            from = to;
        }
    }

    let response = exchange(port, &pieces);

    assert_eq!(response.status, 200);
    let value = response.json();
    assert_eq!(value["id"], 7);
    assert_eq!(value["result"]["serverInfo"]["name"], "rocket_debugger");
}

#[test]
fn una_tool_por_http_usa_el_entorno_del_servidor() {
    let tmp = TempDir::new("http-db");
    let project = demo_project();
    let db = make_db(
        tmp.path(),
        "demo",
        &[(1, "2026-11-17 10:00:00", project.as_str())],
    );
    let port = start(Settings {
        env_db: Some(db),
        logs: None,
        registry: None,
        workspace: None,
        exec: None,
        studio_url: None,
    });

    let line = call_request(3, "list_robots", json!({}));
    let request = request("POST", "/mcp", &line);
    let response = exchange(port, &[&request]);

    assert_eq!(response.status, 200);
    let value = response.json();
    assert_eq!(value["id"], 3);
    let text = value["result"]["content"][0]["text"]
        .as_str()
        .expect("la tool devuelve texto");
    assert!(text.contains("demo"), "el listado dice el robot:\n{text}");
}

fn start_ui(nombre: &str) -> (TempDir, u16) {
    let tmp = TempDir::new(nombre);
    let db = make_db(
        tmp.path(),
        "demo",
        &[(1, "2026-11-17 10:00:00", demo_project().as_str())],
    );
    let mut settings = Settings::hermetic();
    settings.env_db = Some(db);
    (tmp, start(settings))
}

const GET_RAIZ: &[u8] = b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
const GET_REVIEW: &[u8] = b"GET /api/review HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
const GET_PACK: &[u8] = b"GET /api/pack?robot=demo HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
const GET_PACK_SIN_ROBOT: &[u8] = b"GET /api/pack HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
const POST_REVIEW: &[u8] =
    b"POST /api/review HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 2\r\n\r\n{}";

#[test]
fn la_raiz_sirve_la_pagina_de_la_ui() {
    let (_tmp, port) = start_ui("uiraiz");
    let response = exchange(port, &[GET_RAIZ]);
    assert_eq!(response.status, 200);
    let tipo = response.header("Content-Type").unwrap_or_default();
    assert!(tipo.starts_with("text/html"), "content-type: {tipo}");
    let cuerpo = &response.body;
    assert!(
        cuerpo.to_ascii_lowercase().contains("<!doctype html"),
        "no parece una pagina HTML"
    );
    assert!(
        cuerpo.contains("/app.js") && cuerpo.contains("/app.css"),
        "la pagina carga sus assets por separado (CSP sin unsafe-inline)"
    );
    assert!(
        !cuerpo.contains("unsafe-inline"),
        "la CSP no puede permitir scripts inline"
    );

    let js = exchange(port, &[b"GET /app.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"]);
    assert_eq!(js.status, 200);
    assert_eq!(
        js.header("Content-Type"),
        Some("text/javascript; charset=utf-8")
    );
    assert!(
        js.body.contains("/api/review"),
        "el JS es el que pide la API"
    );

    let css = exchange(port, &[b"GET /app.css HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"]);
    assert_eq!(css.status, 200);
    assert_eq!(css.header("Content-Type"), Some("text/css; charset=utf-8"));
}

#[test]
fn api_review_devuelve_filas_y_totales() {
    let (_tmp, port) = start_ui("uiapi");
    let response = exchange(port, &[GET_REVIEW]);
    assert_eq!(response.status, 200);
    assert_eq!(response.header("Content-Type"), Some("application/json"));
    let cuerpo: serde_json::Value = serde_json::from_str(&response.body).expect("json valido");
    assert_eq!(cuerpo["totals"]["robots"], 1, "{cuerpo}");
    let filas = cuerpo["rows"].as_array().expect("rows es un array");
    assert_eq!(filas.len(), 1, "{cuerpo}");
    assert_eq!(filas[0]["robot"], "demo", "{cuerpo}");
}

#[test]
fn api_pack_devuelve_el_markdown_y_exige_robot() {
    let (_tmp, port) = start_ui("uipack");
    let response = exchange(port, &[GET_PACK]);
    assert_eq!(response.status, 200);
    let tipo = response.header("Content-Type").unwrap_or_default();
    assert!(tipo.starts_with("text/plain"), "content-type: {tipo}");
    assert!(response.body.contains("# demo"), "{}", response.body);

    let sin = exchange(port, &[GET_PACK_SIN_ROBOT]);
    assert_eq!(sin.status, 400, "{}", sin.body);
}

#[test]
fn api_review_solo_atiende_get() {
    let (_tmp, port) = start_ui("uimetodo");
    let response = exchange(port, &[POST_REVIEW]);
    assert_eq!(response.status, 405);
}

#[test]
fn con_studio_url_la_raiz_redirige_y_inbox_conserva_la_bandeja() {
    let mut settings = Settings::hermetic();
    settings.studio_url = Some("http://127.0.0.1:8766".to_string());
    let port = start(settings);

    let root = exchange(
        port,
        &[b"GET /?robot=demo&db=demo%5Crobot.db HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
    );
    assert_eq!(root.status, 302);
    assert_eq!(
        root.header("Location"),
        Some("http://127.0.0.1:8766/?robot=demo&db=demo%5Crobot.db")
    );

    let studio = exchange(
        port,
        &[b"GET /studio?robot=demo HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
    );
    assert_eq!(studio.status, 302);
    assert_eq!(
        studio.header("Location"),
        Some("http://127.0.0.1:8766/?robot=demo")
    );

    let inbox = exchange(port, &[b"GET /inbox HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"]);
    assert_eq!(inbox.status, 200);
    assert!(inbox.body.contains("Bandeja de entrada"));

    let health = exchange(port, &[GET_HEALTH]).json();
    assert_eq!(health["studio_url"], "http://127.0.0.1:8766");
}

#[test]
fn ruta_studio_sin_configurar_devuelve_503() {
    let port = start(Settings::hermetic());
    let response = exchange(port, &[b"GET /studio HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"]);
    assert_eq!(response.status, 503);
}

#[test]
fn api_desktop_sirve_proyecto_robot_y_prompt() {
    let (_tmp, port) = start_ui("uidesktop");
    let proj = exchange(
        port,
        &[b"GET /api/desktop/project HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
    );
    assert_eq!(proj.status, 200, "{}", proj.body);
    let proj_json = proj.json();
    assert_eq!(proj_json["totals"]["robots"], 1);
    assert!(proj_json["guides"]["LINEA_COLISION"].is_object());

    let robot = exchange(
        port,
        &[b"GET /api/desktop/robot?robot=demo HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
    );
    assert_eq!(robot.status, 200, "{}", robot.body);
    let robot_json = robot.json();
    assert_eq!(robot_json["name"], "demo");
    assert!(robot_json["tree"].is_array());

    let body = json!({
        "scope": "robot",
        "robot": "demo",
        "include_context_pack": true,
    })
    .to_string();
    let req = request("POST", "/api/desktop/prompt", &body);
    let prompt = exchange(port, &[&req]);
    assert_eq!(prompt.status, 200, "{}", prompt.body);
    let md = prompt.json()["markdown"].as_str().unwrap_or("").to_string();
    assert!(md.contains("# Diagnostico Rocketbot"));
    assert!(md.contains("## Context Pack"));
}
