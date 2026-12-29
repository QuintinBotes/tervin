//! A page of a PDF, drawn by the real program in the process the file panel starts (#1014).
#![cfg(target_os = "macos")]

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tervin_app::file_picture::pdf_page;

fn own() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_tervin"))
}

/// A PDF with one page for each of `pages`, which holds the page's own entries, and `content` on each.
fn pdf(dir: &Path, pages: &[&str], content: &str) -> PathBuf {
    let kids: Vec<String> = (0..pages.len()).map(|i| format!("{} 0 R", i + 4)).collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>"
            .to_string(),
        format!(
            "<< /Type /Pages /Count {} /Kids [{}] >>",
            pages.len(),
            kids.join(" ")
        ),
        format!(
            "<< /Length {} >>\nstream\n{content}\nendstream",
            content.len()
        ),
    ];
    objects.extend(
        pages
            .iter()
            .map(|own| format!("<< /Type /Page /Parent 2 0 R /Contents 3 0 R {own} >>")),
    );
    let mut out = String::from("%PDF-1.4\n");
    let mut places = Vec::new();
    for (i, object) in objects.iter().enumerate() {
        places.push(out.len());
        out += &format!("{} 0 obj\n{object}\nendobj\n", i + 1);
    }
    let start = out.len();
    out += &format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1);
    for place in places {
        out += &format!("{place:010} 00000 n \n");
    }
    out += &format!(
        "trailer << /Size {} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n",
        objects.len() + 1
    );
    let path = dir.join("a.pdf");
    std::fs::write(&path, out).unwrap();
    path
}

/// The number of pages, and the picture's width and height from its own header.
fn read(drawn: &[u8]) -> (u32, u32, u32) {
    let word = |at: usize| u32::from_be_bytes(drawn[at..at + 4].try_into().unwrap());
    assert_eq!(&drawn[4..12], b"\x89PNG\r\n\x1a\n");
    (word(0), word(20), word(24))
}

/// The colour of one pixel of the picture, read by `sips`, which is part of macOS.
fn pixel(dir: &Path, drawn: &[u8], x: usize, y: usize) -> [u8; 3] {
    let (png, bmp) = (dir.join("p.png"), dir.join("p.bmp"));
    std::fs::write(&png, &drawn[4..]).unwrap();
    let made = Command::new("/usr/bin/sips")
        .args(["-s", "format", "bmp"])
        .arg(&png)
        .arg("--out")
        .arg(&bmp)
        .stdout(Stdio::null())
        .status()
        .unwrap();
    assert!(made.success());
    let bmp = std::fs::read(bmp).unwrap();
    let word = |at: usize| i32::from_le_bytes(bmp[at..at + 4].try_into().unwrap());
    let (start, width, height) = (word(10) as usize, word(18) as usize, word(22));
    let each = usize::from(bmp[28]) / 8;
    let row = (width * each).div_ceil(4) * 4;
    let y = if height > 0 {
        height as usize - 1 - y
    } else {
        y
    };
    let at = start + y * row + x * each;
    [bmp[at + 2], bmp[at + 1], bmp[at]]
}

const LANDSCAPE: &str = "/MediaBox [0 0 200 100]";

#[test]
fn a_page_of_a_pdf_comes_back_as_a_picture_on_white_with_the_number_of_pages() {
    let dir = tempfile::tempdir().unwrap();
    // Red in the lower left quarter.
    let path = pdf(dir.path(), &[LANDSCAPE; 3], "1 0 0 rg 0 0 100 50 re f");
    let drawn = pdf_page(own(), &path, 3).unwrap();
    assert_eq!(read(&drawn), (3, 1600, 800));
    let [r, g, b] = pixel(dir.path(), &drawn, 400, 700);
    assert!(r > 200 && g < 80 && b < 80, "not red: {r} {g} {b}");
    assert_eq!(pixel(dir.path(), &drawn, 1200, 100), [255, 255, 255]);
}

#[test]
fn a_page_that_is_turned_is_drawn_turned_and_a_long_one_is_drawn_within_the_bounds() {
    let dir = tempfile::tempdir().unwrap();
    let path = pdf(
        dir.path(),
        &[
            "/MediaBox [0 0 200 100] /Rotate 90",
            "/MediaBox [0 0 10 14000]",
        ],
        "1 0 0 rg 0 0 100 50 re f",
    );
    let turned = pdf_page(own(), &path, 1).unwrap();
    assert_eq!(read(&turned), (2, 1600, 3200));
    // Lower left goes to upper left by a quarter turn to the right.
    let [r, g, _] = pixel(dir.path(), &turned, 400, 400);
    assert!(r > 200 && g < 80, "not red: {r} {g}");
    let (_, width, height) = read(&pdf_page(own(), &path, 2).unwrap());
    assert!(width <= 1600 && height == 3200, "{width} by {height}");
}

#[test]
fn a_file_that_is_no_pdf_and_a_page_that_is_not_there_are_refused_in_words() {
    let dir = tempfile::tempdir().unwrap();
    let path = pdf(dir.path(), &[LANDSCAPE], "");
    assert_eq!(
        pdf_page(own(), &path, 2).unwrap_err(),
        "has no page 2. It has 1."
    );
    assert!(pdf_page(own(), &path, 0).is_err());
    let not = dir.path().join("b.pdf");
    std::fs::write(&not, "<html><script>1</script></html>").unwrap();
    let why = pdf_page(own(), &not, 1).unwrap_err();
    assert!(why.contains("could not be read as a PDF"), "{why}");
    // By its size alone, before a byte is read.
    let large = std::fs::File::create(dir.path().join("c.pdf")).unwrap();
    large.set_len(65 * 1024 * 1024).unwrap();
    let why = pdf_page(own(), &dir.path().join("c.pdf"), 1).unwrap_err();
    assert!(why.contains("64 MB"), "{why}");
}

#[test]
fn the_program_that_draws_a_page_can_write_no_file_and_reach_no_network() {
    let dir = tempfile::tempdir().unwrap();
    let path = pdf(dir.path(), &[LANDSCAPE], "");
    // The program it starts, and beside it what a parser taken over would try.
    let listening = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listening.local_addr().unwrap().port();
    let tries = dir.path().join("tries");
    std::fs::write(
        &tries,
        format!(
            "#!/bin/sh\necho x > '{0}/written' && echo wrote >&2\n/usr/bin/nc -z -w 2 127.0.0.1 {port} && echo reached >&2\necho tried >&2\nexit 3\n",
            dir.path().display()
        ),
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&tries, std::fs::Permissions::from_mode(0o755)).unwrap();
    let said = pdf_page(&tries, &path, 1).unwrap_err();
    assert!(said.contains("tried"), "{said}");
    assert!(
        !said.contains("wrote") && !said.contains("reached"),
        "{said}"
    );
    assert!(!dir.path().join("written").exists());
}

#[test]
fn a_picture_or_a_pdf_that_a_link_takes_out_of_the_project_is_not_shown() {
    let (project, outside) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let root = project.path().canonicalize().unwrap();
    pdf(outside.path(), &[LANDSCAPE], "");
    std::fs::write(outside.path().join("a.gif"), b"GIF89a\x01\0\x01\0\0\0\0").unwrap();
    std::fs::write(root.join("in.gif"), b"GIF89a\x01\0\x01\0\0\0\0").unwrap();
    for name in ["a.pdf", "a.gif"] {
        std::os::unix::fs::symlink(outside.path().join(name), root.join(name)).unwrap();
    }
    let show = |name: &str, page| {
        let path = root.join(name).display().to_string();
        tervin_app::commands::project_picture(path, page, &root, &[], own())
    };
    assert_eq!(show("in.gif", None).unwrap().len(), 13);
    for (name, page) in [("a.gif", None), ("a.pdf", Some(1))] {
        let why = show(name, page).unwrap_err();
        assert_ne!(why.code, "not_shown", "{name} was opened: {}", why.message);
    }
}
