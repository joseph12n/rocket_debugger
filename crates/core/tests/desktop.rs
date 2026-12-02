use std::path::Path;

use base64::Engine;
use rocketdebug_core::desktop::{
    build_prompt, diff_snapshots, load_project, load_robot, PromptRequest,
};
use rusqlite::Connection;
use serde_json::json;
use tempfile::TempDir;

fn encode(value: &serde_json::Value) -> String {
    base64::engine::general_purpose::STANDARD.encode(value.to_string().as_bytes())
}

fn create_fixture_db(dir: &Path) -> std::path::PathBuf {
    let db_path = dir.join("robot.db");
    let conn = Connection::open(&db_path).expect("creo db");
    conn.execute(
        "CREATE TABLE bots (id INTEGER PRIMARY KEY, name TEXT, data TEXT, created_at TEXT)",
        [],
    )
    .expect("tabla bots");

    let main_v1 = json!({
        "project": {
            "profile": { "name": "main", "description": "Orquestador principal" },
            "modules": [],
            "vars": [
                { "name": "api_key", "data": "supersecreto123", "defaultValue": "supersecreto123", "type": "string", "category": "CREDS" },
                { "name": "correo", "data": "usuario@ejemplo.com", "defaultValue": "", "type": "string", "category": "CFG" },
                { "name": "sin_uso", "data": "hola", "defaultValue": "", "type": "string", "category": "TMP" }
            ],
            "commands": [
                {
                    "id": "tc-1",
                    "line": 1,
                    "father": "trycatch",
                    "group": "logic",
                    "command": "",
                    "description": "Bloque raiz",
                    "children": [
                        {
                            "id": "sub-1",
                            "line": "1.1",
                            "father": "execRocketBotDB",
                            "group": "system",
                            "command": "sub_ok",
                            "description": "Llama subrobot valido",
                            "children": [],
                            "else": []
                        },
                        {
                            "id": "sub-2",
                            "line": "1.2",
                            "father": "execRocketBotDB",
                            "group": "system",
                            "command": "sub_faltante",
                            "description": "Llama subrobot inexistente",
                            "children": [],
                            "else": []
                        }
                    ],
                    "else": [
                        {
                            "id": "stop-1",
                            "line": "1.3",
                            "father": "stop_all",
                            "group": "system",
                            "command": "",
                            "description": "Detiene sin log",
                            "children": [],
                            "else": []
                        }
                    ]
                },
                {
                    "id": "wait-1",
                    "line": 2,
                    "father": "wait",
                    "group": "system",
                    "command": "20",
                    "description": "Espera larga",
                    "children": [],
                    "else": []
                }
            ]
        }
    });

    let main_v2 = json!({
        "project": {
            "profile": { "name": "main", "description": "Orquestador principal v2" },
            "modules": [],
            "vars": [
                { "name": "api_key", "data": "supersecreto123", "defaultValue": "supersecreto123", "type": "string", "category": "CREDS" },
                { "name": "correo", "data": "usuario@ejemplo.com", "defaultValue": "", "type": "string", "category": "CFG" },
                { "name": "sin_uso", "data": "hola", "defaultValue": "", "type": "string", "category": "TMP" }
            ],
            "commands": [
                {
                    "id": "tc-1",
                    "line": 1,
                    "father": "trycatch",
                    "group": "logic",
                    "command": "",
                    "description": "Bloque raiz",
                    "children": [
                        {
                            "id": "sub-1",
                            "line": "1.1",
                            "father": "execRocketBotDB",
                            "group": "system",
                            "command": "sub_ok",
                            "description": "Llama subrobot valido",
                            "children": [],
                            "else": []
                        },
                        {
                            "id": "sub-2",
                            "line": "1.2",
                            "father": "execRocketBotDB",
                            "group": "system",
                            "command": "sub_faltante",
                            "description": "Llama subrobot inexistente",
                            "children": [],
                            "else": []
                        }
                    ],
                    "else": [
                        {
                            "id": "stop-1",
                            "line": "1.3",
                            "father": "stop_all",
                            "group": "system",
                            "command": "",
                            "description": "Detiene sin log",
                            "children": [],
                            "else": []
                        }
                    ]
                },
                {
                    "id": "wait-1",
                    "line": 2,
                    "father": "wait",
                    "group": "system",
                    "command": "30",
                    "description": "Espera mas larga",
                    "children": [],
                    "else": []
                }
            ]
        }
    });

    let sub_ok = json!({
        "project": {
            "profile": { "name": "sub_ok", "description": "Subrobot valido" },
            "modules": [],
            "vars": [],
            "commands": [
                {
                    "id": "web-1",
                    "line": 1,
                    "father": "openbrowser",
                    "group": "web",
                    "command": "{\"url\":\"https://example.com\",\"contact\":\"ana@empresa.com\"}",
                    "description": "Abre portal",
                    "children": [],
                    "else": []
                }
            ]
        }
    });

    conn.execute(
        "INSERT INTO bots (id, name, data, created_at) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![1, "main", encode(&main_v1), "2026-11-18 10:00:00"],
    )
    .expect("main v1");
    conn.execute(
        "INSERT INTO bots (id, name, data, created_at) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![2, "main", encode(&main_v2), "2026-11-18 11:00:00"],
    )
    .expect("main v2");
    conn.execute(
        "INSERT INTO bots (id, name, data, created_at) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![3, "sub_ok", encode(&sub_ok), "2026-11-18 11:05:00"],
    )
    .expect("sub_ok");

    db_path
}

#[test]
fn load_project_unifica_reglas_y_guias_de_diagnostico() {
    let tmp = TempDir::new().expect("tmpdir");
    let db = create_fixture_db(tmp.path());
    let proj = load_project(&db, None).expect("carga proyecto");

    assert_eq!(proj.totals.robots, 2);
    assert!(proj.guides.contains_key("SUBROBOT_INEXISTENTE"));
    assert!(proj.guides.contains_key("CATCH_SIN_LOG"));
    assert!(proj.guides.contains_key("SECRETO_LITERAL"));
    assert!(proj.guides.contains_key("COMANDO_RIESGOSO"));

    let rule_ids: Vec<&str> = proj.findings.iter().map(|f| f.rule_id.as_str()).collect();
    assert!(rule_ids.contains(&"SUBROBOT_INEXISTENTE"), "{rule_ids:?}");
    assert!(rule_ids.contains(&"CATCH_SIN_LOG"), "{rule_ids:?}");
    assert!(rule_ids.contains(&"SECRETO_LITERAL"), "{rule_ids:?}");
    assert!(rule_ids.contains(&"ESPERA_FIJA"), "{rule_ids:?}");
    assert!(rule_ids.contains(&"COMANDO_RIESGOSO"), "{rule_ids:?}");
}

#[test]
fn load_robot_redacta_credenciales_y_emails_y_arma_arbol() {
    let tmp = TempDir::new().expect("tmpdir");
    let db = create_fixture_db(tmp.path());

    let main = load_robot(&db, "main", None, None).expect("carga main");
    assert_eq!(main.versions.len(), 2);
    assert_eq!(main.snapshot_id, 2);
    assert_eq!(main.subrobots, vec!["sub_faltante", "sub_ok"]);
    let api_var = main
        .vars
        .iter()
        .find(|v| v.name == "api_key")
        .expect("api_key");
    assert!(api_var.redacted);
    assert_ne!(api_var.value.as_deref(), Some("supersecreto123"));

    let sub = load_robot(&db, "sub_ok", None, None).expect("carga sub_ok");
    assert_eq!(sub.tree.len(), 1);
    assert!(!sub.tree[0].params.contains("ana@empresa.com"));
}

#[test]
fn diff_snapshots_y_build_prompt_son_directos_y_redactados() {
    let tmp = TempDir::new().expect("tmpdir");
    let db = create_fixture_db(tmp.path());

    let diff = diff_snapshots(&db, "main", 1, 2).expect("diff");
    assert_eq!(diff.changes.len(), 1);
    assert_eq!(diff.changes[0].kind, "changed");
    assert_eq!(diff.changes[0].before.as_deref(), Some("20"));
    assert_eq!(diff.changes[0].after.as_deref(), Some("30"));

    let prompt = build_prompt(
        &db,
        &PromptRequest {
            scope: "robot".to_string(),
            robot: Some("main".to_string()),
            rule_id: None,
            line: None,
            command_id: None,
            logs_dir: None,
            include_context_pack: true,
        },
    )
    .expect("prompt");
    assert!(prompt.contains("# Diagnostico Rocketbot"));
    assert!(prompt.contains("SUBROBOT_INEXISTENTE"));
    assert!(prompt.contains("## Context Pack"));
    assert!(!prompt.contains("supersecreto123"));
    assert!(!prompt.to_ascii_lowercase().contains("actua como"));
}
