//! Which tabs and splits the kept terminals stand in (#1031), and where each is drawn.
//!
//! The arrangement is the window's own: the session it saves after every change, read only. What
//! is made from `tervin attach` is not in that, so it stands in a file beside it, as what each
//! terminal was put next to. Nothing here makes an arrangement up: what neither names is a tab.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::macos::notify::program::clean_to;
use crate::window;

/// A longer title pushes the other tabs off the line.
const LONGEST_TITLE: usize = 24;
/// A session of a hundred tabs is under a megabyte.
const LARGEST_FILE: u64 = 1024 * 1024;
/// More terminals than anybody makes from here, and an end to a file somebody edited.
const MOST_PLACES: usize = 500;

#[derive(Debug, Clone, PartialEq)]
pub enum Node {
    Pane(String),
    Split {
        /// Below each other, and not side by side.
        column: bool,
        /// Each with its share. A share that is no positive number makes them all equal.
        children: Vec<(Node, f64)>,
        /// The one in front, where they stand one behind the other (#1030).
        front: Option<usize>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Tab {
    pub title: String,
    pub root: Node,
    pub focus: String,
    pub zoomed: bool,
}

impl Tab {
    pub fn alone(pane: &str, title: &str) -> Self {
        Self {
            title: clean_to(title, LONGEST_TITLE),
            root: Node::Pane(pane.to_string()),
            focus: pane.to_string(),
            zoomed: false,
        }
    }

    /// Take a pane out. False once the tab has none left.
    pub fn remove(&mut self, pane: &str) -> bool {
        let Some(root) = self.root.clone().without(pane) else {
            return false;
        };
        self.root = root;
        if self.focus == pane {
            self.zoomed = false;
            let next = self.root.panes().first().cloned().unwrap_or_default();
            // To the front too, or the keyboard would be in one that is not on screen.
            self.go_to(&next);
        }
        true
    }

    /// Put the keyboard in a pane, and bring it to the front of its split.
    pub fn go_to(&mut self, pane: &str) {
        self.focus = pane.to_string();
        self.root.bring(pane);
    }
}

impl Node {
    pub fn panes(&self) -> Vec<String> {
        match self {
            Self::Pane(id) => vec![id.clone()],
            Self::Split { children, .. } => children.iter().flat_map(|c| c.0.panes()).collect(),
        }
    }

    fn without(self, pane: &str) -> Option<Self> {
        match self {
            Self::Pane(id) => (id != pane).then_some(Self::Pane(id)),
            Self::Split {
                column,
                children,
                front,
            } => {
                let mut at = None;
                let mut left: Vec<(Self, f64)> = Vec::new();
                for (i, (child, share)) in children.into_iter().enumerate() {
                    if let Some(child) = child.without(pane) {
                        if front == Some(i) {
                            at = Some(left.len());
                        }
                        left.push((child, share));
                    }
                }
                let front = front.map(|_| at.unwrap_or(0));
                match left.len() {
                    0 => None,
                    1 => left.pop().map(|(child, _)| child),
                    _ => Some(Self::Split {
                        column,
                        children: left,
                        front,
                    }),
                }
            }
        }
    }

    fn bring(&mut self, pane: &str) {
        if let Self::Split {
            children, front, ..
        } = self
        {
            let within = children
                .iter()
                .position(|(child, _)| child.panes().iter().any(|id| id == pane));
            if let Some(at) = within {
                if front.is_some() {
                    *front = Some(at);
                }
                children[at].0.bring(pane);
            }
        }
    }

    /// Put `new` beside `pane`, each with half of what `pane` had. False if `pane` is not here.
    pub fn split(&mut self, pane: &str, new: &str, column: bool) -> bool {
        match self {
            Self::Pane(id) if id == pane => {
                let both = [pane, new].map(|id| (Self::Pane(id.to_string()), 0.5));
                *self = Self::Split {
                    column,
                    children: both.into(),
                    front: None,
                };
                true
            }
            Self::Pane(_) => false,
            // Its children are all panes, so the split goes round them and not into one.
            Self::Split { front: Some(_), .. } if self.panes().iter().any(|id| id == pane) => {
                let tabs = self.clone();
                *self = Self::Split {
                    column,
                    children: vec![(tabs, 0.5), (Self::Pane(new.to_string()), 0.5)],
                    front: None,
                };
                true
            }
            Self::Split { children, .. } => {
                children.iter_mut().any(|c| c.0.split(pane, new, column))
            }
        }
    }

    /// A tree as the window saves it (`ui/src/lib/panes.ts`), with the supervisor's ids in it.
    /// `id_of` leaves out what is not kept.
    fn read(shape: &Value, id_of: &mut dyn FnMut(&str) -> Option<String>) -> Option<Self> {
        if shape["type"] == "leaf" {
            return shape["paneId"].as_str().and_then(id_of).map(Self::Pane);
        }
        let mut children = Vec::new();
        let mut front = None;
        for (i, child) in shape["children"].as_array()?.iter().enumerate() {
            if let Some(node) = Self::read(child, id_of) {
                if shape["front"].is_string() && child["paneId"] == shape["front"] {
                    front = Some(children.len());
                }
                children.push((node, shape["sizes"][i].as_f64().unwrap_or(f64::NAN)));
            }
        }
        if shape["front"].is_string() {
            front = front.or(Some(0));
        }
        match children.len() {
            0 => None,
            1 => children.pop().map(|(child, _)| child),
            _ => Some(Self::Split {
                column: shape["direction"] == "column",
                children,
                front,
            }),
        }
    }
}

// ------------------------------------------------------------------ where it comes from

/// The tabs of the window's saved sessions that hold a kept terminal, first window first.
///
/// An error says why there is no arrangement to read, and `Ok` of nothing that it names none of
/// them.
pub fn saved(db: &Path, kept: &HashSet<String>) -> Result<Vec<Tab>, String> {
    if !db.is_file() {
        return Err("Tervin has saved no arrangement".to_string());
    }
    let (rows, _) = block_engine::Store::peek(db, "appearance")
        .map_err(|e| format!("Tervin's saved arrangement could not be read: {e}"))?;
    let mut sessions: Vec<(u32, String)> = rows
        .into_iter()
        .filter_map(|(id, json)| match window::saved_window(&id) {
            Some(label) => Some((window::number(label), json)),
            None => (id == window::SESSION_ID).then_some((1, json)),
        })
        .filter(|(_, json)| !json.is_empty())
        .collect();
    if sessions.is_empty() {
        return Err("Tervin has saved no arrangement".to_string());
    }
    sessions.sort_by_key(|(window, _)| *window);
    let mut placed = HashSet::new();
    Ok(sessions
        .iter()
        .flat_map(|(_, json)| tabs_of(json, kept, &mut placed))
        .collect())
}

/// The prefix key set in Tervin, if one is.
pub fn prefix_setting(db: &Path) -> Option<String> {
    let json = block_engine::Store::peek(db, "appearance").ok()?.1?;
    let appearance: Value = serde_json::from_str(&json).ok()?;
    appearance["attachPrefix"].as_str().map(String::from)
}

/// `placed` holds the terminals that have a place, because one can be drawn in one only.
fn tabs_of(json: &str, kept: &HashSet<String>, placed: &mut HashSet<String>) -> Vec<Tab> {
    let Ok(session) = serde_json::from_str::<Value>(json) else {
        return Vec::new();
    };
    let list = |name: &str| session[name].as_array().cloned().unwrap_or_default();
    let panes = list("panes");
    let backend = |id: &str| {
        let pane = panes.iter().find(|pane| pane["id"] == id)?;
        pane["backendId"].as_str().map(String::from)
    };
    let mut tabs = Vec::new();
    for tab in list("tabs") {
        let Some(tree) = tab["tree"]
            .as_str()
            .and_then(|t| serde_json::from_str(t).ok())
        else {
            continue;
        };
        let mut id_of = |id: &str| {
            let id = backend(id).filter(|id| kept.contains(id))?;
            placed.insert(id.clone()).then_some(id)
        };
        let Some(root) = Node::read(&tree, &mut id_of) else {
            continue;
        };
        let here = root.panes();
        let named = |field: &str| {
            let id = tab[field].as_str().and_then(backend)?;
            here.contains(&id).then_some(id)
        };
        let zoomed = named("zoomedPaneId");
        let Some(focus) = zoomed
            .clone()
            .or_else(|| named("activePaneId"))
            .or_else(|| here.first().cloned())
        else {
            continue;
        };
        let mut tab = Tab {
            title: clean_to(tab["title"].as_str().unwrap_or_default(), LONGEST_TITLE),
            root,
            focus: focus.clone(),
            zoomed: zoomed.is_some(),
        };
        tab.go_to(&focus);
        tabs.push(tab);
    }
    tabs
}

/// Where a terminal made from `tervin attach` stands.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub pane: String,
    /// The terminal it was split from. Absent for a tab of its own.
    pub beside: Option<String>,
    pub column: bool,
}

pub fn places_file() -> PathBuf {
    tervin_core::paths::data_dir().join("attach-tabs.json")
}

/// The places on file. One that cannot be read is none: its terminals are then tabs.
pub fn places(file: &Path) -> Vec<Place> {
    let mut places: Vec<Place> = read_bounded(file)
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    places.truncate(MOST_PLACES);
    places
}

/// A regular file's text. Not a pipe, which would never end, and not one of any size.
pub fn read_bounded(file: &Path) -> Option<String> {
    let there = std::fs::metadata(file).ok()?;
    (there.is_file() && there.len() <= LARGEST_FILE)
        .then(|| std::fs::read_to_string(file).ok())
        .flatten()
}

/// Add a place, and forget those of terminals that have ended.
pub fn remember(file: &Path, new: Place, kept: &HashSet<String>) -> std::io::Result<()> {
    let mut all = places(file);
    all.retain(|place| kept.contains(&place.pane) && place.pane != new.pane);
    all.push(new);
    tervin_core::paths::write_private(file, serde_json::to_vec(&all)?)
}

/// Every kept terminal in a tab, and how many no arrangement named.
///
/// `kept` is each terminal's id and what to call it, in the order the supervisor lists them.
pub fn arranged(
    mut tabs: Vec<Tab>,
    places: &[Place],
    kept: &[(String, String)],
) -> (Vec<Tab>, usize) {
    let mut left: Vec<&(String, String)> = kept
        .iter()
        .filter(|(id, _)| !tabs.iter().any(|tab| tab.root.panes().contains(id)))
        .collect();
    let mut unnamed = 0;
    for place in places {
        let beside = place.beside.as_deref();
        // What it stands beside can be in no arrangement itself, and is then a tab first.
        if let Some(at) = left.iter().position(|(id, _)| Some(id.as_str()) == beside) {
            if left.iter().any(|(id, _)| *id == place.pane) {
                let (id, name) = left.remove(at);
                tabs.push(Tab::alone(id, name));
                unnamed += 1;
            }
        }
        let Some(at) = left.iter().position(|(id, _)| *id == place.pane) else {
            continue;
        };
        let (id, name) = left.remove(at);
        let split = beside.is_some_and(|by| {
            tabs.iter_mut()
                .any(|tab| tab.root.split(by, id, place.column))
        });
        if !split {
            tabs.push(Tab::alone(id, name));
        }
    }
    unnamed += left.len();
    tabs.extend(left.into_iter().map(|(id, name)| Tab::alone(id, name)));
    (tabs, unnamed)
}

// ------------------------------------------------------------------------ where it is drawn

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: u16,
    pub y: u16,
    pub cols: u16,
    pub rows: u16,
}

/// Each pane that has room, and the lines between them.
#[derive(Debug, Default, PartialEq)]
pub struct Drawn {
    pub panes: Vec<(String, Rect)>,
    pub lines: Vec<Rect>,
}

pub fn drawn(tab: &Tab, within: Rect) -> Drawn {
    let mut out = Drawn::default();
    if tab.zoomed {
        out.panes.push((tab.focus.clone(), within));
    } else {
        place(&tab.root, within, &mut out);
    }
    out.panes.retain(|(_, at)| at.cols > 0 && at.rows > 0);
    out
}

fn place(node: &Node, at: Rect, out: &mut Drawn) {
    let (column, children) = match node {
        Node::Pane(id) => return out.panes.push((id.clone(), at)),
        Node::Split {
            children,
            front: Some(front),
            ..
        } => {
            if let Some((child, _)) = children.get(*front) {
                place(child, at, out);
            }
            return;
        }
        Node::Split {
            column, children, ..
        } => (*column, children),
    };
    let whole = if column { at.rows } else { at.cols };
    let between = u16::try_from(children.len().saturating_sub(1)).unwrap_or(u16::MAX);
    let room = f64::from(whole.saturating_sub(between));
    let usable = |share: f64| share.is_finite() && share > 0.0;
    let equal = !children.iter().all(|(_, share)| usable(*share));
    let share = |s: f64| if equal { 1.0 } else { s };
    let total: f64 = children.iter().map(|(_, s)| share(*s)).sum();
    let (mut used, mut shares) = (0u16, 0.0);
    for (i, (child, s)) in children.iter().enumerate() {
        shares += share(*s);
        // From the running total, so rounding never leaves a gap at the end.
        let lines = u16::try_from(i).unwrap_or(u16::MAX);
        let end = ((room * shares / total).round() as u16).saturating_add(lines);
        let length = end.saturating_sub(used).min(whole.saturating_sub(used));
        let part = |from: u16, length: u16| match column {
            true => Rect {
                y: at.y + from,
                rows: length,
                ..at
            },
            false => Rect {
                x: at.x + from,
                cols: length,
                ..at
            },
        };
        place(child, part(used, length), out);
        used += length;
        if i + 1 < children.len() && used < whole {
            out.lines.push(part(used, 1));
            used += 1;
        }
    }
}

/// The pane that is nearest in a direction, from what is drawn.
pub fn towards(drawn: &Drawn, from: &str, dx: i32, dy: i32) -> Option<String> {
    let at = drawn.panes.iter().find(|(id, _)| id == from)?.1;
    let sides = |r: &Rect| {
        let [x, y, cols, rows] = [r.x, r.y, r.cols, r.rows].map(i32::from);
        (x, y, x + cols, y + rows)
    };
    let (left, top, right, bottom) = sides(&at);
    let candidates = drawn.panes.iter().filter_map(|(id, r)| {
        let (l, t, r, b) = sides(r);
        let (away, overlap) = match (dx, dy) {
            (1, _) => (l - right, bottom.min(b) - top.max(t)),
            (-1, _) => (left - r, bottom.min(b) - top.max(t)),
            (_, 1) => (t - bottom, right.min(r) - left.max(l)),
            _ => (top - b, right.min(r) - left.max(l)),
        };
        (away >= 0 && overlap > 0).then_some((away, -overlap, id))
    });
    candidates.min().map(|(_, _, id)| id.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|id| id.to_string()).collect()
    }

    fn session(tree: &str) -> String {
        serde_json::json!({
            "version": 1,
            "panes": [
                {"id": "a", "backendId": "pane_1"},
                {"id": "b", "backendId": "pane_2"},
                {"id": "c", "backendId": "pane_3"},
                {"id": "file", "content": {"kind": "file", "path": "/x"}},
            ],
            "tabs": [
                {"title": "one\u{1b}]0;x\u{7}", "tree": tree, "activePaneId": "b"},
                {"title": "gone", "tree": r#"{"type":"leaf","paneId":"file"}"#, "activePaneId": "file"},
            ],
        })
        .to_string()
    }

    const TREE: &str = r#"{"type":"split","direction":"row","sizes":[0.25,0.75],"children":[
        {"type":"leaf","paneId":"a"},
        {"type":"split","direction":"column","sizes":[0.5,0.5],"front":"c","children":[
            {"type":"leaf","paneId":"b"},{"type":"leaf","paneId":"c"}]}]}"#;

    #[test]
    fn the_windows_saved_tabs_are_read_with_the_supervisors_ids() {
        let tabs = tabs_of(
            &session(TREE),
            &kept(&["pane_1", "pane_2", "pane_3"]),
            &mut HashSet::new(),
        );
        assert_eq!(tabs.len(), 1);
        let tab = &tabs[0];
        assert!(!tab.title.contains('\u{1b}'), "{:?}", tab.title);
        assert_eq!(tab.root.panes(), ["pane_1", "pane_2", "pane_3"]);
        // The pane with the keyboard is the one in front, whatever `front` says.
        assert_eq!(tab.focus, "pane_2");
        let all = Rect {
            x: 0,
            y: 0,
            cols: 81,
            rows: 24,
        };
        let drawn = drawn(tab, all);
        let at = |x, cols| Rect { x, cols, ..all };
        assert_eq!(
            drawn.panes,
            [("pane_1".into(), at(0, 20)), ("pane_2".into(), at(21, 60))]
        );
        assert_eq!(drawn.lines, [at(20, 1)]);
    }

    #[test]
    fn a_terminal_that_is_not_kept_leaves_its_room_to_the_others() {
        let tabs = tabs_of(&session(TREE), &kept(&["pane_1"]), &mut HashSet::new());
        assert_eq!(tabs[0].root, Node::Pane("pane_1".into()));
        assert_eq!(tabs[0].focus, "pane_1");
        assert!(tabs_of("not json", &kept(&["pane_1"]), &mut HashSet::new()).is_empty());
        assert!(tabs_of(&session("{"), &kept(&["pane_1"]), &mut HashSet::new()).is_empty());
    }

    #[test]
    fn a_terminal_two_windows_name_is_drawn_once() {
        let mut placed = HashSet::new();
        let all = kept(&["pane_1", "pane_2", "pane_3"]);
        assert_eq!(tabs_of(&session(TREE), &all, &mut placed).len(), 1);
        assert!(tabs_of(&session(TREE), &all, &mut placed).is_empty());
    }

    #[test]
    fn what_was_made_here_goes_back_beside_what_it_was_split_from_and_the_rest_are_tabs() {
        let named = |ids: &[&str]| -> Vec<(String, String)> {
            ids.iter()
                .map(|id| (id.to_string(), format!("zsh {id}")))
                .collect()
        };
        let place = |pane: &str, beside: Option<&str>| Place {
            pane: pane.into(),
            beside: beside.map(String::from),
            column: true,
        };
        let places = [
            place("new", Some("old")),
            place("ended", None),
            place("lost", Some("ended")),
        ];
        let (tabs, unnamed) = arranged(
            vec![Tab::alone("old", "old")],
            &places,
            &named(&["other", "old", "new", "lost"]),
        );
        let panes: Vec<_> = tabs.iter().map(|tab| tab.root.panes()).collect();
        assert_eq!(panes, [vec!["old", "new"], vec!["lost"], vec!["other"]]);
        assert_eq!(unnamed, 1);
    }

    #[test]
    fn places_are_kept_on_file_until_their_terminal_ends() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("attach-tabs.json");
        let place = |pane: &str| Place {
            pane: pane.into(),
            beside: None,
            column: false,
        };
        remember(&file, place("a"), &kept(&["a"])).unwrap();
        remember(&file, place("b"), &kept(&["b"])).unwrap();
        assert_eq!(places(&file), [place("b")]);
        std::fs::write(&file, "{").unwrap();
        assert!(places(&file).is_empty());
    }

    #[test]
    fn a_split_of_a_terminal_in_no_saved_tab_is_a_split_the_next_time() {
        let named = ["pane_1", "pane_2"].map(|id| (id.to_string(), "sh".to_string()));
        let place = Place {
            pane: "pane_2".into(),
            beside: Some("pane_1".into()),
            column: true,
        };
        let (tabs, unnamed) = arranged(Vec::new(), &[place], &named);
        assert_eq!(tabs.len(), 1);
        assert_eq!(tabs[0].root.panes(), ["pane_1", "pane_2"]);
        assert_eq!(unnamed, 1);
    }

    #[test]
    fn the_keyboard_goes_to_a_pane_that_is_on_screen_when_its_own_ends() {
        let leaf = |id: &str| (Node::Pane(id.into()), 0.5);
        let mut tab = Tab {
            root: Node::Split {
                column: false,
                front: None,
                children: vec![
                    (
                        Node::Split {
                            column: false,
                            front: Some(1),
                            children: vec![leaf("a"), leaf("b")],
                        },
                        0.5,
                    ),
                    leaf("c"),
                ],
            },
            ..Tab::alone("c", "t")
        };
        assert!(tab.remove("c"));
        let whole = Rect {
            x: 0,
            y: 0,
            cols: 80,
            rows: 24,
        };
        assert_eq!(drawn(&tab, whole).panes, [(tab.focus.clone(), whole)]);
    }

    #[test]
    fn no_saved_session_says_so_and_one_is_read_without_writing() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("w.sqlite3");
        let all = kept(&["pane_1", "pane_2", "pane_3"]);
        assert!(saved(&db, &all).unwrap_err().contains("no arrangement"));
        assert!(!db.exists());
        let store = block_engine::Store::open(&db).unwrap();
        assert!(saved(&db, &all).unwrap_err().contains("no arrangement"));
        store
            .save_workspace("last-session@main-2", "x", &session(TREE))
            .unwrap();
        assert_eq!(saved(&db, &all).unwrap().len(), 1);
        rusqlite::Connection::open(&db)
            .unwrap()
            .pragma_update(None, "user_version", 1_000_000)
            .unwrap();
        assert!(saved(&db, &all).unwrap_err().contains("could not be read"));
        std::fs::write(dir.path().join("bad"), "not a database, at all").unwrap();
        assert!(saved(&dir.path().join("bad"), &all).is_err());
    }

    #[test]
    fn every_cell_belongs_to_one_pane_or_one_line_at_any_size() {
        let leaf = |id: &str, share| (Node::Pane(id.into()), share);
        let tab = |share: f64| Tab {
            root: Node::Split {
                column: false,
                front: None,
                children: vec![
                    leaf("a", share),
                    (
                        Node::Split {
                            column: true,
                            front: None,
                            children: vec![leaf("b", 0.3), leaf("c", 0.3), leaf("d", 0.4)],
                        },
                        0.4,
                    ),
                    leaf("e", 0.2),
                ],
            },
            ..Tab::alone("a", "t")
        };
        for share in [0.4, f64::NAN, 0.0, -1.0, 1e300] {
            for (cols, rows) in [(1, 1), (2, 2), (3, 1), (5, 5), (80, 24), (211, 57)] {
                let drawn = drawn(
                    &tab(share),
                    Rect {
                        x: 0,
                        y: 0,
                        cols,
                        rows,
                    },
                );
                let mut cells = vec![0; usize::from(cols) * usize::from(rows)];
                for r in drawn.panes.iter().map(|p| &p.1).chain(&drawn.lines) {
                    for y in r.y..r.y + r.rows {
                        for x in r.x..r.x + r.cols {
                            cells[usize::from(y) * usize::from(cols) + usize::from(x)] += 1;
                        }
                    }
                }
                assert!(
                    cells.iter().all(|n| *n == 1),
                    "{share} {cols}x{rows} {drawn:?}"
                );
            }
        }
    }

    #[test]
    fn removing_and_going_somewhere_keep_the_keyboard_in_a_pane_that_is_there() {
        let mut tab = Tab::alone("a", "t");
        assert!(tab.root.split("a", "b", false));
        assert!(tab.root.split("b", "c", true));
        assert!(!tab.root.split("nothing", "d", true));
        tab.go_to("c");
        let all = Rect {
            x: 0,
            y: 0,
            cols: 80,
            rows: 24,
        };
        let now = drawn(&tab, all);
        assert_eq!(towards(&now, "a", 1, 0).as_deref(), Some("b"));
        assert_eq!(towards(&now, "c", 0, -1).as_deref(), Some("b"));
        assert_eq!(towards(&now, "c", -1, 0).as_deref(), Some("a"));
        assert_eq!(towards(&now, "a", 0, 1), None);
        assert!(tab.remove("c"));
        assert_eq!(tab.focus, "a");
        assert!(tab.remove("a"));
        assert_eq!(
            (tab.root.clone(), tab.focus.as_str()),
            (Node::Pane("b".into()), "b")
        );
        assert!(!tab.remove("b"));
    }
}
