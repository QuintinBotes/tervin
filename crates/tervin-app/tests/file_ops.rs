//! Making, renaming and trashing an entry of the file tree (#989), on real files.
//!
//! The one thing replaced is the call that reaches macOS's Trash: these pass [`into`], which moves
//! the entry to a folder of the test's own, so no test puts anything in the Trash of the person
//! running it. What `NSFileManager` does with the path it is given is therefore not tested here.

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use tervin_app::file_ops::{create, rename, trash};

/// A project, a folder beside it that is not in it, and a stand-in for the Trash.
struct Place {
    base: PathBuf,
    project: PathBuf,
    outside: PathBuf,
    bin: PathBuf,
}

impl Place {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("tervin-file-ops-{}", uuid::Uuid::new_v4()));
        let place = Self {
            project: base.join("project"),
            outside: base.join("outside"),
            bin: base.join("bin"),
            base,
        };
        for dir in [&place.project, &place.outside, &place.bin] {
            fs::create_dir_all(dir).unwrap();
        }
        place
    }

    fn file(&self, name: &str, text: &str) -> String {
        let path = self.project.join(name);
        fs::write(&path, text).unwrap();
        path.display().to_string()
    }

    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.project.join(name)).unwrap()
    }

    fn project(&self) -> String {
        self.project.display().to_string()
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.base).ok();
    }
}

fn into(bin: &Path) -> impl FnOnce(&Path) -> Result<(), String> + '_ {
    move |path| fs::rename(path, bin.join(path.file_name().unwrap())).map_err(|e| format!("{e}."))
}

/// Fails the test: a refused entry must not get as far as the Trash.
fn never(path: &Path) -> Result<(), String> {
    panic!("{} reached the Trash", path.display())
}

#[test]
fn a_file_and_a_folder_are_made_empty_where_they_were_asked_for() {
    let p = Place::new();
    let made = create(&p.project(), "a b.txt", false, &p.project, &[]).unwrap();
    assert!(made.ends_with("/project/a b.txt"), "{made}");
    assert_eq!(p.read("a b.txt"), "");
    let folder = create(&p.project(), "src", true, &p.project, &[]).unwrap();
    assert!(Path::new(&folder).is_dir());
    create(&folder, "lib.rs", false, &p.project, &[]).unwrap();
    assert_eq!(p.read("src/lib.rs"), "");
}

#[test]
fn nothing_that_is_already_there_is_replaced() {
    let p = Place::new();
    let from = p.file("from", "mine");
    p.file("taken", "theirs");
    fs::create_dir(p.project.join("empty")).unwrap();
    // A link to nothing still has the name: a write through it would land where it points.
    symlink(p.outside.join("planted"), p.project.join("dangling")).unwrap();
    for name in ["taken", "empty", "dangling"] {
        for folder in [false, true] {
            let e = create(&p.project(), name, folder, &p.project, &[]).unwrap_err();
            assert_eq!(e.code, "already_exists", "{name}: {}", e.message);
        }
        let e = rename(&from, name, &p.project, &[]).unwrap_err();
        assert_eq!(e.code, "already_exists", "{name}: {}", e.message);
    }
    assert_eq!(
        (p.read("from"), p.read("taken")),
        ("mine".into(), "theirs".into())
    );
    assert!(!p.outside.join("planted").exists());
}

#[test]
fn a_folder_goes_to_its_new_name_with_what_is_in_it() {
    let p = Place::new();
    fs::create_dir(p.project.join("old")).unwrap();
    p.file("old/kept.txt", "kept");
    let to = rename(
        &p.project.join("old").display().to_string(),
        "new",
        &p.project,
        &[],
    )
    .unwrap();
    assert!(to.ends_with("/project/new"), "{to}");
    assert_eq!(p.read("new/kept.txt"), "kept");
    assert!(!p.project.join("old").exists());
}

#[test]
fn a_rename_that_changes_only_the_case_works() {
    let p = Place::new();
    let from = p.file("readme.md", "text");
    rename(&from, "README.md", &p.project, &[]).unwrap();
    let names: Vec<_> = fs::read_dir(&p.project)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    assert_eq!(names, ["README.md"]);
}

#[test]
fn a_name_is_one_name_and_never_a_path() {
    let p = Place::new();
    let from = p.file("from", "mine");
    for name in [
        "", "  ", ".", "..", "a/b", "../out", "/etc/x", "a\nb", "a\0b", "a\u{7f}",
    ] {
        for e in [
            create(&p.project(), name, false, &p.project, &[]).unwrap_err(),
            rename(&from, name, &p.project, &[]).unwrap_err(),
        ] {
            assert_eq!(e.code, "bad_name", "{name:?}: {}", e.message);
        }
    }
    assert_eq!(fs::read_dir(&p.project).unwrap().count(), 1);
    assert_eq!(fs::read_dir(&p.base).unwrap().count(), 3);
}

#[test]
fn nothing_outside_the_project_is_made_renamed_or_trashed() {
    let p = Place::new();
    let theirs = p.outside.join("theirs");
    fs::write(&theirs, "theirs").unwrap();
    symlink(&p.outside, p.project.join("link")).unwrap();
    let folders = [
        p.outside.display().to_string(),
        p.project.join("link").display().to_string(),
        p.project.join("../outside").display().to_string(),
    ];
    for folder in &folders {
        let e = create(folder, "new", false, &p.project, &[]).unwrap_err();
        assert_eq!(e.code, "outside_project", "{folder}: {}", e.message);
        let entry = format!("{folder}/theirs");
        let e = rename(&entry, "moved", &p.project, &[]).unwrap_err();
        assert_eq!(e.code, "outside_project", "{folder}: {}", e.message);
        let e = trash(&entry, &p.project, &[], never).unwrap_err();
        assert_eq!(e.code, "outside_project", "{folder}: {}", e.message);
    }
    // The project itself is in a folder that is not the project's.
    let e = trash(&p.project(), &p.project, &[], never).unwrap_err();
    assert_eq!(e.code, "outside_project", "{}", e.message);
    assert_eq!(fs::read_to_string(&theirs).unwrap(), "theirs");
    assert_eq!(fs::read_dir(&p.outside).unwrap().count(), 1);
}

#[test]
fn a_link_is_renamed_and_not_what_it_names() {
    let p = Place::new();
    let theirs = p.outside.join("theirs");
    fs::write(&theirs, "theirs").unwrap();
    let link = p.project.join("link");
    symlink(&theirs, &link).unwrap();
    rename(&link.display().to_string(), "renamed", &p.project, &[]).unwrap();
    assert_eq!(fs::read_link(p.project.join("renamed")).unwrap(), theirs);
    assert!(theirs.exists());
}

#[test]
fn a_link_is_refused_the_trash_and_the_refusal_says_why() {
    let p = Place::new();
    let link = p.project.join("link");
    symlink(&p.outside, &link).unwrap();
    let e = trash(&link.display().to_string(), &p.project, &[], never).unwrap_err();
    assert_eq!(e.code, "not_trashed");
    assert!(e.message.contains("is a link"), "{}", e.message);
    assert!(link.is_symlink());
}

#[test]
fn the_trash_is_given_the_entry_and_a_refusal_from_it_deletes_nothing() {
    let p = Place::new();
    let file = p.file("a.txt", "mine");
    let e = trash(&file, &p.project, &[], |_| {
        Err("there is no Trash here.".into())
    })
    .unwrap_err();
    assert_eq!(e.code, "not_trashed");
    assert!(
        e.message.contains("there is no Trash here."),
        "{}",
        e.message
    );
    assert_eq!(p.read("a.txt"), "mine");

    trash(&file, &p.project, &[], into(&p.bin)).unwrap();
    assert!(!p.project.join("a.txt").exists());
    assert_eq!(fs::read_to_string(p.bin.join("a.txt")).unwrap(), "mine");
}

#[test]
fn a_trash_that_says_it_worked_and_moved_nothing_is_not_believed() {
    let p = Place::new();
    let file = p.file("a.txt", "mine");
    let e = trash(&file, &p.project, &[], |_| Ok(())).unwrap_err();
    assert_eq!(e.code, "not_trashed");
    assert!(e.message.contains("still there"), "{}", e.message);
}

#[test]
fn a_trash_that_cannot_be_checked_is_not_called_done() {
    use std::os::unix::fs::PermissionsExt;
    let p = Place::new();
    let file = p.file("a.txt", "mine");
    let mode = |mode| fs::set_permissions(&p.project, fs::Permissions::from_mode(mode)).unwrap();
    let e = trash(&file, &p.project, &[], |_| {
        mode(0o000);
        Ok(())
    });
    mode(0o755);
    let e = e.unwrap_err();
    assert!(e.message.contains("could not look"), "{}", e.message);
}

#[test]
fn a_threads_own_checkout_is_neither_renamed_nor_trashed_nor_is_a_folder_around_it() {
    let p = Place::new();
    let checkout = p.project.join("trees/one");
    fs::create_dir_all(&checkout).unwrap();
    fs::write(checkout.join("work"), "work").unwrap();
    let roots = [checkout.clone()];
    for entry in [&checkout, &p.project.join("trees")] {
        let entry = entry.display().to_string();
        let e = rename(&entry, "gone", &p.project, &roots).unwrap_err();
        assert_eq!(e.code, "thread_worktree", "{}", e.message);
        let e = trash(&entry, &p.project, &roots, never).unwrap_err();
        assert_eq!(e.code, "thread_worktree", "{}", e.message);
    }
    // What is in it is the Thread's work, and a person may change that.
    let work = checkout.join("work").display().to_string();
    rename(&work, "renamed", &p.project, &roots).unwrap();
}
