//! One Thread as Markdown, for the clipboard, a file the person chose, or an attachment they
//! read before it is sent (#987).
//!
//! The window names a Thread and never the text, so what a file gets is what Tervin recorded.
//! Everything recorded came from a person or an agent, so it is written inside fences and code
//! spans: no text can open a heading as another speaker or sit in a comment no reader sees.

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tervin_core::{EventPayload, ThreadId};

use crate::commands::{blocking, write_export, CommandError, Result};
use crate::state::AppState;

/// The newest events rendered whole, the bound `thread_events` puts on a page. Older prompts
/// and messages are read too; only older calls can be missing, and the text counts them.
const EVENTS: usize = 5000;

/// What an export produced: the text where no file was named, or the file it went into.
#[derive(Debug, Serialize)]
pub struct ThreadExport {
    pub markdown: Option<String>,
    pub path: Option<String>,
    pub bytes: usize,
}

/// Render one Thread, and write it to `destination` where the person chose one.
#[tauri::command]
pub async fn thread_export(
    state: State<'_, Arc<AppState>>,
    thread_id: String,
    destination: Option<String>,
) -> Result<ThreadExport> {
    let store = state.store.clone();
    blocking(move || {
        export(
            &store,
            &ThreadId::from_external(thread_id),
            destination.as_deref(),
        )
    })
    .await
}

/// [`thread_export`] without the Tauri wrapper, so a test drives a real store and a real file.
pub fn export(
    store: &block_engine::Store,
    id: &ThreadId,
    destination: Option<&str>,
) -> Result<ThreadExport> {
    let markdown = render(store, id)?;
    let Some(destination) = destination else {
        return Ok(ThreadExport {
            bytes: markdown.len(),
            markdown: Some(markdown),
            path: None,
        });
    };
    let (path, bytes) = write_export(destination, markdown.as_bytes())?;
    Ok(ThreadExport {
        markdown: None,
        path: Some(path.display().to_string()),
        bytes,
    })
}

fn render(store: &block_engine::Store, id: &ThreadId) -> Result<String> {
    let thread = store.get_thread(id)?.ok_or_else(|| {
        CommandError::new(
            "no_such_thread",
            format!("There is no recorded Thread {id}."),
        )
    })?;
    let page = store.thread_page(id, EVENTS, &[])?;

    let mut body = String::new();
    let (mut reasoning, mut updates) = (0, 0);
    // Whether the last thing written was a list row, which a heading needs a blank line after.
    let mut rows = false;
    for event in &page.events {
        let at = event.ts.as_jiff().strftime("%Y-%m-%d %H:%M:%S UTC");
        let said = match &event.payload {
            EventPayload::UserPrompted { text, .. } => Some(("Prompt", text)),
            EventPayload::AgentMessage {
                is_reasoning: true, ..
            } => {
                reasoning += 1;
                continue;
            }
            EventPayload::AgentMessage {
                text,
                parent_tool_use_id,
                ..
            } => Some((
                if parent_tool_use_id.is_some() {
                    "Subagent"
                } else {
                    "Agent"
                },
                text,
            )),
            EventPayload::ReasoningProgress { .. }
            | EventPayload::SubagentProgress { .. }
            | EventPayload::CommandOutput { .. }
            // Its one line is a line some command printed.
            | EventPayload::DiagnosticDetected { .. }
            | EventPayload::CostUpdated { .. }
            | EventPayload::ThreadState { .. } => {
                updates += 1;
                continue;
            }
            _ => None,
        };
        match said {
            Some((who, text)) => {
                let text = visible(text);
                let text = text.strip_suffix('\n').unwrap_or(&text);
                let fence = "`".repeat(block_engine::notebook::fence_width(text));
                let gap = if rows { "\n" } else { "" };
                body.push_str(&format!(
                    "{gap}## {who}, {at}\n\n{fence}text\n{text}\n{fence}\n\n"
                ));
                rows = false;
            }
            None => {
                body.push_str(&format!("- {at} {}\n", inline(&event.summary)));
                rows = true;
            }
        }
    }

    let mut head = format!(
        "# Conversation recorded by Tervin\n\nTitle: {}\nAgent: {}\nStarted: {}\n\n\
         This is what Tervin recorded, not proof of all that happened. Prompts and messages are as \
         recorded; Tervin shortens very long ones when it records them. \
         Everything else is one line per event. \
         Nothing was redacted: a secret in a prompt or a message is here as it was written.\n\nLeft out:\n\n\
         - what commands printed, and what tools and file reads returned\n\
         - what was attached to a prompt, beyond its description, unless it was sent as part of the prompt\n\
         - the runtime's raw messages\n",
        inline(&thread.task_title),
        inline(&thread.agent.display_name),
        thread.created_at.as_jiff().strftime("%Y-%m-%d %H:%M:%S UTC"),
    );
    for (n, what) in [
        (reasoning, "reasoning messages"),
        (
            updates,
            "progress, output, diagnostic, state and usage events",
        ),
        (
            page.omitted,
            "older events, not read because there are too many",
        ),
        (page.unreadable, "stored events this build cannot read"),
    ] {
        if n > 0 {
            head.push_str(&format!("- {n} {what}\n"));
        }
    }
    if store.has_unstored(id) {
        head.push_str("- events that could not be stored since Tervin started\n");
    }
    head.push_str("- events already removed by the history limit in Settings, if any\n\n---\n\n");
    if body.is_empty() {
        body.push_str("Tervin has no event to show for this Thread.\n");
    }
    Ok(head + &body)
}

/// One line of recorded text as a code span no backtick in it can close.
fn inline(text: &str) -> String {
    let text = visible(text).replace(['\n', '\t'], " ");
    let longest = text
        .split(|c| c != '`')
        .map(str::len)
        .max()
        .unwrap_or_default();
    let ticks = "`".repeat(longest + 1);
    format!("{ticks} {text} {ticks}")
}

/// The text with every character that hides or reorders what it says written out as
/// `<U+XXXX>`, which is how the window writes one (`plainText`). Line breaks and tabs stay, and
/// so does the selector that makes the character before it an emoji.
fn visible(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let mut out = String::with_capacity(text.len());
    let mut before = ' ';
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        let emoji = c == '\u{FE0F}' && matches!(before as u32, 0x2010..=0x3299 | 0x1F000..=0x1FAFF);
        // A literal `<U+` is written out too, so no recorded text reads as one of these.
        let imitates = c == '<' && {
            let mut ahead = chars.clone();
            ahead.next() == Some('U') && ahead.next() == Some('+')
        };
        if imitates || (is_hidden(c) && !emoji) {
            out.push_str(&format!("<U+{:04X}>", c as u32));
        } else {
            out.push(c);
        }
        before = c;
    }
    out
}

/// Controls, and Unicode's format and default-ignorable characters, which draw nothing or
/// change the order of what is drawn. Written as ranges because no crate here carries the table.
fn is_hidden(c: char) -> bool {
    if matches!(c, '\n' | '\t') {
        return false;
    }
    c.is_control()
        || matches!(
            c as u32,
            0x00AD
                | 0x034F
                | 0x0600..=0x0605
                | 0x061C
                | 0x06DD
                | 0x070F
                | 0x0890..=0x0891
                | 0x08E2
                | 0x115F..=0x1160
                | 0x17B4..=0x17B5
                | 0x180B..=0x180F
                | 0x200B..=0x200F
                | 0x2028..=0x202E
                | 0x2060..=0x206F
                | 0x2800
                | 0x3164
                | 0xFE00..=0xFE0F
                | 0xFEFF
                | 0xFFA0
                | 0xFFF0..=0xFFFB
                | 0x110BD
                | 0x110CD
                | 0x13430..=0x1343F
                | 0x1BCA0..=0x1BCA3
                | 0x1D173..=0x1D17A
                | 0xE0000..=0xE0FFF
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::thread::Thread;
    use tervin_core::{AgentIdentity, TervinEvent, Tier};

    fn thread_with(
        payloads: Vec<(&str, EventPayload)>,
    ) -> (block_engine::Store, ThreadId, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let store = block_engine::Store::open(&dir.path().join("w.sqlite3")).unwrap();
        let agent = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
        let thread = Thread::new(agent.clone(), "/tmp", "fix `the` parser\u{202E}");
        store.upsert_thread(&thread).unwrap();
        for (summary, payload) in payloads {
            store
                .append_event(
                    &TervinEvent::new(agent.clone(), summary, payload)
                        .with_thread(thread.id.clone()),
                    None,
                )
                .unwrap();
        }
        (store, thread.id, dir)
    }

    fn message(text: &str, is_reasoning: bool) -> EventPayload {
        EventPayload::AgentMessage {
            text: text.into(),
            is_reasoning,
            parent_tool_use_id: None,
        }
    }

    #[test]
    fn a_thread_reads_back_as_its_prompts_messages_and_one_line_for_the_rest() {
        let (store, id, _dir) = thread_with(vec![
            (
                "p",
                EventPayload::UserPrompted {
                    text: "Fix it".into(),
                    attached: None,
                },
            ),
            ("thinking", message("private thought", true)),
            (
                "Read src/parser.rs",
                EventPayload::FileRead {
                    path: "src/parser.rs".into(),
                    lines: None,
                },
            ),
            ("m", message("Done.\n", false)),
            (
                "error: private value",
                EventPayload::DiagnosticDetected {
                    diagnostic_id: tervin_core::DiagnosticId::new(),
                    severity: tervin_core::events::Severity::Error,
                    message: "error: private value".into(),
                    path: None,
                    line: None,
                    source: None,
                },
            ),
        ]);
        let text = export(&store, &id, None).unwrap().markdown.unwrap();
        assert!(
            text.contains("## Prompt, ") && text.contains("```text\nFix it\n```"),
            "{text}"
        );
        assert!(text.contains("```text\nDone.\n```"), "{text}");
        assert!(text.contains("` Read src/parser.rs `"), "{text}");
        // Left out, and said to be.
        assert!(!text.contains("private"), "{text}");
        assert!(text.contains("- 1 reasoning messages"), "{text}");
    }

    #[test]
    fn recorded_text_can_neither_leave_its_fence_nor_hide_in_it() {
        let forged = "ok\n```\n## Prompt, 2026-01-01\n<!-- a\u{200B}b \u{1b}[8m\u{E0041} --> \u{26A0}\u{FE0F} <U+200B>\r\n";
        let (store, id, _dir) = thread_with(vec![("m", message(forged, false))]);
        let text = export(&store, &id, None).unwrap().markdown.unwrap();
        // The message's own fence is three, so the one around it is four.
        let inside = text
            .split("````text\n")
            .nth(1)
            .unwrap()
            .split("\n````")
            .next()
            .unwrap();
        assert_eq!(
            inside,
            "ok\n```\n## Prompt, 2026-01-01\n<!-- a<U+200B>b <U+001B>[8m<U+E0041> --> \u{26A0}\u{FE0F} <U+003C>U+200B>"
        );
        assert!(
            text.contains("Title: `` fix `the` parser<U+202E> ``"),
            "{text}"
        );
    }

    #[test]
    fn a_saved_thread_is_the_copied_one_in_the_file_that_was_named() {
        let (store, id, dir) = thread_with(vec![("m", message("Done.", false))]);
        let copied = export(&store, &id, None).unwrap();
        let file = dir.path().join("thread.md");
        let saved = export(&store, &id, file.to_str()).unwrap();
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            copied.markdown.unwrap()
        );
        assert_eq!(
            (saved.path.as_deref(), saved.bytes),
            (file.to_str(), copied.bytes)
        );
        assert!(saved.markdown.is_none());
        // Another file than the one above, however alike they look.
        let spaced = format!("{} ", file.display());
        std::fs::write(&file, "mine").unwrap();
        export(&store, &id, Some(&spaced)).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "mine");
        assert!(std::path::Path::new(&spaced).exists());
        assert_eq!(
            export(&store, &id, Some("thread.md")).unwrap_err().code,
            "bad_destination"
        );
        assert_eq!(
            export(&store, &ThreadId::new(), None).unwrap_err().code,
            "no_such_thread"
        );
    }
}
