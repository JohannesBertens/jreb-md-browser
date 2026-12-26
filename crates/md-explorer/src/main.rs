use reader_core::Workspace;
use std::{io, process::ExitCode, sync::Arc};

fn run() -> io::Result<()> {
    let mut mode = if cfg!(feature = "web") { "web" } else { "tui" };
    let (mut lan, mut no_open, mut explicit) = (false, false, false);
    for arg in std::env::args().skip(1) {
        match arg.as_str() {
            "web" | "tui" if !explicit => {
                mode = if arg == "web" { "web" } else { "tui" };
                explicit = true
            }
            "--no-open" => no_open = true,
            "--lan" => lan = true,
            "-h" | "--help" => {
                println!("md-explorer tui       Read this directory in the terminal");
                if cfg!(feature = "web") {
                    println!("md-explorer [web] [--no-open] [--lan]     Start the web reader")
                }
                return Ok(());
            }
            "-V" | "--version" => {
                println!("md-explorer {}", env!("CARGO_PKG_VERSION"));
                return Ok(());
            }
            _ => {
                return Err(io::Error::other(
                    "Invalid argument. See md-explorer --help.",
                ));
            }
        }
    }
    if mode == "tui" && (lan || no_open) {
        return Err(io::Error::other("--lan and --no-open require web mode"));
    }
    let ws = Arc::new(Workspace::open(".")?);
    if mode == "web" {
        #[cfg(not(feature = "web"))]
        return Err(io::Error::other(
            "Web support is unavailable in this terminal-only build",
        ));
        #[cfg(feature = "web")]
        {
            let service = reader_web::Service::start(ws, lan)?;
            if lan {
                println!(
                    "Network access enabled. Anyone who can reach the port can read these files."
                )
            }
            for url in &service.urls {
                println!("{url}")
            }
            println!("Press Ctrl+C to stop.");
            if !no_open && open::that_detached(&service.urls[0]).is_err() {
                eprintln!("Open the URL above in your browser.")
            }
            loop {
                std::thread::park()
            }
        }
    }
    #[cfg(feature = "web")]
    {
        let mut server = None;
        let mut handoff = |file: &str, fragment: &str| {
            if server.is_none() {
                server = Some(reader_web::Service::start(ws.clone(), false)?)
            }
            let url = server.as_ref().unwrap().url(file, fragment);
            let _ = open::that_detached(&url);
            Ok(url)
        };
        reader_tui::run(ws.clone(), Some(&mut handoff))
    }
    #[cfg(not(feature = "web"))]
    reader_tui::run(ws, None)
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("md-explorer: {}", error.to_string().escape_debug());
            ExitCode::FAILURE
        }
    }
}
