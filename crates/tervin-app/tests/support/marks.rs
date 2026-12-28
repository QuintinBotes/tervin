//! A pane's output as the reader hands it to the `BlockBuilder`, for a shell that has no Tervin
//! integration of its own: `/bin/sh` reports nothing, and the assembler drops unsigned marks.

use tervin_core::PaneId;

pub fn chunk(pane: &PaneId, bytes: &str) -> terminal_core::PtyChunk {
    let mut scanner = terminal_core::OscScanner::new();
    let signals = scanner
        .feed_indexed(bytes.as_bytes())
        .into_iter()
        .filter_map(|hit| {
            terminal_core::signals::parse(&hit.payload).map(|signal| {
                terminal_core::PositionedSignal {
                    start: hit.start_offset,
                    end: hit.end_offset,
                    signal,
                }
            })
        })
        .collect();
    terminal_core::PtyChunk {
        pane_id: pane.clone(),
        bytes: bytes.as_bytes().to_vec(),
        signals,
        pending_marker: scanner.pending_marker(),
        mode_changes: scanner.mode_changes().to_vec(),
        queries: Vec::new(),
        color_scheme_updates: false,
        alternate_screen: false,
        signed_marks: Vec::new(),
    }
}

/// What Tervin's integration says on the way to a prompt in `cwd`: only a pane whose directory is
/// known takes a submit (#922), and only one whose names are known takes one a person is not asked
/// about (#1043). It has one function, `tidy`.
pub fn prompt_in(pane: &PaneId, cwd: &str) -> terminal_core::PtyChunk {
    let marks = format!("\x1b]7;file://localhost{cwd}\x07\x1b]133;A\x07$ \x1b]133;B\x07");
    let mut chunk = chunk(pane, &marks);
    chunk.signed_marks = vec![names(&[("tidy", "")])];
    chunk
}

/// The mark zsh says its names in: each alias with its text, and a function with none.
pub fn names(said: &[(&str, &str)]) -> String {
    use base64::Engine;
    let table: Vec<String> = said.iter().map(|(n, is)| format!("{n}\0{is}\0")).collect();
    let table = base64::engine::general_purpose::STANDARD.encode(table.concat());
    format!("7373;aliases={table};other=;sig=1.2.3")
}
