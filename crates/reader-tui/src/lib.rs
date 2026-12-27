mod app;
mod diagram;
mod edit;
mod graph;
mod graphics;
mod layout;
mod media;
mod selection;
mod worker;

use crossterm::{
    cursor::{Hide, Show},
    event::{self, DisableMouseCapture, EnableMouseCapture, Event, KeyEventKind},
    execute,
    terminal::{EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode},
};
use ratatui::{Terminal, backend::CrosstermBackend};
use reader_core::Workspace;
use std::{
    io::{self, IsTerminal},
    sync::Arc,
    time::Duration,
};
pub trait Browser {
    fn open(&mut self, file: &str, fragment: &str) -> io::Result<String>;
    fn navigate(&mut self, file: &str, fragment: &str);
    fn scroll(&mut self, file: &str, offset: usize);
    fn changed(&mut self) -> Option<reader_core::ReadingPosition>;
}

struct Screen;
impl Screen {
    fn enter() -> io::Result<Self> {
        enable_raw_mode()?;
        let screen = Self;
        execute!(io::stdout(), EnterAlternateScreen, EnableMouseCapture, Hide)?;
        #[cfg(unix)]
        execute!(
            io::stdout(),
            event::PushKeyboardEnhancementFlags(
                event::KeyboardEnhancementFlags::REPORT_EVENT_TYPES
                    | event::KeyboardEnhancementFlags::DISAMBIGUATE_ESCAPE_CODES
            )
        )?;
        Ok(screen)
    }
}
impl Drop for Screen {
    fn drop(&mut self) {
        #[cfg(unix)]
        let _ = execute!(io::stdout(), event::PopKeyboardEnhancementFlags);
        let _ = execute!(
            io::stdout(),
            event::DisableBracketedPaste,
            DisableMouseCapture,
            Show,
            LeaveAlternateScreen
        );
        let _ = disable_raw_mode();
    }
}
pub fn run(ws: Arc<Workspace>, browser: Option<&mut dyn Browser>) -> io::Result<()> {
    if !io::stdin().is_terminal() || !io::stdout().is_terminal() {
        return Err(io::Error::other("tui requires an interactive terminal"));
    }
    #[cfg(unix)]
    use signal_hook::{consts::signal::*, iterator::Signals};
    #[cfg(unix)]
    let mut signals = Signals::new([SIGTERM, SIGINT, SIGHUP, SIGTSTP, SIGCONT])?;
    let mut screen = Screen::enter()?;
    let mut term = Terminal::new(CrosstermBackend::new(io::stdout()))?;
    let mut app = app::App::new(ws, browser);
    let mut paste = false;
    let mut dirty = true;
    loop {
        #[cfg(unix)]
        for signal in signals.pending() {
            match signal {
                SIGTERM | SIGINT | SIGHUP => return Ok(()),
                SIGTSTP => {
                    app.graphics.clear()?;
                    drop(screen);
                    signal_hook::low_level::raise(SIGSTOP)?;
                    screen = Screen::enter()?;
                    paste = false;
                }
                SIGCONT => (),
                _ => continue,
            }
            // Redraw without asking a remote terminal for its cursor position.
            term.swap_buffers();
            dirty = true;
        }
        dirty |= app.update();
        if dirty {
            if paste != app.editor.is_some() {
                paste = app.editor.is_some();
                if paste {
                    execute!(io::stdout(), event::EnableBracketedPaste)?;
                } else {
                    execute!(io::stdout(), event::DisableBracketedPaste)?;
                }
            }
            term.draw(|frame| app.draw(frame))?;
            app.graphics.flush()?;
            dirty = false
        }
        if event::poll(Duration::from_millis(32))? {
            match event::read()? {
                Event::Paste(text) => {
                    if let Some(editor) = &mut app.editor {
                        editor.paste(&text);
                        dirty = true;
                    }
                }
                Event::Key(key) if app.editor.is_some() && key.kind != KeyEventKind::Release => {
                    app.key(key);
                    dirty = true;
                }
                Event::Key(key) if app.editor.is_none() && key.code == event::KeyCode::F(2) => {
                    dirty |= app.preview(key.kind != KeyEventKind::Release);
                }
                Event::Key(key) if key.kind != KeyEventKind::Release => {
                    #[cfg(unix)]
                    if key.modifiers.contains(event::KeyModifiers::CONTROL)
                        && key.code == event::KeyCode::Char('z')
                    {
                        signal_hook::low_level::raise(SIGTSTP)?;
                        continue;
                    }
                    if !app.key(key) {
                        break;
                    }
                    dirty = true
                }
                Event::Mouse(mouse) => dirty = app.mouse(mouse),
                Event::Resize(..) => {
                    app.graphics.clear()?;
                    dirty = true;
                }
                _ => (),
            }
        }
    }
    app.graphics.clear()?;
    drop(screen);
    Ok(())
}
