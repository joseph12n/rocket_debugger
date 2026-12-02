#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

const UNIFIED_HELP: &str = "\
rocket_debugger (App Desktop + MCP + CLI en un solo ejecutable)

Modos de uso:
  rocket_debugger                         Abre la aplicacion de escritorio
  rocket_debugger <archivo.db>            Abre la aplicacion cargando ese .db
  rocket_debugger mcp [--http <PUERTO>]   Inicia el servidor MCP (stdio por defecto o HTTP)
  rocket_debugger list [--db <RUTA>]      Lista los robots y versiones de la base
  rocket_debugger pack <ROBOT> [OPCIONES] Emite el context pack Markdown (~2k tokens)
  rocket_debugger review [OPCIONES]       Bandeja de entrada de salud y errores
  rocket_debugger watch [OPCIONES]        Vigila cambios y alimenta el registro
  rocket_debugger dbs [--root <DIR>]      Descubre archivos .db bajo una raiz";

#[cfg(windows)]
fn attach_parent_console() {
    extern "system" {
        fn AttachConsole(dw_process_id: u32) -> i32;
    }
    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

#[cfg(not(windows))]
fn attach_parent_console() {}

fn looks_like_db_path(arg: &str) -> bool {
    let path = Path::new(arg);
    path.extension()
        .and_then(std::ffi::OsStr::to_str)
        .map(|ext| ext.eq_ignore_ascii_case("db"))
        .unwrap_or(false)
        || path.is_file()
}

fn main() -> ExitCode {
    let raw_args: Vec<OsString> = std::env::args_os().collect();
    if raw_args.len() <= 1 {
        rocket_debugger_desktop_lib::run_with_initial_db(None);
        return ExitCode::SUCCESS;
    }

    let first = raw_args[1].to_string_lossy();
    if raw_args.len() == 2 && !first.starts_with('-') && looks_like_db_path(&first) {
        rocket_debugger_desktop_lib::run_with_initial_db(Some(first.into_owned()));
        return ExitCode::SUCCESS;
    }

    attach_parent_console();

    match first.as_ref() {
        "-h" | "--help" | "help" => {
            println!("{UNIFIED_HELP}");
            ExitCode::SUCCESS
        }
        "-V" | "--version" | "version" => {
            println!("rocket_debugger {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        "mcp" => {
            let mcp_args = raw_args
                .iter()
                .skip(2)
                .map(|a| a.to_string_lossy().into_owned());
            rocketdebug_mcp::run_cli(mcp_args)
        }
        _ => match rocketdebug_cli::run_from(raw_args) {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("error: {err:?}");
                ExitCode::FAILURE
            }
        },
    }
}
