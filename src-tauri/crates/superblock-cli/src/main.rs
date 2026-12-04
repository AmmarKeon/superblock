use std::io::IsTerminal;

fn main() {
    // Ctrl+C stops a running scan cleanly (exit 5); with nothing running it exits at once.
    let _ = ctrlc::set_handler(|| {
        if !superblock_cli::cancel_active() {
            std::process::exit(superblock_cli::EXIT_CANCELLED);
        }
    });
    let env = superblock_cli::Env {
        data_dir: superblock_cli::app_data_dir(),
        stdout_tty: std::io::stdout().is_terminal(),
        stderr_tty: std::io::stderr().is_terminal(),
    };
    let mut out = std::io::stdout().lock();
    let mut err = std::io::stderr();
    let code = superblock_cli::run(std::env::args_os(), &env, &mut out, &mut err);
    use std::io::Write;
    let _ = out.flush();
    drop(out);
    std::process::exit(code);
}
