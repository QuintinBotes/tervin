//! tmux's layout string, read and written (#967).
//!
//! `b25d,80x24,0,0{40x24,0,0,0,39x24,41,0,1}`: a checksum, then a cell. A cell is
//! `WxH,X,Y` and either `,N` for the pane `%N`, or its children between `{}` (side by side)
//! or `[]` (one above the other), with one column or row between two of them for the border.

use std::collections::HashMap;

/// How deep a layout may nest. The string can be a host's, and each level is a stack frame here;
/// a pane 32 splits down would be a few cells wide.
const MAX_DEPTH: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    pub width: u16,
    pub height: u16,
    pub cell: Cell,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Cell {
    /// tmux's own id, `%N`.
    Pane(String),
    /// Side by side.
    Row(Vec<Layout>),
    /// One above the other.
    Column(Vec<Layout>),
}

impl Layout {
    /// `None` for anything that is not a whole layout this module knows.
    pub fn parse(text: &str) -> Option<Self> {
        let (_checksum, cells) = text.split_once(',')?;
        let mut rest = cells;
        let layout = cell(&mut rest, 0)?;
        rest.is_empty().then_some(layout)
    }

    /// The string `select-layout` takes.
    pub fn line(&self) -> String {
        let mut cells = String::new();
        self.write(0, 0, &mut cells);
        format!("{:04x},{cells}", checksum(&cells))
    }

    pub fn panes(&self) -> Vec<&str> {
        match &self.cell {
            Cell::Pane(id) => vec![id],
            Cell::Row(all) | Cell::Column(all) => all.iter().flat_map(Self::panes).collect(),
        }
    }

    /// The same arrangement with each pane at the size it is drawn at. Where the drawn sizes do
    /// not add up (a head above each pane costs a column of them more rows than their neighbour)
    /// a pane is made smaller and never larger, because a program given a row nobody draws loses
    /// its last line. `None` where a pane has no drawn size, or where they leave one no cell.
    pub fn fit(&self, drawn: &HashMap<String, (u16, u16)>) -> Option<Self> {
        let (width, height) = self.natural(drawn)?;
        self.sized(width, height, drawn)
    }

    fn natural(&self, drawn: &HashMap<String, (u16, u16)>) -> Option<(u16, u16)> {
        let (all, row) = match &self.cell {
            Cell::Pane(id) => return drawn.get(id).copied(),
            Cell::Row(all) => (all, true),
            Cell::Column(all) => (all, false),
        };
        let mut sum = u16::try_from(all.len()).ok()?.checked_sub(1)?;
        let mut least = u16::MAX;
        for child in all {
            let (w, h) = child.natural(drawn)?;
            let (along, across) = if row { (w, h) } else { (h, w) };
            sum = sum.checked_add(along)?;
            least = least.min(across);
        }
        Some(if row { (sum, least) } else { (least, sum) })
    }

    fn sized(&self, width: u16, height: u16, drawn: &HashMap<String, (u16, u16)>) -> Option<Self> {
        if width == 0 || height == 0 {
            return None;
        }
        let (all, row) = match &self.cell {
            Cell::Pane(id) => {
                return Some(Self {
                    width,
                    height,
                    cell: Cell::Pane(id.clone()),
                })
            }
            Cell::Row(all) => (all, true),
            Cell::Column(all) => (all, false),
        };
        let room = if row { width } else { height };
        let room = room.checked_sub(u16::try_from(all.len()).ok()?.checked_sub(1)?)?;
        let mut along = Vec::with_capacity(all.len());
        for child in all {
            let (w, h) = child.natural(drawn)?;
            along.push(if row { w } else { h });
        }
        // `room` is the least of what the neighbours asked for, so it is never too much.
        let asked: u32 = along.iter().map(|&n| u32::from(n)).sum();
        for _ in u32::from(room)..asked {
            let most = along.iter_mut().max()?;
            *most = most.checked_sub(1)?;
        }
        let children = all
            .iter()
            .zip(along)
            .map(|(child, n)| match row {
                true => child.sized(n, height, drawn),
                false => child.sized(width, n, drawn),
            })
            .collect::<Option<Vec<_>>>()?;
        Some(Self {
            width,
            height,
            cell: if row {
                Cell::Row(children)
            } else {
                Cell::Column(children)
            },
        })
    }

    fn write(&self, x: u32, y: u32, out: &mut String) {
        out.push_str(&format!("{}x{},{x},{y}", self.width, self.height));
        match &self.cell {
            Cell::Pane(id) => {
                out.push(',');
                out.push_str(id.trim_start_matches('%'));
            }
            Cell::Row(all) => {
                let mut x = x;
                for (i, child) in all.iter().enumerate() {
                    out.push(if i == 0 { '{' } else { ',' });
                    child.write(x, y, out);
                    x += u32::from(child.width) + 1;
                }
                out.push('}');
            }
            Cell::Column(all) => {
                let mut y = y;
                for (i, child) in all.iter().enumerate() {
                    out.push(if i == 0 { '[' } else { ',' });
                    child.write(x, y, out);
                    y += u32::from(child.height) + 1;
                }
                out.push(']');
            }
        }
    }
}

/// `layout_checksum` in tmux's `layout-custom.c`.
fn checksum(cells: &str) -> u16 {
    cells.bytes().fold(0u16, |sum, byte| {
        sum.rotate_right(1).wrapping_add(u16::from(byte))
    })
}

fn number(rest: &mut &str) -> Option<u16> {
    let end = rest
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(rest.len());
    let (digits, after) = rest.split_at(end);
    *rest = after;
    digits.parse().ok()
}

fn skip(rest: &mut &str, what: char) -> Option<()> {
    *rest = rest.strip_prefix(what)?;
    Some(())
}

fn cell(rest: &mut &str, depth: usize) -> Option<Layout> {
    if depth > MAX_DEPTH {
        return None;
    }
    let width = number(rest)?;
    skip(rest, 'x')?;
    let height = number(rest)?;
    skip(rest, ',')?;
    number(rest)?;
    skip(rest, ',')?;
    number(rest)?;
    let (close, row) = match rest.chars().next()? {
        ',' => {
            skip(rest, ',')?;
            let end = rest
                .find(|c: char| !c.is_ascii_digit())
                .unwrap_or(rest.len());
            let (id, after) = rest.split_at(end);
            *rest = after;
            // The id is put in commands to tmux as it stands, so it is digits or nothing.
            return (!id.is_empty()).then(|| Layout {
                width,
                height,
                cell: Cell::Pane(format!("%{id}")),
            });
        }
        '{' => ('}', true),
        '[' => (']', false),
        _ => return None,
    };
    *rest = &rest[1..];
    let mut children = vec![cell(rest, depth + 1)?];
    while skip(rest, ',').is_some() {
        children.push(cell(rest, depth + 1)?);
    }
    skip(rest, close)?;
    Some(Layout {
        width,
        height,
        cell: if row {
            Cell::Row(children)
        } else {
            Cell::Column(children)
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_layout_a_real_tmux_wrote_is_written_back_byte_for_byte() {
        // From tmux 3.8a, and one nested by hand whose checksum tmux accepted in
        // `tests/tmux_follow.rs`.
        for line in [
            "b25d,80x24,0,0,0",
            "8205,80x24,0,0{40x24,0,0,0,39x24,41,0,1}",
            "0690,101x31,0,0{51x31,0,0,0,49x31,52,0,1}",
        ] {
            assert_eq!(Layout::parse(line).unwrap().line(), line);
        }
    }

    #[test]
    fn what_is_not_a_layout_is_none_and_a_deep_one_does_not_overflow_the_stack() {
        for text in [
            "",
            "b25d",
            "b25d,80x24,0,0",
            "b25d,80x24,0,0,",
            "b25d,80x24,0,0,0;kill-server",
            "b25d,80x24,0,0{40x24,0,0,0",
            "b25d,80x24,0,0{40x24,0,0,0]",
            "b25d,99999x24,0,0,0",
        ] {
            assert_eq!(Layout::parse(text), None, "{text}");
        }
        assert_eq!(
            Layout::parse(&format!("0,{}", "9x9,0,0{".repeat(1_000_000))),
            None
        );
    }

    #[test]
    fn each_pane_is_fitted_to_what_is_drawn_and_never_made_larger() {
        let layout =
            Layout::parse("0,80x24,0,0{40x24,0,0,1,39x24,41,0[39x12,41,0,2,39x11,41,13,3]}")
                .unwrap();
        let drawn: HashMap<String, (u16, u16)> = [
            ("%1".to_string(), (50, 30)),
            ("%2".to_string(), (40, 14)),
            // One column fewer than the pane above it, and the column is 29 rows to its 30.
            ("%3".to_string(), (39, 14)),
        ]
        .into();
        let fitted = layout.fit(&drawn).unwrap();
        assert_eq!((fitted.width, fitted.height), (90, 29));
        assert_eq!(
            fitted.line().split_once(',').unwrap().1,
            "90x29,0,0{50x29,0,0,1,39x29,51,0[39x14,51,0,2,39x14,51,15,3]}"
        );
        // A pane nobody has drawn yet leaves nothing to say.
        assert_eq!(layout.fit(&[("%1".to_string(), (50, 30))].into()), None);
        // A neighbour with no room for both rows and the border between them.
        let mut short = drawn.clone();
        short.insert("%1".to_string(), (50, 2));
        assert_eq!(layout.fit(&short), None);
    }
}
