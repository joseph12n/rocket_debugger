use std::process::ExitCode;

fn main() -> ExitCode {
    rocketdebug_mcp::run_cli(std::env::args().skip(1))
}
