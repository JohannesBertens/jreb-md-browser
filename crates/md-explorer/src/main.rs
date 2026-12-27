use reader_core::Workspace;
use std::{
    io::{self, IsTerminal},
    process::ExitCode,
    sync::Arc,
};

fn run() -> io::Result<()> {
    let mut edit = false;
    let mut mode = None;
    let (mut lan, mut no_open) = (false, false);
    for arg in std::env::args().skip(1) {
        match arg.as_str() {
            "web" | "tui" if mode.is_none() => mode = Some(arg),
            "--no-open" => no_open = true,
            "--edit" => edit = true,
            "--lan" => lan = true,
            "-h" | "--help" => {
                println!("md-explorer [tui]    Read here (default in interactive terminals)");
                println!("--edit    Enable local Markdown editing (e in TUI, Edit in browser)");
                if cfg!(feature = "web") {
                    println!(
                        "md-explorer tui --no-open    Print the Ctrl+P link without launching a browser"
                    );
                    println!("md-explorer web [--no-open] [--lan]    Start the web reader");
                    println!(
                        "Ctrl+P opens the current section in your browser while the TUI stays open."
                    );
                    println!(
                        "Web mode is automatic with --no-open, --lan or redirected input/output."
                    );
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
    let web = match mode.as_deref() {
        Some(mode) => mode == "web",
        None => {
            lan || no_open
                || (cfg!(feature = "web")
                    && !(io::stdin().is_terminal() && io::stdout().is_terminal()))
        }
    };
    if !web && lan {
        return Err(io::Error::other("--lan requires web mode"));
    }
    if no_open && !cfg!(feature = "web") {
        return Err(io::Error::other("--no-open requires browser support"));
    }
    if edit && lan {
        return Err(io::Error::other("--edit cannot be combined with --lan"));
    }
    let ws = Arc::new(Workspace::open(".")?.with_editing(edit));
    if web {
        #[cfg(not(feature = "web"))]
        return Err(io::Error::other(
            "Web support is unavailable in this terminal-only build",
        ));
        #[cfg(feature = "web")]
        {
            let service = reader_web::Service::start(ws, lan, None)?;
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
        let mut browser = Browser {
            ws: ws.clone(),
            session: None,
            no_open,
        };
        reader_tui::run(ws, Some(&mut browser))
    }
    #[cfg(not(feature = "web"))]
    reader_tui::run(ws, None)
}
#[cfg(feature = "web")]
struct Browser {
    no_open: bool,
    ws: Arc<Workspace>,
    session: Option<(reader_web::Service, reader_web::Navigation)>,
}

#[cfg(feature = "web")]
impl reader_tui::Browser for Browser {
    fn open(&mut self, file: &str, fragment: &str) -> io::Result<String> {
        if self.session.is_none() {
            let navigation = reader_web::Navigation::new(file, fragment);
            let server = reader_web::Service::start(self.ws.clone(), false, Some(&navigation))?;
            self.session = Some((server, navigation));
        }
        let (server, navigation) = self.session.as_mut().unwrap();
        navigation.set(file, fragment);
        let url = server.url(file, fragment);
        if !self.no_open {
            let _ = open::that_detached(&url);
        }
        Ok(url)
    }

    fn navigate(&mut self, file: &str, fragment: &str) {
        if let Some((_, navigation)) = &mut self.session {
            navigation.set(file, fragment);
        }
    }

    fn scroll(&mut self, file: &str, offset: usize) {
        if let Some((_, navigation)) = &self.session {
            navigation.scroll(file, offset);
        }
    }

    fn changed(&mut self) -> Option<reader_core::ReadingPosition> {
        self.session.as_mut()?.1.changed()
    }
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
