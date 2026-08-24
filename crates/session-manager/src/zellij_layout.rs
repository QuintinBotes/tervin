//! zellij's KDL layout files, read as a pane tree.
//!
//! A layout is the one artefact zellij users share: a file that arrives with a cloned
//! repository saying "these panes, in this shape, in these directories". Importing one
//! is not emulating zellij — nothing here runs zellij, and the imported tabs are
//! Tervin's own panes — it is reading the geometry, because geometry is the part that
//! is portable. Everything in the file that is not geometry is either named in a note
//! or refused by name; nothing is guessed at, and nothing is dropped in silence.
//!
//! ## The mapping
//!
//! | zellij | Tervin |
//! |---|---|
//! | `tab` | one tab; a layout with panes and no `tab` node is one tab |
//! | `split_direction="vertical"` | [`SplitDirection::Row`] — children side by side |
//! | `split_direction="horizontal"`, or absent | [`SplitDirection::Column`] — stacked |
//! | `size="40%"` | that fraction; unsized siblings share what is left over |
//! | `size=5` | equal shares for the whole split, and a note saying why |
//! | `cwd` | inherited layout → tab → pane, an absolute one replacing what it inherited |
//! | `command` and `args` | one command line per pane, typed at its prompt, never sent |
//!
//! The direction pair is the easiest thing here to read backwards, so it is worth
//! saying twice: zellij's `"vertical"` describes the *divider*, and a vertical divider
//! puts panes side by side. Tervin's `row` describes the *children*, and children in a
//! row are side by side. They are the same arrangement under two spellings.
//!
//! ## What is imported as a note rather than as a pane
//!
//! Each of these is a thing the file asks for that Tervin has nowhere to put. The note
//! names it, because a layout that quietly comes back with fewer panes than the file
//! describes is a layout the user has to diff by eye to trust.
//!
//! - **Plugin panes** (`plugin location="zellij:tab-bar"`). A plugin is zellij's own
//!   program running inside zellij; there is no command for a shell to run.
//! - **Floating panes.** Tervin's panes tile. There is no floating layer to put them in.
//! - **Swap layouts** (`swap_tiled_layout`, `swap_floating_layout`) and
//!   `new_tab_template`: arrangements zellij switches to later, not the one it draws.
//! - **`edit=`**: the pane is imported, the editor is not — which editor zellij opens
//!   is decided by its own configuration and by `$EDITOR`, neither of which is here.
//! - **Absolute sizes** (`size=5`): rows and columns are a measurement of the terminal
//!   the layout was written on, and this is not that terminal.
//!
//! ## What is refused, and what a refusal is
//!
//! A refusal is one sentence that names the file, says what stopped the import, and
//! ends "Nothing was imported." — so that a half-import is never something the user
//! has to notice for themselves. A layout is refused when it is not there, is not
//! text, is not KDL, is KDL but has no `layout` node, describes no pane at all, or
//! declares node types of its own with `pane_template` / `tab_template`. The last is
//! the only interesting one: expanding a template is running zellij's own layout
//! engine, and a reader that guessed at it would produce a shape the user never wrote.
//! The refusal says what to do instead, which is a thing this crate observed rather
//! than assumed: a session started from a templated layout dumps it fully expanded.

use std::path::{Path, PathBuf};

use kdl::{KdlDocument, KdlNode, KdlValue};
use serde::{Deserialize, Serialize};

use SplitDirection::{Column, Row};

/// The most of one layout file this will read.
///
/// The largest real layout there is, is the one a session dumps: zellij 0.44.3's
/// default session dumps about five kilobytes, most of it the standard swap layouts.
/// A megabyte is two hundred times that, and exists so that a file which is not a
/// layout at all — a log somebody redirected, a truncated write — costs a refusal
/// rather than the memory it happens to be.
const MAX_LAYOUT_BYTES: u64 = 1 << 20;

/// Which way a split's children are arranged.
///
/// `row` and `column` are the two directions `ui/src/lib/panes.ts` already has, spelled
/// the way that file spells them, so the value crosses IPC without a translation step
/// in the middle. A translation step is exactly where a pair like this gets one arm
/// swapped, and a swapped arm draws a plausible layout that is not the file's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SplitDirection {
    /// Side by side, left to right.
    Row,
    /// Stacked, top to bottom.
    Column,
}

/// One pane, as the layout describes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportedPane {
    /// The title the layout gave this pane, if it gave one.
    pub name: Option<String>,
    /// Where the pane opens, after `cwd` has been inherited down the tree.
    pub cwd: Option<PathBuf>,
    /// The command line the layout would have run, as one string.
    ///
    /// It is carried so that it can be *typed at the pane's prompt and left there*,
    /// which is the same rule a launch configuration's command follows and is written
    /// down in `ui/src/lib/layouts.ts`: the line was written by whoever wrote the
    /// layout, and this file arrives with a `git clone`. Reading it out is not consent
    /// to run it.
    pub command: Option<String>,
}

/// A pane, or a split of panes — the tree `ui/src/lib/panes.ts` draws.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ImportedNode {
    Leaf(ImportedPane),
    Split {
        direction: SplitDirection,
        /// One fraction per child, summing to 1.
        fractions: Vec<f32>,
        children: Vec<ImportedNode>,
    },
}

/// One tab of an imported layout.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportedTab {
    /// The tab's name in the layout. `None` where the layout named none: a tab with no
    /// name is not a tab called "Tab #1", and inventing zellij's numbering here would
    /// put a name on screen that is not in the file.
    pub name: Option<String>,
    /// The tab's own `cwd`, after the layout's has been inherited into it.
    pub cwd: Option<PathBuf>,
    pub root: ImportedNode,
}

/// A layout that was read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LayoutImport {
    /// What the notes and any refusal call this layout: an abbreviated path for a file,
    /// and a phrase for text that has no path — the layout a running session dumped.
    pub source: String,
    pub tabs: Vec<ImportedTab>,
    /// One sentence per thing the file asked for that the import does not carry.
    /// Empty when the tree is the whole of the file.
    pub notes: Vec<String>,
}

/// Read a zellij layout file into a pane tree, or say why nothing was imported.
///
/// The caller hands this a path the user chose, so "not there" is not a file they do
/// not have — it is a path that stopped existing between the dialog and the read, and
/// a thing to say rather than to skip. That is `palette::read_terminal_file`'s rule,
/// and this reader is the same shape for the same reason.
pub fn import(path: &Path) -> Result<LayoutImport, String> {
    let source = tervin_core::paths::abbreviate(path);
    let text = read_capped_text(path, &source)?;
    import_text(&text, &source)
}

/// [`import`], for layout text that has no file behind it.
///
/// The layout of a running session arrives as the stdout of `zellij action dump-layout`
/// and never touches the disk, so the parser takes text and the reader adds the read.
/// `source` is what the sentences will call it.
pub fn import_text(text: &str, source: &str) -> Result<LayoutImport, String> {
    let document = KdlDocument::parse_v1(text).map_err(|error| not_kdl(&error, text, source))?;

    let mut reading = Reading {
        source: source.to_string(),
        notes: Vec::new(),
    };

    let mut layouts = document
        .nodes()
        .iter()
        .filter(|node| node.name().value() == "layout");
    let Some(layout) = layouts.next() else {
        return Err(format!(
            "{source} is KDL, but it is not a zellij layout: there is no `layout` node \
             in it. Nothing was imported."
        ));
    };
    if layouts.next().is_some() {
        reading.note(
            "This file has more than one `layout` node in it. Tervin imported the \
             first; zellij reads the first too.",
        );
    }

    let body = layout.children();
    let empty = KdlDocument::new();
    let body = body.unwrap_or(&empty);

    // Templates before any other reading: they change what every other node in the file
    // means, so a partial import made without them would be a shape the layout does not
    // describe.
    if let Some(refusal) = reading.declared_template(body) {
        return Err(refusal);
    }

    let root_cwd = string_of(body.get_arg("cwd"));
    let root_cwd = root_cwd.map(PathBuf::from);

    let template = body
        .nodes()
        .iter()
        .find(|node| node.name().value() == "default_tab_template");
    if let Some(template) = template {
        if !has_children_slot(template) {
            return Err(format!(
                "{source} has a `default_tab_template` with no `children` node inside \
                 it, so there is nowhere in the template for a tab's own panes to go. \
                 zellij refuses this layout too. Nothing was imported."
            ));
        }
    }

    let tab_nodes: Vec<&KdlNode> = body
        .nodes()
        .iter()
        .filter(|node| node.name().value() == "tab")
        .collect();
    let loose_panes: Vec<&KdlNode> = body
        .nodes()
        .iter()
        .filter(|node| node.name().value() == "pane")
        .collect();

    for node in body.nodes() {
        reading.note_unread_layout_node(node);
    }

    if tab_nodes.is_empty() && loose_panes.is_empty() {
        return Err(format!(
            "{source} is a zellij layout with no panes and no tabs in it. Nothing was \
             imported."
        ));
    }
    if !tab_nodes.is_empty() && !loose_panes.is_empty() {
        reading.note(
            "This layout has panes beside its tabs at the top level. Tervin imported \
             the tabs; the loose panes were not imported, because a layout that mixes \
             the two does not say which tab they belong to.",
        );
    }

    let mut tabs = Vec::new();
    if tab_nodes.is_empty() {
        // A layout that is only panes is one tab, unnamed. zellij draws it as the
        // session's single tab, and it is the shape every short example is written in.
        if let Some(root) = group(&loose_panes, root_cwd.as_ref(), Column, &mut reading) {
            tabs.push(ImportedTab {
                name: None,
                cwd: root_cwd.clone(),
                root,
            });
        }
    } else {
        for node in tab_nodes {
            if let Some(tab) = tab(node, root_cwd.as_ref(), template, &mut reading) {
                tabs.push(tab);
            }
        }
    }

    if tabs.is_empty() {
        // Panes were described and none of them survived — every one was a plugin, or
        // floated, or both. A zero-tab success would be a window that opens empty with
        // nothing said, so this is a refusal, and it carries the notes that explain it.
        let why = reading
            .notes
            .first()
            .cloned()
            .unwrap_or_else(|| "None of its panes could be imported.".to_string());
        return Err(format!(
            "{source} describes no pane Tervin can open. {why} Nothing was imported."
        ));
    }

    Ok(LayoutImport {
        source: source.to_string(),
        tabs,
        notes: reading.notes,
    })
}

/// The notes an import collects, and the name it calls the file by.
struct Reading {
    source: String,
    notes: Vec<String>,
}

impl Reading {
    /// Add a note, unless the same sentence is already there.
    ///
    /// Deduplicated because the interesting cases repeat: a layout with six panes sized
    /// in rows would otherwise say the same thing six times, and a list of six identical
    /// sentences reads as noise rather than as an answer.
    fn note(&mut self, text: impl Into<String>) {
        let text = text.into();
        if !self.notes.contains(&text) {
            self.notes.push(text);
        }
    }

    /// The refusal for a layout that declares node types of its own, if it does.
    ///
    /// The layout's own body and no deeper. A swap layout may carry templates of its
    /// own and is skipped whole, so searching the document would refuse a file over a
    /// part of it nothing reads — and the file it would refuse most often is the dump
    /// this refusal's own sentence sends people to fetch.
    fn declared_template(&self, body: &KdlDocument) -> Option<String> {
        let source = &self.source;
        for node in body.nodes() {
            let kind = node.name().value();
            if kind != "pane_template" && kind != "tab_template" {
                continue;
            }
            let named = string_of(node.get("name"))
                .map(|name| format!(" named `{name}`"))
                .unwrap_or_default();
            return Some(format!(
                "{source} declares a `{kind}`{named}, which gives this layout node \
                 types of its own. Expanding those is running zellij's layout engine, \
                 and Tervin reads the file rather than running zellij — so a layout \
                 that names its own nodes is refused rather than guessed at. Start a \
                 session with it and import `zellij action dump-layout` instead: the \
                 layout a session dumps has every template already expanded. Nothing \
                 was imported."
            ));
        }
        None
    }

    /// Note a top-level node that is not a tab, a pane or something already read.
    fn note_unread_layout_node(&mut self, node: &KdlNode) {
        match node.name().value() {
            "tab" | "pane" | "cwd" | "default_tab_template" => {}
            "swap_tiled_layout" | "swap_floating_layout" => self.note(
                "This layout carries swap layouts — the alternative arrangements zellij \
                 switches between as the number of panes changes. Tervin imported the \
                 arrangement the layout draws and none of the alternatives.",
            ),
            "new_tab_template" => self.note(
                "This layout carries a `new_tab_template`, the shape zellij gives a tab \
                 opened later. Tervin imported the tabs the layout draws now.",
            ),
            "floating_panes" => self.note(FLOATING),
            other => self.note(format!(
                "This layout has a `{other}` at the top level, which Tervin does not \
                 read. Nothing in it was imported."
            )),
        }
    }
}

/// One tab, with the default tab template resolved around it when there is one.
fn tab(
    node: &KdlNode,
    layout_cwd: Option<&PathBuf>,
    template: Option<&KdlNode>,
    reading: &mut Reading,
) -> Option<ImportedTab> {
    let name = string_of(node_value(node, "name"));
    let cwd = inherit(layout_cwd, string_of(node_value(node, "cwd")));
    let direction = direction_of(node, reading);

    let body = node.children();
    let empty = KdlDocument::new();
    let body = body.unwrap_or(&empty);
    for child in body.nodes() {
        match child.name().value() {
            "pane" => {}
            "floating_panes" => reading.note(FLOATING),
            other if PANE_ATTRIBUTES.contains(&other) => {}
            other => reading.note(format!(
                "A tab in this layout has a `{other}` in it, which Tervin does not \
                 read. Nothing in it was imported."
            )),
        }
    }
    let panes: Vec<&KdlNode> = body
        .nodes()
        .iter()
        .filter(|child| child.name().value() == "pane")
        .collect();

    // A tab with no panes of its own is a tab with one pane — zellij's own reading of
    // `tab name="scratch"`, and the shape half the examples in its documentation use.
    let own = if panes.is_empty() {
        Some(ImportedNode::Leaf(ImportedPane {
            name: None,
            cwd: cwd.clone(),
            command: None,
        }))
    } else {
        group(&panes, cwd.as_ref(), direction, reading)
    };

    let root = match template {
        Some(template) => {
            let mut slot = own;
            let body = template.children();
            let empty = KdlDocument::new();
            let nodes: Vec<&KdlNode> = body.unwrap_or(&empty).nodes().iter().collect();
            around_children(&nodes, cwd.as_ref(), Column, &mut slot, reading)
        }
        None => own,
    }?;

    Some(ImportedTab { name, cwd, root })
}

/// A list of sibling `pane` nodes as one node: the pane itself when one survives, a
/// split when several do, and nothing when none does.
///
/// Collapsing a one-child split is not a tidy-up: `panes.ts` normalises a split of one
/// child away on every operation, so producing one here would make an import that
/// changes shape the first time the user touches it.
fn group(
    nodes: &[&KdlNode],
    cwd: Option<&PathBuf>,
    direction: SplitDirection,
    reading: &mut Reading,
) -> Option<ImportedNode> {
    let mut children = Vec::new();
    let mut requested = Vec::new();
    for node in nodes {
        if let Some(child) = pane(node, cwd, reading) {
            requested.push(requested_size(node, reading));
            children.push(child);
        }
    }
    finish(children, requested, direction, reading)
}

/// [`group`], for a template body: the same walk, with the tab's own panes dropped in
/// wherever the template's `children` node sits.
fn around_children(
    nodes: &[&KdlNode],
    cwd: Option<&PathBuf>,
    direction: SplitDirection,
    slot: &mut Option<ImportedNode>,
    reading: &mut Reading,
) -> Option<ImportedNode> {
    let mut children = Vec::new();
    let mut requested = Vec::new();
    for node in nodes {
        let built = match node.name().value() {
            "children" => slot.take(),
            "pane" if has_children_slot(node) => {
                let body = node.children();
                let empty = KdlDocument::new();
                let inner: Vec<&KdlNode> = body.unwrap_or(&empty).nodes().iter().collect();
                let cwd = inherit(cwd, string_of(node_value(node, "cwd")));
                around_children(
                    &inner,
                    cwd.as_ref(),
                    direction_of(node, reading),
                    slot,
                    reading,
                )
            }
            "pane" => pane(node, cwd, reading),
            // Anything else in a template body is an attribute of the template, not a
            // pane of it; the pane walk is what names the ones Tervin does not read.
            _ => None,
        };
        if let Some(built) = built {
            requested.push(requested_size(node, reading));
            children.push(built);
        }
    }
    finish(children, requested, direction, reading)
}

/// The node a list of kept children makes.
fn finish(
    mut children: Vec<ImportedNode>,
    requested: Vec<Requested>,
    direction: SplitDirection,
    reading: &mut Reading,
) -> Option<ImportedNode> {
    match children.len() {
        0 => None,
        1 => children.pop(),
        _ => Some(ImportedNode::Split {
            direction,
            fractions: fractions(&requested, reading),
            children,
        }),
    }
}

/// One `pane` node: a leaf, a split of the panes inside it, or nothing when the pane is
/// one Tervin has nowhere to put.
fn pane(node: &KdlNode, cwd: Option<&PathBuf>, reading: &mut Reading) -> Option<ImportedNode> {
    let body = node.children();
    let empty = KdlDocument::new();
    let body = body.unwrap_or(&empty);

    if let Some(plugin) = body.nodes().iter().find(|n| n.name().value() == "plugin") {
        let location =
            string_of(node_value(plugin, "location")).unwrap_or_else(|| "unnamed".to_string());
        reading.note(format!(
            "A pane in this layout runs the zellij plugin `{location}`. A plugin is a \
             program of zellij's own, not a command a shell can run, so the pane was \
             not imported."
        ));
        return None;
    }

    // Named before the pane is read either way, because an unrecognised child node is
    // the one that might have been a whole pane. An unrecognised *property* is not
    // worth a note: a property is always an attribute of the pane it sits on.
    for child in body.nodes() {
        let name = child.name().value();
        if name != "pane" && !PANE_ATTRIBUTES.contains(&name) {
            reading.note(format!(
                "A pane in this layout has a `{name}` in it, which Tervin does not \
                 read. Nothing in it was imported."
            ));
        }
    }

    let cwd = inherit(cwd, string_of(node_value(node, "cwd")));

    let inner: Vec<&KdlNode> = body
        .nodes()
        .iter()
        .filter(|child| child.name().value() == "pane")
        .collect();
    if !inner.is_empty() {
        let mut direction = direction_of(node, reading);
        if truthy(node_value(node, "stacked")) {
            // zellij shows one pane of a stack at a time. Tervin has no stack, so the
            // panes are all there and all visible; the note is what stops that from
            // being a surprise.
            reading.note(
                "A pane in this layout is a stack (`stacked=true`), which zellij shows \
                 one pane of at a time. Tervin has no stacked pane, so its panes were \
                 imported one above another, all visible at once.",
            );
            direction = Column;
        }
        return group(&inner, cwd.as_ref(), direction, reading);
    }

    if let Some(file) = string_of(node_value(node, "edit")) {
        reading.note(format!(
            "A pane in this layout opens `{file}` in an editor. The pane was imported \
             and the editor was not: which editor zellij opens is decided by its own \
             configuration and by $EDITOR, and neither is in this file."
        ));
    }

    Some(ImportedNode::Leaf(ImportedPane {
        name: string_of(node_value(node, "name")),
        cwd,
        command: command_of(node),
    }))
}

/// The pane node names that are arguments of a pane rather than panes inside it.
///
/// The list exists so that a node which is *not* on it can be named in a note: an
/// unknown child node is the one that might have been a whole pane, and losing a pane
/// without saying so is losing geometry the user asked for. Properties on the same
/// node — `focus=true`, `borderless=true` — are not checked against anything, because
/// a property is always an attribute and never a pane.
const PANE_ATTRIBUTES: &[&str] = &[
    "args",
    "borderless",
    "close_on_exit",
    "command",
    "cwd",
    "default_bg",
    "default_fg",
    "edit",
    "exclude_from_sync",
    "expanded",
    "focus",
    "height",
    "hide_floating_panes",
    "name",
    "size",
    "split_direction",
    "stacked",
    "start_suspended",
    "width",
    "x",
    "y",
];

/// The sentence for a floating pane, written once because two walks reach it.
const FLOATING: &str = "This layout has floating panes in it. Tervin's panes tile and \
                        there is no floating layer to put them in, so they were not \
                        imported.";

/// What a child asked for as its share of a split.
enum Requested {
    /// A percentage, as a fraction of the whole.
    Percent(f64),
    /// A number of rows or columns, which does not survive the move to another
    /// terminal.
    Fixed,
    /// Nothing, which in zellij means "share what the sized panes left".
    Unset,
}

fn requested_size(node: &KdlNode, reading: &mut Reading) -> Requested {
    let Some(value) = node_value(node, "size") else {
        return Requested::Unset;
    };
    match value {
        KdlValue::Integer(_) | KdlValue::Float(_) => Requested::Fixed,
        KdlValue::String(text) => match text.strip_suffix('%') {
            Some(digits) => match digits.trim().parse::<f64>() {
                Ok(percent) if percent > 0.0 => Requested::Percent(percent / 100.0),
                _ => {
                    reading.note(format!(
                        "A pane in this layout asks for a size of `{text}`, which is \
                         not a size Tervin could read. Its split was divided equally."
                    ));
                    Requested::Unset
                }
            },
            None => Requested::Fixed,
        },
        _ => Requested::Unset,
    }
}

/// Fractions for one split, summing to 1.
///
/// Equal shares are the answer whenever the file's own sizes cannot be honoured, and
/// the note is what keeps that from being a silent invention: an equal split is a
/// perfectly reasonable arrangement and an entirely different one from what was asked
/// for, which is exactly the kind of difference that is hard to see and easy to trust.
fn fractions(requested: &[Requested], reading: &mut Reading) -> Vec<f32> {
    let count = requested.len();
    // Only ever called for a split, and a split has at least two children.
    let equal = vec![1.0 / count.max(1) as f32; count];

    if requested.iter().any(|r| matches!(r, Requested::Fixed)) {
        reading.note(
            "This layout sizes some panes in rows or columns (`size=5`) rather than in \
             percentages. That is a measurement of the terminal it was written on, so \
             the panes in those splits were given equal shares instead.",
        );
        return equal;
    }

    let claimed: f64 = requested
        .iter()
        .filter_map(|r| match r {
            Requested::Percent(percent) => Some(*percent),
            _ => None,
        })
        .sum();
    let without_size = requested
        .iter()
        .filter(|r| matches!(r, Requested::Unset))
        .count();

    if claimed <= 0.0 {
        return equal;
    }
    if without_size > 0 && claimed >= 1.0 {
        reading.note(
            "In one of this layout's splits the percentages already add up to the whole \
             of it while another pane in the same split asks for no size at all. Tervin \
             gave every pane in that split an equal share rather than one of them \
             nothing.",
        );
        return equal;
    }

    let each = if without_size > 0 {
        (1.0 - claimed) / without_size as f64
    } else {
        0.0
    };
    let raw: Vec<f64> = requested
        .iter()
        .map(|r| match r {
            Requested::Percent(percent) => *percent,
            Requested::Unset => each,
            // Unreachable: a Fixed anywhere in the split returned equal shares above.
            Requested::Fixed => 0.0,
        })
        .collect();
    let total: f64 = raw.iter().sum();
    if total <= 0.0 {
        return equal;
    }
    // Normalised rather than trusted: zellij's own dumps write three panes as 33% each,
    // and fractions that do not sum to 1 draw a gap at the edge of the pane tree.
    raw.iter().map(|value| (value / total) as f32).collect()
}

/// The command line a pane would have run, quoted so that it is the same command line
/// when it is read back off a prompt.
///
/// `args "-c" "tail -f /var/log/x"` is one argument that contains spaces, and joining
/// on a space would turn it into three. The line is going to be typed at a shell
/// prompt, so it is quoted the way a shell reads it.
fn command_of(node: &KdlNode) -> Option<String> {
    let program = string_of(node_value(node, "command"))?;
    let mut line = shell_word(&program);
    if let Some(args) = node.children().and_then(|body| body.get("args")) {
        for entry in args.entries() {
            if entry.name().is_some() {
                continue;
            }
            if let Some(arg) = entry.value().as_string() {
                line.push(' ');
                line.push_str(&shell_word(arg));
            }
        }
    }
    Some(line)
}

/// One word of a shell command line, quoted only when it needs to be.
///
/// Single quotes, because inside them a shell expands nothing at all: a layout is a
/// file that arrives with a clone, and a `$(…)` in one of its arguments must reach the
/// prompt as the characters the file contains and not as a substitution.
fn shell_word(word: &str) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "_@%+=:,./-".contains(c);
    if !word.is_empty() && word.chars().all(plain) {
        return word.to_string();
    }
    format!("'{}'", word.replace('\'', r"'\''"))
}

/// A pane or tab's `split_direction`, in the pane tree's words.
fn direction_of(node: &KdlNode, reading: &mut Reading) -> SplitDirection {
    match string_of(node_value(node, "split_direction")).as_deref() {
        // A vertical divider puts panes side by side; see the module doc.
        Some("vertical") => Row,
        Some("horizontal") | None => Column,
        Some(other) => {
            reading.note(format!(
                "This layout asks for a split direction of `{other}`, which zellij does \
                 not have either. Those panes were stacked, which is what a zellij pane \
                 with no split direction gets."
            ));
            Column
        }
    }
}

/// A `cwd` under the one it inherits, with an absolute path replacing what it inherited
/// — which is `Path::join`'s own rule and zellij's.
fn inherit(base: Option<&PathBuf>, own: Option<String>) -> Option<PathBuf> {
    match (base, own) {
        (Some(base), Some(own)) => Some(base.join(own)),
        (Some(base), None) => Some(base.clone()),
        (None, Some(own)) => Some(PathBuf::from(own)),
        (None, None) => None,
    }
}

/// Whether a template body has a `children` node anywhere inside it.
fn has_children_slot(node: &KdlNode) -> bool {
    let Some(body) = node.children() else {
        return false;
    };
    nodes_anywhere(body).any(|node| node.name().value() == "children")
}

/// Every node in a document, at every depth.
fn nodes_anywhere(document: &KdlDocument) -> Box<dyn Iterator<Item = &KdlNode> + '_> {
    Box::new(document.nodes().iter().flat_map(|node| {
        std::iter::once(node).chain(
            node.children()
                .map(nodes_anywhere)
                .unwrap_or_else(|| Box::new(std::iter::empty())),
        )
    }))
}

/// One of a node's arguments, whichever of the two ways the layout wrote it.
///
/// zellij's documentation offers both spellings on the same page — `pane cwd="/"` and
/// `pane { cwd "/" }` — and files in the wild mix them within one pane, so a reader
/// that knew only one would read half of a real layout.
fn node_value<'a>(node: &'a KdlNode, key: &str) -> Option<&'a KdlValue> {
    node.get(key)
        .or_else(|| node.children().and_then(|body| body.get_arg(key)))
}

fn string_of(value: Option<&KdlValue>) -> Option<String> {
    value?.as_string().map(str::to_string)
}

fn truthy(value: Option<&KdlValue>) -> bool {
    matches!(value, Some(KdlValue::Bool(true)))
}

/// Read a layout file, or the sentence saying why there is nothing to read.
fn read_capped_text(path: &Path, source: &str) -> Result<String, String> {
    let meta = std::fs::metadata(path)
        .map_err(|_| format!("{source} is not there to read. Nothing was imported."))?;
    if !meta.is_file() {
        return Err(format!(
            "{source} is not a file, so there is no layout to read in it. Nothing was \
             imported."
        ));
    }
    if meta.len() > MAX_LAYOUT_BYTES {
        return Err(format!(
            "{source} is larger than Tervin will read as a layout file. Nothing was \
             imported."
        ));
    }
    let bytes = std::fs::read(path)
        .map_err(|e| format!("{source} could not be read: {e}. Nothing was imported."))?;
    String::from_utf8(bytes).map_err(|_| {
        format!(
            "{source} is not text, so it is not a zellij layout: a layout is KDL, and \
             KDL is text. Nothing was imported."
        )
    })
}

/// The refusal for text that is not KDL.
///
/// The kdl crate's own `Display` is "Failed to parse KDL document" and the reason is in
/// the first diagnostic, so the sentence is built rather than forwarded — and it carries
/// the line, because "somewhere in this file" is not a thing anyone can act on.
fn not_kdl(error: &kdl::KdlError, text: &str, source: &str) -> String {
    let Some(first) = error.diagnostics.first() else {
        return format!(
            "{source} could not be parsed as KDL, and the parser gave no reason. A \
             zellij layout is a KDL file. Nothing was imported."
        );
    };
    let said = sentence(&first.to_string());
    let line = text
        .get(..first.span.offset())
        .map(|before| before.lines().count().max(1))
        .unwrap_or(1);
    format!(
        "{source} is not KDL Tervin can read. The parser stopped at line {line}: {said} \
         A zellij layout is a KDL file. Nothing was imported."
    )
}

/// Someone else's message, ended so that a sentence can follow it.
fn sentence(said: &str) -> String {
    let said = said.trim();
    if said.ends_with(['.', '!', '?']) {
        said.to_string()
    } else {
        format!("{said}.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> LayoutImport {
        import_text(text, "the layout").expect("this layout imports")
    }

    fn leaves(node: &ImportedNode) -> Vec<&ImportedPane> {
        match node {
            ImportedNode::Leaf(pane) => vec![pane],
            ImportedNode::Split { children, .. } => children.iter().flat_map(leaves).collect(),
        }
    }

    #[test]
    fn a_vertical_split_in_zellij_is_a_row_of_panes_in_tervin() {
        // The one mapping in this file that is plausible either way round, so it is
        // pinned from both sides: a vertical divider puts panes side by side, and a
        // pane with no direction at all stacks them.
        let import = read(
            r#"layout {
                pane split_direction="vertical" {
                    pane
                    pane
                }
            }"#,
        );
        let ImportedNode::Split { direction, .. } = &import.tabs[0].root else {
            panic!("expected a split, got {:?}", import.tabs[0].root);
        };
        assert_eq!(*direction, Row);

        let import = read("layout {\n    pane\n    pane\n}");
        let ImportedNode::Split { direction, .. } = &import.tabs[0].root else {
            panic!("expected a split, got {:?}", import.tabs[0].root);
        };
        assert_eq!(*direction, Column);
    }

    #[test]
    fn a_percentage_becomes_a_fraction_and_unsized_panes_share_what_is_left() {
        let import = read(
            r#"layout {
                pane size="50%"
                pane
                pane
            }"#,
        );
        let ImportedNode::Split { fractions, .. } = &import.tabs[0].root else {
            panic!("expected a split");
        };
        assert_eq!(fractions, &[0.5, 0.25, 0.25]);
        assert!(
            import.notes.is_empty(),
            "a layout Tervin read in full still had notes: {:?}",
            import.notes
        );
    }

    #[test]
    fn a_size_in_rows_becomes_an_equal_share_and_says_so() {
        let import = read(
            r#"layout {
                pane size=5
                pane
            }"#,
        );
        let ImportedNode::Split { fractions, .. } = &import.tabs[0].root else {
            panic!("expected a split");
        };
        assert_eq!(fractions, &[0.5, 0.5]);
        assert!(
            import
                .notes
                .iter()
                .any(|note| note.contains("rows or columns")),
            "an absolute size was dropped without a word: {:?}",
            import.notes
        );
    }

    #[test]
    fn a_stack_of_panes_is_imported_with_all_of_them_visible_and_says_so() {
        let import = read(
            r#"layout {
                pane stacked=true {
                    pane
                    pane command="ls"
                }
                pane
            }"#,
        );
        let ImportedNode::Split { children, .. } = &import.tabs[0].root else {
            panic!("expected a split");
        };
        let ImportedNode::Split { direction, .. } = &children[0] else {
            panic!("the stack did not import as its panes: {:?}", children[0]);
        };
        assert_eq!(*direction, Column);
        assert!(
            import
                .notes
                .iter()
                .any(|note| note.contains("stacked=true")),
            "a stack silently became an ordinary split: {:?}",
            import.notes
        );
    }

    #[test]
    fn an_edit_pane_keeps_the_pane_and_says_the_editor_did_not_come_with_it() {
        let import = read(
            r#"layout {
                pane edit="src/main.rs"
                pane
            }"#,
        );
        let panes = leaves(&import.tabs[0].root);
        assert_eq!(panes.len(), 2, "the edit pane was dropped");
        // No command: which editor zellij would have opened is not in the file, and a
        // guess here is a command line at somebody's prompt that they did not write.
        assert_eq!(panes[0].command, None);
        assert!(
            import
                .notes
                .iter()
                .any(|note| note.contains("src/main.rs") && note.contains("$EDITOR")),
            "the editor went missing without a word: {:?}",
            import.notes
        );
    }

    #[test]
    fn a_floating_pane_is_named_rather_than_tiled_into_the_tree() {
        let import = read(
            r#"layout {
                tab name="only" {
                    pane
                    floating_panes {
                        pane command="ls"
                    }
                }
            }"#,
        );
        assert_eq!(
            leaves(&import.tabs[0].root).len(),
            1,
            "a floating pane was tiled into the tree, which is not where the layout put it"
        );
        assert!(
            import.notes.iter().any(|note| note.contains("floating")),
            "the floating pane vanished without a word: {:?}",
            import.notes
        );
    }

    #[test]
    fn an_argument_with_a_space_in_it_stays_one_argument_on_the_prompt() {
        let import = read(
            r#"layout {
                pane command="bash" {
                    args "-c" "tail -f /var/log/system.log"
                }
                pane
            }"#,
        );
        let panes = leaves(&import.tabs[0].root);
        assert_eq!(
            panes[0].command.as_deref(),
            Some("bash -c 'tail -f /var/log/system.log'")
        );
    }

    #[test]
    fn a_command_that_could_expand_at_a_prompt_is_quoted_so_that_it_cannot() {
        // The line is typed at the user's own prompt. A layout arrives with a clone, so
        // an argument that reads as a substitution must arrive as characters.
        assert_eq!(shell_word("$(rm -rf /)"), "'$(rm -rf /)'");
        assert_eq!(shell_word("it's"), r"'it'\''s'");
        assert_eq!(shell_word("/usr/bin/env"), "/usr/bin/env");
    }

    #[test]
    fn a_pane_cwd_inherits_the_layout_and_the_tab_and_an_absolute_one_replaces_both() {
        // Verbatim from zellij's documentation, which spells the answer out in a
        // comment: "opened in /hi/there/friend".
        let import = read(
            r#"layout {
                cwd "/hi"
                tab cwd="there" {
                    pane cwd="friend"
                    pane cwd="/elsewhere"
                }
            }"#,
        );
        let panes = leaves(&import.tabs[0].root);
        assert_eq!(panes[0].cwd.as_deref(), Some(Path::new("/hi/there/friend")));
        assert_eq!(panes[1].cwd.as_deref(), Some(Path::new("/elsewhere")));
    }

    #[test]
    fn a_pane_written_with_child_braces_reads_the_same_as_one_written_inline() {
        let inline = read(
            r#"layout {
                pane command="ls" cwd="/tmp" name="listing"
                pane
            }"#,
        );
        let braced = read(
            r#"layout {
                pane {
                    command "ls"
                    cwd "/tmp"
                    name "listing"
                }
                pane
            }"#,
        );
        assert_eq!(
            leaves(&inline.tabs[0].root)[0],
            leaves(&braced.tabs[0].root)[0]
        );
    }

    #[test]
    fn a_split_left_with_one_pane_is_that_pane_and_not_a_split_of_one() {
        // `panes.ts` normalises a one-child split away on every operation, so importing
        // one would produce a tree that changes shape the first time it is touched.
        let import = read(
            r#"layout {
                pane {
                    pane size=1 borderless=true {
                        plugin location="zellij:tab-bar"
                    }
                    pane name="the only real one"
                }
                pane
            }"#,
        );
        let ImportedNode::Split { children, .. } = &import.tabs[0].root else {
            panic!("expected a split");
        };
        assert!(
            matches!(&children[0], ImportedNode::Leaf(pane) if pane.name.as_deref() == Some("the only real one")),
            "the surviving pane is wrapped in a split of one: {:?}",
            children[0]
        );
    }

    #[test]
    fn a_layout_node_tervin_does_not_read_is_named_rather_than_skipped() {
        let import = read(
            r#"layout {
                pane
                pane {
                    something_new_in_zellij true
                }
            }"#,
        );
        assert!(
            import
                .notes
                .iter()
                .any(|note| note.contains("something_new_in_zellij")),
            "an unread node went unmentioned: {:?}",
            import.notes
        );
    }

    #[test]
    fn every_refusal_names_the_layout_and_ends_by_saying_nothing_was_imported() {
        let refusals = [
            import_text("this is not kdl at all {{{", "the layout"),
            import_text("something_else { }", "the layout"),
            import_text("layout { }", "the layout"),
            import_text(
                r#"layout {
                    pane {
                        plugin location="zellij:tab-bar"
                    }
                }"#,
                "the layout",
            ),
            import_text(
                r#"layout {
                    pane_template name="sandwich" {
                        pane
                        children
                        pane
                    }
                    sandwich {
                        pane
                    }
                }"#,
                "the layout",
            ),
            import_text(
                r#"layout {
                    default_tab_template {
                        pane
                    }
                    tab
                }"#,
                "the layout",
            ),
        ];
        for refusal in refusals {
            let said = refusal.expect_err("this layout is refused");
            assert!(
                said.ends_with("Nothing was imported."),
                "a refusal stopped saying nothing was imported: {said}"
            );
            assert!(
                said.starts_with("the layout"),
                "a refusal stopped naming the layout: {said}"
            );
        }
    }

    #[test]
    fn a_layout_that_names_its_own_node_types_is_refused_by_the_name_it_gave_them() {
        let said = import_text(
            r#"layout {
                pane_template name="vertical-sandwich" split_direction="vertical" {
                    pane
                    children
                    pane
                }
                vertical-sandwich {
                    pane command="htop"
                }
            }"#,
            "the layout",
        )
        .expect_err("a templated layout is refused");
        assert!(
            said.contains("vertical-sandwich"),
            "the refusal does not say which template: {said}"
        );
        assert!(
            said.contains("dump-layout"),
            "the refusal does not say what to do instead: {said}"
        );
    }

    #[test]
    fn the_default_tab_template_puts_a_tabs_own_panes_where_children_sits() {
        // Verbatim from zellij's documentation, minus the comments.
        let import = read(
            r#"layout {
                default_tab_template {
                    pane size=1 borderless=true {
                        plugin location="zellij:tab-bar"
                    }
                    children
                    pane size=2 borderless=true {
                        plugin location="zellij:status-bar"
                    }
                }
                tab
                tab name="second tab"
                tab split_direction="vertical" {
                    pane
                    pane
                    pane
                }
            }"#,
        );
        assert_eq!(import.tabs.len(), 3);
        // The two plugin panes are all the template contributes, so each tab is exactly
        // its own panes — one for a bare tab, and the three-way split for the last.
        assert!(matches!(import.tabs[0].root, ImportedNode::Leaf(_)));
        assert_eq!(import.tabs[1].name.as_deref(), Some("second tab"));
        let ImportedNode::Split {
            direction,
            children,
            ..
        } = &import.tabs[2].root
        else {
            panic!("expected a split, got {:?}", import.tabs[2].root);
        };
        assert_eq!(*direction, Row);
        assert_eq!(children.len(), 3);
    }

    #[test]
    fn a_tab_with_no_panes_is_a_tab_with_one_pane() {
        // zellij's own reading, and the shape half its examples are written in.
        let import = read(
            r#"layout {
                tab name="scratch"
            }"#,
        );
        assert_eq!(import.tabs.len(), 1);
        assert!(matches!(import.tabs[0].root, ImportedNode::Leaf(_)));
    }

    #[test]
    fn a_swap_layout_is_noted_rather_than_refused_because_every_dump_carries_one() {
        // Not a preference: `zellij action dump-layout` writes the standard swap
        // layouts into every layout it produces, so a reader that refused them could
        // not read the layout of a running session at all — which is the one layout a
        // user can produce without writing KDL by hand.
        let import = read(
            r#"layout {
                tab name="only" {
                    pane
                }
                swap_tiled_layout name="vertical" {
                    pane_template name="sandwich" {
                        pane
                        children
                        pane
                    }
                    tab max_panes=5 {
                        sandwich {
                            pane
                        }
                    }
                }
            }"#,
        );
        // The template inside the swap layout does not refuse the file either: it names
        // nodes of an arrangement nothing here reads, and refusing over it would refuse
        // the dump that the template refusal's own sentence sends people to fetch.
        assert_eq!(import.tabs.len(), 1);
        assert!(
            import
                .notes
                .iter()
                .any(|note| note.contains("swap layouts")),
            "the swap layouts were dropped in silence: {:?}",
            import.notes
        );
    }

    #[test]
    fn the_json_that_crosses_ipc_is_the_tree_ui_src_lib_panes_draws() {
        // This is a wire format, not an implementation detail. `ui/src/lib/api.ts`
        // mirrors these names by hand and `openZellijLayout` in `ui/src/lib/store.ts`
        // builds a pane tree straight out of the value — so the `type` tag, the
        // lowercase direction words and the field names are what the two halves agree
        // on, and a rename on this side with nothing pinning it comes back as an
        // import that draws the wrong shape rather than as a compile error.
        //
        // 25% deliberately: a quarter and three quarters are exact in both `f32` and
        // the `f64` this comparison is made in, so what is asserted is the arithmetic
        // rather than a rounding this test would have to be written around.
        let import = import_text(
            r#"layout {
                tab name="only" split_direction="vertical" {
                    pane size="25%" cwd="/tmp"
                    pane command="htop"
                }
            }"#,
            "the layout",
        )
        .expect("this layout imports");

        assert_eq!(
            serde_json::to_value(&import).expect("a layout is serialisable"),
            serde_json::json!({
                "source": "the layout",
                "notes": [],
                "tabs": [{
                    "name": "only",
                    "cwd": null,
                    "root": {
                        "type": "split",
                        "direction": "row",
                        "fractions": [0.25, 0.75],
                        "children": [
                            { "type": "leaf", "name": null, "cwd": "/tmp", "command": null },
                            { "type": "leaf", "name": null, "cwd": null, "command": "htop" },
                        ],
                    },
                }],
            })
        );
    }

    #[test]
    fn a_file_that_is_not_a_layout_is_refused_without_quoting_it() {
        // The path comes from an open dialog and can be anything the user keeps: an ssh
        // key, an `.env`, a document that is not KDL at all. The refusal travels back
        // into a panel, so what may be in it is the parser's own complaint and the line
        // it stopped at — never a byte of the file. That is what the audit at the top of
        // `crates/tervin-app/src/commands.rs` says about this route, and this is the
        // test that makes the sentence true rather than intended.
        let files = [
            (
                "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU=\n",
                "b3BlbnNzaC1rZXktdjEAAAAABG5vbmU=",
            ),
            ("SECRET_TOKEN=hunter2\nAPI_KEY=abcdef\n", "hunter2"),
        ];
        for (text, secret) in files {
            let said = import_text(text, "the file").expect_err("this is not a layout");
            assert!(
                !said.contains(secret),
                "a refusal quoted the file it was pointed at: {said}"
            );
            assert!(
                said.starts_with("the file") && said.ends_with("Nothing was imported."),
                "a refusal stopped naming the file it was pointed at: {said}"
            );
        }
    }
}
