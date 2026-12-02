use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::analysis::ErrorItem;
use crate::db;
use crate::diff::{self, ChangeKind};
use crate::error::Result;
use crate::guides::{self, RuleGuide};
use crate::pack::{self, DEFAULT_LOG_FILES};
use crate::paths::LocalPaths;
use crate::redact;
use crate::render::estimate_tokens;
use crate::rules::Finding;
use crate::tree;

const RISKY_GROUPS: &[&str] = &[
    "web", "xlsx", "email", "db", "file", "desktop", "windows", "system",
];

const LOG_COMMANDS: &[&str] = &["log_message", "savedatafile"];

#[derive(Debug, Clone, Serialize)]
pub struct DesktopProject {
    pub db_path: String,
    pub db_label: String,
    pub logs_dir: Option<String>,
    pub logs_source: String,
    pub health_score: u8,
    pub totals: ProjectTotals,
    pub robots: Vec<DesktopRobotSummary>,
    pub findings: Vec<DesktopFinding>,
    pub guides: BTreeMap<String, RuleGuide>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectTotals {
    pub robots: usize,
    pub nodes: usize,
    pub live_errors: usize,
    pub actionable: usize,
    pub hygiene: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopRobotSummary {
    pub name: String,
    pub latest_id: i64,
    pub version_count: usize,
    pub latest_at: String,
    pub description: String,
    pub node_count: usize,
    pub live_errors: usize,
    pub actionable: usize,
    pub hygiene: usize,
    pub subrobots: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopFinding {
    pub robot: String,
    pub rule_id: String,
    pub severity: String,
    pub kind: String,
    pub line: String,
    pub command_id: Option<String>,
    pub message: String,
    pub fix: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopRobot {
    pub db_path: String,
    pub db_label: String,
    pub name: String,
    pub snapshot_id: i64,
    pub snapshot_at: String,
    pub description: String,
    pub versions: Vec<DesktopVersion>,
    pub stats: RobotStats,
    pub subrobots: Vec<String>,
    pub modules: Vec<DesktopModule>,
    pub vars: Vec<DesktopVar>,
    pub contracts_out: Vec<DesktopContract>,
    pub contracts_in: Vec<DesktopContract>,
    pub errors: DesktopErrors,
    pub findings: Vec<DesktopFinding>,
    pub tree: Vec<DesktopNode>,
    pub pack_markdown: String,
    pub pack_tokens: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopVersion {
    pub id: i64,
    pub created_at: String,
    pub nodes: usize,
    pub bytes: i64,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RobotStats {
    pub commands: usize,
    pub depth: usize,
    pub vars: usize,
    pub modules: usize,
    pub live_errors: usize,
    pub actionable: usize,
    pub hygiene: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopModule {
    pub name: String,
    pub version: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopVar {
    pub name: String,
    pub var_type: String,
    pub category: String,
    pub value: Option<String>,
    pub default_value: Option<String>,
    pub used: bool,
    pub constant: bool,
    pub disabled: bool,
    pub redacted: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopContract {
    pub peer: String,
    pub line: String,
    pub provided: Vec<String>,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopErrorItem {
    pub line: String,
    pub command: String,
    pub message: String,
    pub occurrences: usize,
    pub signature: String,
    pub version: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopErrors {
    pub live: Vec<DesktopErrorItem>,
    pub payload_changed: Vec<DesktopErrorItem>,
    pub historical: Vec<DesktopErrorItem>,
    pub platform: Vec<DesktopErrorItem>,
    pub noise_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeFlags {
    pub stop_onerror: bool,
    pub run_onerror: bool,
    pub run_when: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopNode {
    pub id: String,
    pub line: String,
    pub cmd: String,
    pub group: String,
    pub option: String,
    pub module_name: String,
    pub module_cmd: String,
    pub subrobot: String,
    pub desc: String,
    pub write_var: String,
    pub params: String,
    pub parsed_params: Option<Value>,
    pub flags: NodeFlags,
    pub has_live_error: bool,
    pub finding_rules: Vec<String>,
    pub children: Vec<DesktopNode>,
    pub else_branch: Vec<DesktopNode>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopDiff {
    pub robot: String,
    pub from_id: i64,
    pub to_id: i64,
    pub summary: String,
    pub changes: Vec<DesktopChange>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopChange {
    pub kind: String,
    pub id: String,
    pub line: String,
    pub command: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PromptRequest {
    pub scope: String,
    pub robot: Option<String>,
    pub rule_id: Option<String>,
    pub line: Option<String>,
    pub command_id: Option<String>,
    pub logs_dir: Option<String>,
    #[serde(default)]
    pub include_context_pack: bool,
}

pub fn resolve_logs_dir(db_path: &Path, explicit: Option<&Path>) -> (Option<PathBuf>, String) {
    if let Some(dir) = explicit {
        if dir.is_dir() {
            return (Some(dir.to_path_buf()), "explicit".to_string());
        }
        return (None, "missing".to_string());
    }
    if let Some(parent) = db_path.parent() {
        for candidate in ["logs", "logs_bot", "log"] {
            let path = parent.join(candidate);
            if path.is_dir() {
                return (Some(path), "auto".to_string());
            }
        }
    }
    (None, "none".to_string())
}

fn mask_text(text: &str) -> String {
    redact::mask_emails(&redact::mask_user_paths(text))
}

fn redact_json_value(value: &Value) -> Value {
    match value {
        Value::String(s) => Value::String(mask_text(s)),
        Value::Array(items) => Value::Array(items.iter().map(redact_json_value).collect()),
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                let next = if redact::is_sensitive_name(k) {
                    match v {
                        Value::String(s) if !s.trim().is_empty() => {
                            Value::String("(oculto)".to_string())
                        }
                        Value::Null => Value::Null,
                        _ => Value::String("(oculto)".to_string()),
                    }
                } else {
                    redact_json_value(v)
                };
                out.insert(k.clone(), next);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

fn redact_params_string(raw: &str) -> (String, Option<Value>) {
    let trimmed = raw.trim();
    if trimmed.starts_with('{') && trimmed.ends_with('}') {
        if let Ok(parsed) = serde_json::from_str::<Value>(trimmed) {
            let safe = redact_json_value(&parsed);
            return (safe.to_string(), Some(safe));
        }
    }
    (mask_text(trimmed), None)
}

fn extra_structural_findings(
    robot_name: &str,
    root: &Value,
    all_robots: &BTreeSet<String>,
    called_by: &BTreeMap<String, usize>,
) -> Vec<DesktopFinding> {
    let mut out = Vec::new();
    let commands = db::commands_of(root);
    let mut declared_modules: BTreeSet<String> = BTreeSet::new();
    if let Some(mods) = root.get("modules").and_then(Value::as_array) {
        for m in mods {
            if let Some(name) = m.get("name").and_then(Value::as_str) {
                let t = name.trim();
                if !t.is_empty() {
                    declared_modules.insert(t.to_ascii_lowercase());
                }
            }
        }
    }

    if commands.is_empty() {
        let g = guides::guide_for("ROBOT_VACIO");
        out.push(DesktopFinding {
            robot: robot_name.to_string(),
            rule_id: "ROBOT_VACIO".to_string(),
            severity: g.severity.to_string(),
            kind: g.kind.to_string(),
            line: String::new(),
            command_id: None,
            message: "el robot no contiene comandos".to_string(),
            fix: g.solution.to_string(),
        });
    }

    let mut risky_count = 0usize;
    let mut used_modules: BTreeSet<String> = BTreeSet::new();

    #[allow(clippy::too_many_arguments)]
    fn walk(
        robot_name: &str,
        nodes: &[Value],
        inside_try: bool,
        all_robots: &BTreeSet<String>,
        risky_count: &mut usize,
        used_modules: &mut BTreeSet<String>,
        out: &mut Vec<DesktopFinding>,
    ) {
        for node in nodes {
            if !node.is_object() {
                continue;
            }
            let cmd = node.get("father").and_then(Value::as_str).unwrap_or("");
            let id = node.get("id").and_then(Value::as_str).map(str::to_string);
            let line = tree::normalize_line(node.get("line").unwrap_or(&Value::Null));
            let group = node
                .get("group")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            let raw_cmd = node
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            let children = node
                .get("children")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let else_branch = node
                .get("else")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or(&[]);

            if cmd == "execRocketBotDB"
                && !raw_cmd.is_empty()
                && !all_robots.contains(&raw_cmd.to_ascii_lowercase())
            {
                let g = guides::guide_for("SUBROBOT_INEXISTENTE");
                out.push(DesktopFinding {
                    robot: robot_name.to_string(),
                    rule_id: "SUBROBOT_INEXISTENTE".to_string(),
                    severity: g.severity.to_string(),
                    kind: g.kind.to_string(),
                    line: line.clone(),
                    command_id: id.clone(),
                    message: format!("llama al subrobot `{raw_cmd}` que no existe en este .db"),
                    fix: g.solution.to_string(),
                });
            }

            if cmd == "trycatch" {
                if children.is_empty() {
                    let g = guides::guide_for("TRY_VACIO");
                    out.push(DesktopFinding {
                        robot: robot_name.to_string(),
                        rule_id: "TRY_VACIO".to_string(),
                        severity: g.severity.to_string(),
                        kind: g.kind.to_string(),
                        line: line.clone(),
                        command_id: id.clone(),
                        message: "bloque trycatch sin comandos en el bloque try".to_string(),
                        fix: g.solution.to_string(),
                    });
                }
                if !else_branch.is_empty() && !branch_has_log(else_branch) {
                    let g = guides::guide_for("CATCH_SIN_LOG");
                    out.push(DesktopFinding {
                        robot: robot_name.to_string(),
                        rule_id: "CATCH_SIN_LOG".to_string(),
                        severity: g.severity.to_string(),
                        kind: g.kind.to_string(),
                        line: line.clone(),
                        command_id: id.clone(),
                        message:
                            "el catch no registra el error con log_message ni escritura de log"
                                .to_string(),
                        fix: g.solution.to_string(),
                    });
                }
            }

            if cmd == "module" {
                if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw_cmd) {
                    if let Some(mname) = map.get("module_name").and_then(Value::as_str) {
                        let t = mname.trim();
                        if !t.is_empty() {
                            used_modules.insert(t.to_string());
                        }
                    }
                }
            }

            if has_literal_secret(raw_cmd) {
                let g = guides::guide_for("SECRETO_LITERAL");
                out.push(DesktopFinding {
                    robot: robot_name.to_string(),
                    rule_id: "SECRETO_LITERAL".to_string(),
                    severity: g.severity.to_string(),
                    kind: g.kind.to_string(),
                    line: line.clone(),
                    command_id: id.clone(),
                    message:
                        "posible credencial escrita literalmente en los parametros del comando"
                            .to_string(),
                    fix: g.solution.to_string(),
                });
            }

            if cmd == "wait" {
                if let Ok(seconds) = raw_cmd.parse::<f64>() {
                    if seconds >= 10.0 {
                        let g = guides::guide_for("ESPERA_FIJA");
                        out.push(DesktopFinding {
                            robot: robot_name.to_string(),
                            rule_id: "ESPERA_FIJA".to_string(),
                            severity: g.severity.to_string(),
                            kind: g.kind.to_string(),
                            line: line.clone(),
                            command_id: id.clone(),
                            message: format!("espera fija de {seconds} s"),
                            fix: g.solution.to_string(),
                        });
                    }
                }
            }

            if cmd == "execScriptPython" {
                let line_count = raw_cmd.lines().count();
                if line_count > 25 {
                    let g = guides::guide_for("BLOQUE_PYTHON");
                    out.push(DesktopFinding {
                        robot: robot_name.to_string(),
                        rule_id: "BLOQUE_PYTHON".to_string(),
                        severity: g.severity.to_string(),
                        kind: g.kind.to_string(),
                        line: line.clone(),
                        command_id: id.clone(),
                        message: format!(
                            "bloque Python extenso ({line_count} lineas) embebido en el flujo"
                        ),
                        fix: g.solution.to_string(),
                    });
                }
                if has_long_python_sleep(raw_cmd) {
                    let g = guides::guide_for("ESPERA_FIJA");
                    out.push(DesktopFinding {
                        robot: robot_name.to_string(),
                        rule_id: "ESPERA_FIJA".to_string(),
                        severity: g.severity.to_string(),
                        kind: g.kind.to_string(),
                        line: line.clone(),
                        command_id: id.clone(),
                        message: "time.sleep >= 10 s dentro de bloque Python".to_string(),
                        fix: g.solution.to_string(),
                    });
                }
            }

            let stop_onerror = node
                .get("stop_onerror")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let on_error_robot = node
                .get("run_onerror_robot")
                .and_then(Value::as_str)
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            if !inside_try
                && RISKY_GROUPS.contains(&group.as_str())
                && !stop_onerror
                && !on_error_robot
                && *risky_count < 6
            {
                let g = guides::guide_for("COMANDO_RIESGOSO");
                out.push(DesktopFinding {
                    robot: robot_name.to_string(),
                    rule_id: "COMANDO_RIESGOSO".to_string(),
                    severity: g.severity.to_string(),
                    kind: g.kind.to_string(),
                    line: line.clone(),
                    command_id: id.clone(),
                    message: format!(
                        "comando de `{group}` ({cmd}) fuera de trycatch y sin on-error"
                    ),
                    fix: g.solution.to_string(),
                });
                *risky_count += 1;
            }

            let next_try = inside_try || cmd == "trycatch";
            walk(
                robot_name,
                children,
                next_try,
                all_robots,
                risky_count,
                used_modules,
                out,
            );
            walk(
                robot_name,
                else_branch,
                inside_try,
                all_robots,
                risky_count,
                used_modules,
                out,
            );
        }
    }

    walk(
        robot_name,
        commands,
        false,
        all_robots,
        &mut risky_count,
        &mut used_modules,
        &mut out,
    );

    if let Some(vars) = root.get("vars").and_then(Value::as_array) {
        for v in vars {
            let name = v.get("name").and_then(Value::as_str).unwrap_or("").trim();
            if name.is_empty() || !redact::is_sensitive_name(name) {
                continue;
            }
            let has_default = v
                .get("defaultValue")
                .and_then(Value::as_str)
                .map(|s| !s.trim().is_empty() && !redact::is_encrypted(s))
                .unwrap_or(false);
            let has_data = v
                .get("data")
                .and_then(Value::as_str)
                .map(|s| !s.trim().is_empty() && !redact::is_encrypted(s))
                .unwrap_or(false);
            if has_default || has_data {
                let g = guides::guide_for("SECRETO_LITERAL");
                out.push(DesktopFinding {
                    robot: robot_name.to_string(),
                    rule_id: "SECRETO_LITERAL".to_string(),
                    severity: g.severity.to_string(),
                    kind: g.kind.to_string(),
                    line: String::new(),
                    command_id: None,
                    message: format!("la variable {{{name}}} guarda un valor sensible sin cifrar"),
                    fix: g.solution.to_string(),
                });
            }
        }
    }

    for module_name in used_modules {
        if !declared_modules.contains(&module_name.to_ascii_lowercase()) {
            let g = guides::guide_for("MODULO_NO_DECLARADO");
            out.push(DesktopFinding {
                robot: robot_name.to_string(),
                rule_id: "MODULO_NO_DECLARADO".to_string(),
                severity: g.severity.to_string(),
                kind: g.kind.to_string(),
                line: String::new(),
                command_id: None,
                message: format!("usa el modulo `{module_name}` sin declararlo en project.modules"),
                fix: g.solution.to_string(),
            });
        }
    }

    if !robot_name.eq_ignore_ascii_case("main")
        && called_by
            .get(&robot_name.to_ascii_lowercase())
            .copied()
            .unwrap_or(0)
            == 0
    {
        let g = guides::guide_for("ROBOT_HUERFANO");
        out.push(DesktopFinding {
            robot: robot_name.to_string(),
            rule_id: "ROBOT_HUERFANO".to_string(),
            severity: g.severity.to_string(),
            kind: g.kind.to_string(),
            line: String::new(),
            command_id: None,
            message: "ningun otro robot invoca este flujo (y no es main)".to_string(),
            fix: g.solution.to_string(),
        });
    }

    out
}

fn branch_has_log(nodes: &[Value]) -> bool {
    for node in nodes {
        let cmd = node.get("father").and_then(Value::as_str).unwrap_or("");
        if LOG_COMMANDS.contains(&cmd) {
            return true;
        }
        if cmd == "execScriptPython" {
            let raw = node
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            if raw.contains("print(") || raw.contains("log") {
                return true;
            }
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            if branch_has_log(children) {
                return true;
            }
        }
        if let Some(els) = node.get("else").and_then(Value::as_array) {
            if branch_has_log(els) {
                return true;
            }
        }
    }
    false
}

fn has_literal_secret(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    for key in [
        "password",
        "passwd",
        "api_key",
        "apikey",
        "secret",
        "token",
        "contrasena",
        "clave",
    ] {
        let Some(pos) = lower.find(key) else {
            continue;
        };
        let rest = lower[pos + key.len()..].trim_start();
        let after = rest
            .strip_prefix('=')
            .or_else(|| rest.strip_prefix(':'))
            .map(str::trim_start);
        if let Some(val) = after {
            let quoted = val.starts_with('"') || val.starts_with('\'');
            if quoted && val.len() >= 6 && !val.starts_with("\"\"") && !val.starts_with("''") {
                let inner = &val[1..];
                if !inner.starts_with('{') && !inner.starts_with('%') {
                    return true;
                }
            }
        }
    }
    false
}

fn has_long_python_sleep(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    let Some(pos) = lower.find("time.sleep(") else {
        return false;
    };
    let rest = &lower[pos + "time.sleep(".len()..];
    let num: String = rest
        .trim_start()
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    num.parse::<f64>().map(|s| s >= 10.0).unwrap_or(false)
}

fn map_core_finding(robot: &str, f: &Finding) -> DesktopFinding {
    DesktopFinding {
        robot: robot.to_string(),
        rule_id: f.rule_id.clone(),
        severity: f.severity.severity_label().to_string(),
        kind: f.kind.label().to_string(),
        line: f.line.clone(),
        command_id: None,
        message: mask_text(&f.message),
        fix: mask_text(&f.fix),
    }
}

fn collect_subrobots(nodes: &[Value], out: &mut BTreeSet<String>) {
    for node in nodes {
        let cmd = node.get("father").and_then(Value::as_str).unwrap_or("");
        if cmd == "execRocketBotDB" {
            if let Some(target) = node.get("command").and_then(Value::as_str) {
                let t = target.trim();
                if !t.is_empty() {
                    out.insert(t.to_string());
                }
            }
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            collect_subrobots(children, out);
        }
        if let Some(els) = node.get("else").and_then(Value::as_array) {
            collect_subrobots(els, out);
        }
    }
}

fn severity_rank(s: &str) -> u8 {
    match s {
        "alta" => 0,
        "media" => 1,
        _ => 2,
    }
}

fn merge_findings(
    robot: &str,
    core_actionable: &[Finding],
    core_hygiene: &[Finding],
    extra: Vec<DesktopFinding>,
) -> Vec<DesktopFinding> {
    let mut out: Vec<DesktopFinding> = Vec::new();
    for f in core_actionable {
        out.push(map_core_finding(robot, f));
    }
    for f in core_hygiene {
        out.push(map_core_finding(robot, f));
    }
    for f in extra {
        let dup = out
            .iter()
            .any(|e| e.rule_id == f.rule_id && e.line == f.line && e.message == f.message);
        if !dup {
            out.push(f);
        }
    }
    out.sort_by(|a, b| {
        severity_rank(&a.severity)
            .cmp(&severity_rank(&b.severity))
            .then_with(|| a.rule_id.cmp(&b.rule_id))
            .then_with(|| a.line.cmp(&b.line))
    });
    out
}

fn health_score(findings: &[DesktopFinding], live_errors: usize) -> u8 {
    let mut penalty: usize = live_errors * 18;
    for f in findings {
        penalty += match (f.kind.as_str(), f.severity.as_str()) {
            ("accionable", "alta") => 10,
            ("accionable", _) => 5,
            (_, "media") => 2,
            _ => 1,
        };
    }
    100usize.saturating_sub(penalty) as u8
}

pub fn load_project(db_path: &Path, explicit_logs: Option<&Path>) -> Result<DesktopProject> {
    let conn = db::open_readonly(db_path)?;
    let label = db::label(db_path);
    let (logs_path, logs_source) = resolve_logs_dir(db_path, explicit_logs);
    let log_source = logs_path.as_deref().map(|p| (p, DEFAULT_LOG_FILES));
    let probe = LocalPaths::from_env(db_path);
    let summaries = db::list_robots(&conn)?;

    let all_names: BTreeSet<String> = summaries
        .iter()
        .map(|s| s.name.to_ascii_lowercase())
        .collect();

    let mut snapshots_by_robot = Vec::with_capacity(summaries.len());
    let mut called_by: BTreeMap<String, usize> = BTreeMap::new();
    for summary in &summaries {
        if let Some(snap) = db::load_latest_snapshot(&conn, &summary.name)? {
            let root = db::project_root(&snap.project);
            let mut subs = BTreeSet::new();
            collect_subrobots(db::commands_of(root), &mut subs);
            for sub in &subs {
                *called_by.entry(sub.to_ascii_lowercase()).or_insert(0) += 1;
            }
            snapshots_by_robot.push((summary.clone(), snap, subs));
        }
    }

    let mut robots = Vec::with_capacity(snapshots_by_robot.len());
    let mut all_findings = Vec::new();
    let mut total_nodes = 0usize;
    let mut total_live = 0usize;
    let mut total_actionable = 0usize;
    let mut total_hygiene = 0usize;

    for (summary, snap, subs) in snapshots_by_robot {
        let root = db::project_root(&snap.project);
        let flat = tree::flatten(db::commands_of(root));
        let node_count = flat.len();
        total_nodes += node_count;

        let analysis = crate::analysis::analyse_with_logs_at_paths(
            &conn,
            &label,
            &summary.name,
            Some(snap.id),
            log_source,
            &probe,
        )?;
        let extra = extra_structural_findings(&summary.name, root, &all_names, &called_by);
        let findings = merge_findings(&summary.name, &analysis.findings, &analysis.higiene, extra);

        let live = analysis.errors.live.len();
        let actionable = findings.iter().filter(|f| f.kind == "accionable").count();
        let hygiene = findings.iter().filter(|f| f.kind != "accionable").count();

        total_live += live;
        total_actionable += actionable;
        total_hygiene += hygiene;

        let description = root
            .get("profile")
            .and_then(|p| p.get("description"))
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        robots.push(DesktopRobotSummary {
            name: summary.name,
            latest_id: summary.latest_id,
            version_count: summary.versions,
            latest_at: snap.created_at.format(db::DATE_FMT).to_string(),
            description,
            node_count,
            live_errors: live,
            actionable,
            hygiene,
            subrobots: subs.into_iter().collect(),
        });
        all_findings.extend(findings);
    }

    let score = health_score(&all_findings, total_live);

    Ok(DesktopProject {
        db_path: db_path.display().to_string(),
        db_label: label,
        logs_dir: logs_path.map(|p| p.display().to_string()),
        logs_source,
        health_score: score,
        totals: ProjectTotals {
            robots: robots.len(),
            nodes: total_nodes,
            live_errors: total_live,
            actionable: total_actionable,
            hygiene: total_hygiene,
        },
        robots,
        findings: all_findings,
        guides: guides::all_guides(),
    })
}

fn map_error_item(item: &ErrorItem) -> DesktopErrorItem {
    DesktopErrorItem {
        line: item.line.clone(),
        command: item.command.clone(),
        message: mask_text(&item.message),
        occurrences: item.occurrences,
        signature: mask_text(&item.signature),
        version: item.version,
    }
}

fn build_tree_nodes(
    commands: &[Value],
    live_lines: &BTreeSet<String>,
    findings_by_line: &BTreeMap<String, Vec<String>>,
) -> Vec<DesktopNode> {
    let mut out = Vec::new();
    for node in commands {
        if !node.is_object() {
            continue;
        }
        let id = node
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let line = tree::normalize_line(node.get("line").unwrap_or(&Value::Null));
        let cmd = node
            .get("father")
            .and_then(Value::as_str)
            .unwrap_or("?")
            .to_string();
        let group = node
            .get("group")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let option = node
            .get("option")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let desc = node
            .get("description")
            .and_then(Value::as_str)
            .map(mask_text)
            .unwrap_or_default();
        let write_var = ["var", "getvar", "var_"]
            .iter()
            .find_map(|k| node.get(*k).and_then(Value::as_str))
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        let raw_params = tree::params_text(node.get("command").unwrap_or(&Value::Null));
        let (params, parsed_params) = redact_params_string(&raw_params);

        let mut module_name = String::new();
        let mut module_cmd = node
            .get("module")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if cmd == "module" {
            if let Some(Value::Object(map)) = &parsed_params {
                if let Some(m) = map.get("module_name").and_then(Value::as_str) {
                    module_name = m.to_string();
                }
                if module_cmd.is_empty() {
                    if let Some(mc) = map.get("module").and_then(Value::as_str) {
                        module_cmd = mc.to_string();
                    }
                }
            }
        }

        let subrobot = if cmd == "execRocketBotDB" {
            raw_params.trim().to_string()
        } else {
            String::new()
        };

        let flags = NodeFlags {
            stop_onerror: node
                .get("stop_onerror")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            run_onerror: node
                .get("run_onerror")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            run_when: node
                .get("run_when")
                .and_then(Value::as_str)
                .unwrap_or("True")
                .to_string(),
        };

        let children = node
            .get("children")
            .and_then(Value::as_array)
            .map(|arr| build_tree_nodes(arr, live_lines, findings_by_line))
            .unwrap_or_default();
        let else_branch = node
            .get("else")
            .and_then(Value::as_array)
            .map(|arr| build_tree_nodes(arr, live_lines, findings_by_line))
            .unwrap_or_default();

        let finding_rules = findings_by_line.get(&line).cloned().unwrap_or_default();
        let has_live_error = live_lines.contains(&line);

        out.push(DesktopNode {
            id,
            line,
            cmd,
            group,
            option,
            module_name,
            module_cmd,
            subrobot,
            desc,
            write_var,
            params,
            parsed_params,
            flags,
            has_live_error,
            finding_rules,
            children,
            else_branch,
        });
    }
    out
}

pub fn load_robot(
    db_path: &Path,
    robot: &str,
    snapshot: Option<i64>,
    explicit_logs: Option<&Path>,
) -> Result<DesktopRobot> {
    let conn = db::open_readonly(db_path)?;
    let label = db::label(db_path);
    let (logs_path, _) = resolve_logs_dir(db_path, explicit_logs);
    let log_source = logs_path.as_deref().map(|p| (p, DEFAULT_LOG_FILES));
    let probe = LocalPaths::from_env(db_path);

    let pack = pack::build_from_conn_with_logs_and_paths(
        &conn, robot, snapshot, &label, log_source, &probe,
    )?;
    let snap = db::load_snapshot(&conn, robot, pack.snapshot_id)?;
    let root = db::project_root(&snap.project);

    let summaries = db::list_robots(&conn)?;
    let all_names: BTreeSet<String> = summaries
        .iter()
        .map(|s| s.name.to_ascii_lowercase())
        .collect();
    let mut called_by: BTreeMap<String, usize> = BTreeMap::new();
    for s in &summaries {
        if let Some(other) = db::load_latest_snapshot(&conn, &s.name)? {
            let mut subs = BTreeSet::new();
            collect_subrobots(db::commands_of(db::project_root(&other.project)), &mut subs);
            for sub in subs {
                *called_by.entry(sub.to_ascii_lowercase()).or_insert(0) += 1;
            }
        }
    }

    let extra = extra_structural_findings(robot, root, &all_names, &called_by);
    let findings = merge_findings(
        robot,
        &pack.analysis.findings,
        &pack.analysis.higiene,
        extra,
    );

    let live_lines: BTreeSet<String> = pack
        .analysis
        .errors
        .live
        .iter()
        .filter(|e| !e.line.is_empty())
        .map(|e| e.line.clone())
        .collect();
    let mut findings_by_line: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for f in &findings {
        if !f.line.is_empty() {
            let entry = findings_by_line.entry(f.line.clone()).or_default();
            if !entry.contains(&f.rule_id) {
                entry.push(f.rule_id.clone());
            }
        }
    }

    let commands = db::commands_of(root);
    let tree = build_tree_nodes(commands, &live_lines, &findings_by_line);

    let mut subs = BTreeSet::new();
    collect_subrobots(commands, &mut subs);

    let unused_set: BTreeSet<String> = pack
        .analysis
        .unused_declared
        .iter()
        .map(|v| v.to_ascii_lowercase())
        .collect();
    let mut vars = Vec::new();
    if let Some(raw_vars) = root.get("vars").and_then(Value::as_array) {
        for v in raw_vars {
            let name = v.get("name").and_then(Value::as_str).unwrap_or("").trim();
            if name.is_empty() {
                continue;
            }
            let raw_val = value_to_string(v.get("data"));
            let raw_def = value_to_string(v.get("defaultValue"));
            let val = raw_val
                .as_deref()
                .and_then(|s| redact::redacted_value(name, s));
            let def = raw_def
                .as_deref()
                .and_then(|s| redact::redacted_value(name, s));
            let redacted = redact::is_sensitive_name(name)
                || raw_val
                    .as_deref()
                    .map(redact::is_encrypted)
                    .unwrap_or(false)
                || raw_def
                    .as_deref()
                    .map(redact::is_encrypted)
                    .unwrap_or(false);
            vars.push(DesktopVar {
                name: name.to_string(),
                var_type: v
                    .get("type")
                    .and_then(Value::as_str)
                    .unwrap_or("string")
                    .to_string(),
                category: v
                    .get("category")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                value: val,
                default_value: def,
                used: !unused_set.contains(&name.to_ascii_lowercase()),
                constant: v.get("constant").and_then(Value::as_bool).unwrap_or(false),
                disabled: v.get("disabled").and_then(Value::as_bool).unwrap_or(false),
                redacted,
            });
        }
    }

    let mut modules = Vec::new();
    if let Some(raw_mods) = root.get("modules").and_then(Value::as_array) {
        for m in raw_mods {
            let name = m.get("name").and_then(Value::as_str).unwrap_or("").trim();
            if name.is_empty() {
                continue;
            }
            modules.push(DesktopModule {
                name: name.to_string(),
                version: m
                    .get("version")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                status: m
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
            });
        }
    }

    let versions: Vec<DesktopVersion> = pack
        .versions
        .versions
        .iter()
        .map(|v| DesktopVersion {
            id: v.id,
            created_at: v.created_at.format(db::DATE_FMT).to_string(),
            nodes: v.nodes,
            bytes: v.bytes,
            hash: v.hash.clone(),
        })
        .collect();

    let errors = DesktopErrors {
        live: pack
            .analysis
            .errors
            .live
            .iter()
            .map(map_error_item)
            .collect(),
        payload_changed: pack
            .analysis
            .errors
            .payload_changed
            .iter()
            .map(map_error_item)
            .collect(),
        historical: pack
            .analysis
            .errors
            .historical
            .iter()
            .map(map_error_item)
            .collect(),
        platform: pack
            .analysis
            .errors
            .platform
            .iter()
            .map(map_error_item)
            .collect(),
        noise_count: pack.analysis.errors.noise.len(),
    };

    let contracts_out = pack
        .analysis
        .contracts_out
        .iter()
        .map(|c| DesktopContract {
            peer: c.child.clone(),
            line: c.line.clone(),
            provided: c.provided.clone(),
            missing: c.missing.clone(),
        })
        .collect();
    let contracts_in = pack
        .analysis
        .contracts_in
        .iter()
        .map(|c| DesktopContract {
            peer: c.parent.clone(),
            line: c.line.clone(),
            provided: c.provided.clone(),
            missing: c.missing.clone(),
        })
        .collect();

    let actionable = findings.iter().filter(|f| f.kind == "accionable").count();
    let hygiene = findings.iter().filter(|f| f.kind != "accionable").count();
    let pack_markdown = pack.render_markdown();
    let pack_tokens = estimate_tokens(&pack_markdown);

    Ok(DesktopRobot {
        db_path: db_path.display().to_string(),
        db_label: label,
        name: pack.robot,
        snapshot_id: pack.snapshot_id,
        snapshot_at: pack.snapshot_at.format(db::DATE_FMT).to_string(),
        description: pack.description.unwrap_or_default(),
        versions,
        stats: RobotStats {
            commands: pack.flow.len(),
            depth: pack.depth,
            vars: vars.len(),
            modules: modules.len(),
            live_errors: errors.live.len(),
            actionable,
            hygiene,
        },
        subrobots: subs.into_iter().collect(),
        modules,
        vars,
        contracts_out,
        contracts_in,
        errors,
        findings,
        tree,
        pack_markdown,
        pack_tokens,
    })
}

fn value_to_string(v: Option<&Value>) -> Option<String> {
    match v {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            if s.trim().is_empty() {
                None
            } else {
                Some(s.clone())
            }
        }
        Some(other) => Some(other.to_string()),
    }
}

pub fn diff_snapshots(
    db_path: &Path,
    robot: &str,
    from_id: i64,
    to_id: i64,
) -> Result<DesktopDiff> {
    let conn = db::open_readonly(db_path)?;
    let snap_from = db::load_snapshot(&conn, robot, from_id)?;
    let snap_to = db::load_snapshot(&conn, robot, to_id)?;
    let nodes_from = tree::flatten(db::commands_of(db::project_root(&snap_from.project)));
    let nodes_to = tree::flatten(db::commands_of(db::project_root(&snap_to.project)));
    let changes = diff::diff_nodes(&nodes_from, &nodes_to);
    let summary = diff::summarize(&changes);

    let mapped = changes
        .into_iter()
        .map(|c| DesktopChange {
            kind: match c.kind {
                ChangeKind::Added => "added".to_string(),
                ChangeKind::Removed => "removed".to_string(),
                ChangeKind::Changed => "changed".to_string(),
            },
            id: c.id,
            line: c.line,
            command: c.command,
            before: c.before.map(|s| redact_params_string(&s).0),
            after: c.after.map(|s| redact_params_string(&s).0),
        })
        .collect();

    Ok(DesktopDiff {
        robot: robot.to_string(),
        from_id,
        to_id,
        summary,
        changes: mapped,
    })
}

fn find_node<'a>(
    nodes: &'a [DesktopNode],
    id: Option<&str>,
    line: Option<&str>,
) -> Option<&'a DesktopNode> {
    for n in nodes {
        let id_match = id
            .map(|target| !target.is_empty() && n.id == target)
            .unwrap_or(false);
        let line_match = line
            .map(|target| !target.is_empty() && n.line == target)
            .unwrap_or(false);
        if id_match || (id.is_none() && line_match) {
            return Some(n);
        }
        if let Some(hit) = find_node(&n.children, id, line) {
            return Some(hit);
        }
        if let Some(hit) = find_node(&n.else_branch, id, line) {
            return Some(hit);
        }
    }
    None
}

pub fn build_prompt(db_path: &Path, req: &PromptRequest) -> Result<String> {
    let explicit_logs = req
        .logs_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(Path::new);
    let project = load_project(db_path, explicit_logs)?;
    let mut out = String::new();
    let safe_db = mask_text(&project.db_path);

    match req.scope.as_str() {
        "node" => {
            let robot_name = req
                .robot
                .as_deref()
                .or_else(|| project.robots.first().map(|r| r.name.as_str()))
                .unwrap_or("main");
            let data = load_robot(db_path, robot_name, None, explicit_logs)?;
            let node = find_node(&data.tree, req.command_id.as_deref(), req.line.as_deref());
            let _ = writeln!(out, "# Revision de comando en {robot_name}");
            let _ = writeln!(out);
            let _ = writeln!(out, "- Base: `{safe_db}` ({})", data.db_label);
            let _ = writeln!(
                out,
                "- Robot: `{}` (snapshot #{})",
                data.name, data.snapshot_id
            );
            if let Some(n) = node {
                let _ = writeln!(out, "- Nodo: `[{}]` `{}` (id=`{}`)", n.line, n.cmd, n.id);
                if !n.desc.is_empty() {
                    let _ = writeln!(out, "- Descripcion: {}", n.desc);
                }
                let _ = writeln!(
                    out,
                    "- Flags: stop_onerror={}, run_onerror={}, run_when={}",
                    n.flags.stop_onerror, n.flags.run_onerror, n.flags.run_when
                );
                let _ = writeln!(out, "\n## Parametros (redactados)\n```json");
                if let Some(parsed) = &n.parsed_params {
                    let _ = writeln!(
                        out,
                        "{}",
                        serde_json::to_string_pretty(parsed).unwrap_or_else(|_| n.params.clone())
                    );
                } else {
                    let _ = writeln!(out, "{}", n.params);
                }
                let _ = writeln!(out, "```");
                if !n.finding_rules.is_empty() {
                    let _ = writeln!(out, "\n## Hallazgos en esta linea");
                    for rule in &n.finding_rules {
                        let g = guides::guide_for(rule);
                        let _ = writeln!(out, "- `{rule}` ({}): {}", g.title, g.solution);
                    }
                }
            }
            let _ = writeln!(out, "\n## Accion esperada");
            let _ = writeln!(
                out,
                "1. Evalua riesgos de fallo, parametros faltantes o manejo de error ausente."
            );
            let _ = writeln!(out, "2. Propone el parche minimo con `rb_plan_patch` y muestra el diff antes de escribir.");
            if req.include_context_pack {
                let _ = writeln!(
                    out,
                    "\n## Context Pack\n```markdown\n{}\n```",
                    data.pack_markdown
                );
            }
        }
        "rule" => {
            let rule_id = req.rule_id.as_deref().unwrap_or("");
            let g = guides::guide_for(rule_id);
            let matching: Vec<&DesktopFinding> = project
                .findings
                .iter()
                .filter(|f| f.rule_id == rule_id)
                .filter(|f| {
                    req.robot
                        .as_deref()
                        .map(|r| f.robot.eq_ignore_ascii_case(r))
                        .unwrap_or(true)
                })
                .collect();
            let _ = writeln!(out, "# Correccion de regla `{rule_id}` — {}", g.title);
            let _ = writeln!(out);
            let _ = writeln!(out, "- Base: `{safe_db}` ({})", project.db_label);
            let _ = writeln!(
                out,
                "- Severidad: {} | Tipo: {} | Ocurrencias: {}",
                g.severity,
                g.kind,
                matching.len()
            );
            let _ = writeln!(out, "\n## Evidencia detectada");
            for f in matching.iter().take(25) {
                let loc = if f.line.is_empty() {
                    "robot".to_string()
                } else {
                    format!("L{}", f.line)
                };
                let _ = writeln!(out, "- `{}` [{loc}]: {}", f.robot, f.message);
            }
            if matching.len() > 25 {
                let _ = writeln!(
                    out,
                    "- ... y {} ocurrencias adicionales.",
                    matching.len() - 25
                );
            }
            let _ = writeln!(out, "\n## Por que puede fallar\n{}", g.why);
            let _ = writeln!(out, "\n## Posible solucion\n{}", g.solution);
            let _ = writeln!(
                out,
                "\n### Estructura recomendada\n```text\n{}\n```",
                g.pattern
            );
            let _ = writeln!(out, "\n## Pasos para resolver");
            let _ = writeln!(
                out,
                "1. Inspecciona los nodos afectados con `rb_inspect_command` o `rb_read_robot`."
            );
            let _ = writeln!(
                out,
                "2. Planifica el parche minimo con `rb_plan_patch` mostrando el diff."
            );
            let _ = writeln!(
                out,
                "3. Aplica unicamente con `confirm=true` y verifica que el hallazgo desaparezca."
            );
            if req.include_context_pack {
                if let Some(robot_name) = req
                    .robot
                    .as_deref()
                    .or_else(|| matching.first().map(|f| f.robot.as_str()))
                {
                    if let Ok(data) = load_robot(db_path, robot_name, None, explicit_logs) {
                        let _ = writeln!(
                            out,
                            "\n## Context Pack ({robot_name})\n```markdown\n{}\n```",
                            data.pack_markdown
                        );
                    }
                }
            }
        }
        _ => {
            let robot_name = req
                .robot
                .as_deref()
                .or_else(|| project.robots.first().map(|r| r.name.as_str()))
                .unwrap_or("main");
            let data = load_robot(db_path, robot_name, None, explicit_logs)?;
            let _ = writeln!(out, "# Diagnostico Rocketbot — {}", data.name);
            let _ = writeln!(out);
            let _ = writeln!(out, "- Base: `{safe_db}` ({})", data.db_label);
            let _ = writeln!(
                out,
                "- Robot: `{}` (snapshot #{}, {} nodos)",
                data.name, data.snapshot_id, data.stats.commands
            );
            if !data.subrobots.is_empty() {
                let _ = writeln!(out, "- Subrobots invocados: {}", data.subrobots.join(", "));
            }
            if !data.errors.live.is_empty() {
                let _ = writeln!(
                    out,
                    "\n## Errores vivos en logs ({})",
                    data.errors.live.len()
                );
                for e in data.errors.live.iter().take(10) {
                    let loc = if e.line.is_empty() {
                        "L-".to_string()
                    } else {
                        format!("L{}", e.line)
                    };
                    let _ = writeln!(
                        out,
                        "- [{loc}] `{}` (x{}): {}",
                        e.command, e.occurrences, e.message
                    );
                }
            }
            let mut by_rule: BTreeMap<&str, Vec<&DesktopFinding>> = BTreeMap::new();
            for f in &data.findings {
                by_rule.entry(f.rule_id.as_str()).or_default().push(f);
            }
            if !by_rule.is_empty() {
                let _ = writeln!(
                    out,
                    "\n## Hallazgos agrupados ({} reglas / {} total)",
                    by_rule.len(),
                    data.findings.len()
                );
                for (rule_id, items) in by_rule {
                    let g = guides::guide_for(rule_id);
                    let _ = writeln!(
                        out,
                        "\n### [{}] {} (`{rule_id}` · x{})",
                        g.severity,
                        g.title,
                        items.len()
                    );
                    let _ = writeln!(out, "- Causa: {}", g.why);
                    let _ = writeln!(out, "- Posible solucion: {}", g.solution);
                    for f in items.iter().take(10) {
                        let loc = if f.line.is_empty() {
                            "robot".to_string()
                        } else {
                            format!("L{}", f.line)
                        };
                        let _ = writeln!(out, "  - [{loc}] {}", f.message);
                    }
                }
            }
            let _ = writeln!(out, "\n## Pasos para resolver");
            let _ = writeln!(
                out,
                "1. Prioriza errores vivos y hallazgos accionables antes que higiene."
            );
            let _ = writeln!(out, "2. Inspecciona los nodos exactos con `rb_inspect_command` y prepara el diff con `rb_plan_patch`.");
            let _ = writeln!(
                out,
                "3. Aplica solo tras confirmacion (`confirm=true`) y vuelve a verificar."
            );
            if req.include_context_pack {
                let _ = writeln!(
                    out,
                    "\n## Context Pack\n```markdown\n{}\n```",
                    data.pack_markdown
                );
            }
        }
    }

    Ok(out.trim_end().to_string())
}
