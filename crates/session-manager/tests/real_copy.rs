//! The copy line Connections shows, run by the real `scp` against a real `sshd` (#1012).
//!
//! The one thing added to the product's own words is `-F`, which says which daemon and key.

use session_manager::copy::{plan, CopyPlan, CopyRequest, CopyWay};
use session_manager::copy_folder::plan_folder;
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use std::path::Path;
use std::process::{Command, Stdio};

fn copy(sshd: &SshdFixture, way: CopyWay, local: &Path, remote: &str) -> Result<(), String> {
    let request = CopyRequest {
        alias: ALIAS.to_string(),
        way,
        local: local.display().to_string(),
        remote: remote.to_string(),
        name: String::new(),
    };
    let plan = plan(&request, None)?;
    run(sshd, &plan)
}

/// The line, word for word, by the real programs in it.
fn run(sshd: &SshdFixture, plan: &CopyPlan) -> Result<(), String> {
    // As the shown line does, by the real mkdir.
    if let Some(folder) = &plan.make {
        let made = Command::new("/bin/mkdir").arg(folder).status();
        assert!(made.map_err(|e| e.to_string())?.success());
    }
    let argv = &plan.argv;
    let out = Command::new(&argv[0])
        .arg("-F")
        .arg(sshd.client_config())
        .args(&argv[1..])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!(
            "{argv:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    if let [mv, rest @ ..] = &plan.then[..] {
        let moved = Command::new(mv).args(rest).status();
        assert!(moved.map_err(|e| e.to_string())?.success());
    }
    Ok(())
}

/// Names `scp`, a shell or a pattern would read as something else.
const NAMES: [&str; 9] = [
    "two words.txt",
    "it's \"quoted\".txt",
    "-rf",
    "at:noon.txt",
    "a[1].txt",
    "every*.txt",
    "back\\slash",
    "$(touch pwned);`id`",
    "~tilde",
];

#[test]
fn every_awkward_name_arrives_as_itself_both_ways() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let dir = tempfile::tempdir().unwrap();
    let [here, there, back] = ["here", "there there", "back"].map(|name| dir.path().join(name));
    for made in [&here, &there, &back] {
        std::fs::create_dir(made).unwrap();
    }
    // What `a[1].txt` would fetch if it were still a pattern.
    std::fs::write(there.join("a1.txt"), "the wrong file").unwrap();

    for name in NAMES {
        std::fs::write(here.join(name), name).unwrap();
        let far = there.join(name).display().to_string();
        copy(&sshd, CopyWay::ToHost, &here.join(name), &far).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(std::fs::read_to_string(there.join(name)).unwrap(), name);
        copy(&sshd, CopyWay::FromHost, &back, &far).unwrap_or_else(|e| panic!("{e}"));
        let got = back.join(format!("{name} from {ALIAS}"));
        assert_eq!(std::fs::read_to_string(got.join(name)).unwrap(), name);
        assert_eq!(std::fs::read_dir(&got).unwrap().count(), 1);
    }
    // One entry for each name and no more, so nothing ran and nothing else was fetched.
    assert_eq!(std::fs::read_dir(&back).unwrap().count(), NAMES.len());
}

#[test]
fn a_folder_goes_there_whole_and_only_a_file_comes_back() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join("site/deep")).unwrap();
    std::fs::write(root.join("site/deep/page"), "text").unwrap();
    std::fs::create_dir(root.join("back")).unwrap();

    let far = root.join("sent").display().to_string();
    copy(&sshd, CopyWay::ToHost, &root.join("site"), &far).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        std::fs::read_to_string(root.join("sent/deep/page")).unwrap(),
        "text"
    );

    // Out of the home folder and back down, so that nothing is written in a real one.
    let up = "../".repeat(dirs::home_dir().unwrap().components().count());
    let through_home = format!("~/{up}{}", far.trim_start_matches('/'));
    let back = root.join("back");
    let page = format!("{through_home}/deep/page");
    copy(&sshd, CopyWay::FromHost, &back, &page).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        std::fs::read_to_string(back.join(format!("page from {ALIAS}/page"))).unwrap(),
        "text"
    );
    // Its names could become one file here, so scp is never told it may take a folder.
    assert!(copy(&sshd, CopyWay::FromHost, &back, &through_home).is_err());
    // Nor does what is left of it have the name of a copy.
    assert!(!back.join(format!("sent from {ALIAS}")).exists());
}

#[test]
fn a_file_saved_under_the_new_name_while_scp_connects_is_not_written_over() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let dir = tempfile::tempdir().unwrap();
    let (far, back) = (dir.path().join("report.csv"), dir.path().join("back"));
    std::fs::write(&far, "theirs").unwrap();
    std::fs::create_dir(&back).unwrap();
    let plan = plan(&asked(&back, &far), None).unwrap();
    // Between the line's `mkdir` and its `scp`, a person saves into the folder they asked for.
    let mut line = plan.clone();
    let part = line.make.take().unwrap();
    std::fs::create_dir(&part).unwrap();
    let _ = std::fs::create_dir(back.join("new"));
    std::fs::write(back.join("new/report.csv"), "mine").unwrap();
    run(&sshd, &line).unwrap_or_else(|e| panic!("{e}"));
    let mine = std::fs::read_to_string(back.join("new/report.csv")).unwrap();
    assert_eq!(mine, "mine");
    // And what came is there too.
    let texts: Vec<_> = tree(&back).into_values().flatten().collect();
    assert!(texts.contains(&"theirs".to_string()), "{texts:?}");
}

fn asked(local: &Path, remote: &Path) -> CopyRequest {
    CopyRequest {
        alias: ALIAS.to_string(),
        way: CopyWay::FromHost,
        local: local.display().to_string(),
        remote: remote.display().to_string(),
        name: "new".to_string(),
    }
}

/// Every path under `root` and what is in it, `None` for a folder.
fn tree(root: &Path) -> std::collections::BTreeMap<String, Option<String>> {
    let mut found = std::collections::BTreeMap::new();
    let mut left = vec![root.to_path_buf()];
    while let Some(dir) = left.pop() {
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.strip_prefix(root).unwrap().display().to_string();
            let text = (!path.is_dir()).then(|| std::fs::read_to_string(&path).unwrap());
            found.insert(name, text);
            if path.is_dir() {
                left.push(path);
            }
        }
    }
    found
}

#[test]
fn a_whole_folder_comes_back_with_every_awkward_name() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let config = sshd.client_config();
    let dir = tempfile::tempdir().unwrap();
    let there = dir.path().join("it's [far] \"off\"!");
    let back = dir.path().join("ba\\ck *");
    std::fs::create_dir_all(there.join("empty/deeper")).unwrap();
    std::fs::create_dir(&back).unwrap();
    let every: String = (' '..='~').filter(|c| *c != '/').collect();
    let more = [
        every.as_str(),
        "\\",
        "end\\",
        "\\\"",
        "\"",
        "'",
        "#",
        "caf\u{e9} \u{4f60}",
    ];
    for folder in ["", "-r", "{a,b}", "x\\[y]"] {
        std::fs::create_dir_all(there.join(folder)).unwrap();
        for name in NAMES.iter().copied().chain(more) {
            std::fs::write(there.join(folder).join(name), format!("{folder} {name}")).unwrap();
        }
    }
    let plan = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap();
    assert!(!back.join("new").exists(), "something was copied by itself");
    assert_eq!(std::fs::read_dir(&back).unwrap().count(), 0);
    assert_eq!(plan.names.len(), tree(&there).len());
    run(&sshd, &plan).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(tree(&back.join("new")), tree(&there));
    // And never over what is there.
    let again = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap_err();
    assert!(again.contains("already exists"), "{again}");
}

#[test]
fn a_folder_that_changes_after_it_was_read_loses_nothing_in_silence() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let config = sshd.client_config();
    let dir = tempfile::tempdir().unwrap();
    let (there, back) = (dir.path().join("there"), dir.path().join("back"));
    std::fs::create_dir_all(there.join("sub")).unwrap();
    std::fs::create_dir(&back).unwrap();
    for name in ["a", "sub/b", "z"] {
        std::fs::write(there.join(name), name).unwrap();
    }
    let plan = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap();
    std::fs::write(there.join("sub/later"), "later").unwrap();
    std::fs::remove_file(there.join("sub/b")).unwrap();
    let why = run(&sshd, &plan).unwrap_err();
    assert!(why.contains("sub/b"), "{why}");
    // What did arrive does not have the name of a whole copy.
    assert!(!back.join("new").exists());

    // A file that became a folder is not passed over either.
    std::fs::write(there.join("sub/b"), "b").unwrap();
    let plan = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap();
    std::fs::remove_file(there.join("sub/b")).unwrap();
    std::fs::create_dir(there.join("sub/b")).unwrap();
    assert!(run(&sshd, &plan).is_err());
}

#[test]
fn links_and_what_cannot_be_read_there_are_refused_until_the_person_says_otherwise() {
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let config = sshd.client_config();
    let dir = tempfile::tempdir().unwrap();
    let (there, back) = (dir.path().join("there"), dir.path().join("back"));
    std::fs::create_dir_all(there.join("sub")).unwrap();
    std::fs::create_dir(&back).unwrap();
    std::fs::write(dir.path().join("outside"), "outside").unwrap();
    std::fs::write(there.join("sub/kept"), "kept").unwrap();
    std::os::unix::fs::symlink("../outside", there.join("points out")).unwrap();
    std::os::unix::fs::symlink("..", there.join("sub/round")).unwrap();

    let ask = |leave_out| plan_folder(&asked(&back, &there), leave_out, None, Some(&config));
    let why = ask(false).unwrap_err();
    assert!(
        why.contains("points out") && why.contains("sub/round"),
        "{why}"
    );
    let plan = ask(true).unwrap();
    assert_eq!(plan.left_out.len(), 2);
    run(&sshd, &plan).unwrap_or_else(|e| panic!("{e}"));
    let got = tree(&back.join("new"));
    assert_eq!(got.keys().collect::<Vec<_>>(), ["sub", "sub/kept"]);

    std::fs::remove_dir_all(back.join("new")).unwrap();
    use std::os::unix::fs::PermissionsExt;
    let shut = |mode| std::fs::set_permissions(there.join("sub"), PermissionsExt::from_mode(mode));
    shut(0o000).unwrap();
    let why = ask(true);
    shut(0o755).unwrap();
    // Root reads it all the same.
    if let Err(why) = why {
        assert!(why.contains("not all read"), "{why}");
    }
    for absent in [
        "nothing/here",
        "~/nothing-of-that-name-1026",
        "there/sub/kept",
    ] {
        let far = dir.path().join(absent);
        assert!(plan_folder(&asked(&back, &far), true, None, Some(&config)).is_err());
    }
    // An alias is a plain name here as for a file.
    let mut elsewhere = asked(&back, &there);
    elsewhere.alias = "you@host".to_string();
    assert!(plan_folder(&elsewhere, true, None, Some(&config)).is_err());
}

/// A small disk that tells capitals apart, which is what most hosts have and most Macs do not.
struct Disk(std::path::PathBuf);

impl Disk {
    fn mounted(dir: &Path) -> Option<Self> {
        let (image, at) = (dir.join("disk.dmg"), dir.join("disk"));
        std::fs::create_dir(&at).ok()?;
        let hdiutil = |args: &[&str], path: &Path| {
            let out = Command::new("/usr/bin/hdiutil")
                .args(args)
                .arg(path)
                .stdin(Stdio::null())
                .output();
            out.is_ok_and(|out| out.status.success())
        };
        let made = ["create", "-size", "20m", "-fs", "Case-sensitive APFS"];
        let on = ["attach", "-nobrowse", "-mountpoint", at.to_str()?];
        (hdiutil(&made, &image) && hdiutil(&on, &image)).then_some(Self(at))
    }
}

impl Drop for Disk {
    fn drop(&mut self) {
        let _ = Command::new("/usr/bin/hdiutil")
            .args(["detach", "-force"])
            .arg(&self.0)
            .output();
    }
}

#[test]
fn two_names_that_are_one_here_are_refused_and_one_added_later_replaces_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (sshd, disk) = match (SshdFixture::start(), Disk::mounted(dir.path())) {
        (Ok(sshd), Some(disk)) => (sshd, disk),
        _ => {
            eprintln!("skipping: this needs an sshd and a disk that tells capitals apart");
            return;
        }
    };
    let config = sshd.client_config();
    let (there, back) = (disk.0.join("there"), dir.path().join("back"));
    for made in [&there, &back] {
        std::fs::create_dir(made).unwrap();
    }
    std::fs::write(there.join("Report.txt"), "the first").unwrap();
    let early = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap();
    std::fs::write(there.join("report.txt"), "the second").unwrap();

    if !Path::new(&dir.path().join("BACK")).exists() {
        eprintln!("skipping: this disk tells capitals apart too");
        return;
    }
    let why = plan_folder(&asked(&back, &there), false, None, Some(&config)).unwrap_err();
    assert!(
        why.contains("Report.txt") && why.contains("report.txt"),
        "{why}"
    );
    // The plan made before the second was there still brings the first, and only it.
    run(&sshd, &early).unwrap_or_else(|e| panic!("{e}"));
    let got = tree(&back.join("new"));
    assert_eq!(
        got.into_iter().collect::<Vec<_>>(),
        [("Report.txt".into(), Some("the first".into()))]
    );

    // One saved under the new name while the copy ran is not written over.
    std::fs::remove_dir_all(back.join("new")).unwrap();
    std::fs::create_dir(back.join("new")).unwrap();
    std::fs::write(back.join("new/Report.txt"), "mine").unwrap();
    run(&sshd, &early).unwrap_or_else(|e| panic!("{e}"));
    let mine = std::fs::read_to_string(back.join("new/Report.txt")).unwrap();
    assert_eq!((mine.as_str(), tree(&back.join("new")).len()), ("mine", 3));

    // Onto a disk that tells them apart, both come.
    let whole = plan_folder(&asked(&disk.0, &there), false, None, Some(&config)).unwrap();
    run(&sshd, &whole).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(tree(&disk.0.join("new")), tree(&there));
}
