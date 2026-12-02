fn main() -> anyhow::Result<()> {
    rocketdebug_cli::run_from(std::env::args_os())
}
