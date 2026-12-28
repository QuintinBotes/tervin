//! The copy line Connections shows, run by the real `scp` against a real `sshd` (#1012).
//!
//! The one thing added to the product's own words is `-F`, which says which daemon and key.

use session_manager::copy::{plan, CopyRequest, CopyWay};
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
    let argv = plan(&request, None)?.argv;
    let out = Command::new(&argv[0])
        .arg("-F")
        .arg(sshd.client_config())
        .args(&argv[1..])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    match out.status.success() {
        true => Ok(()),
        false => Err(format!(
            "{argv:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        )),
    }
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
        assert_eq!(std::fs::read_to_string(back.join(name)).unwrap(), name);
    }
    // One entry for each name and no more, so nothing ran and nothing else was fetched.
    assert_eq!(std::fs::read_dir(&back).unwrap().count(), NAMES.len());
}

#[test]
fn a_folder_is_copied_whole_and_home_on_the_host_is_the_accounts() {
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
    copy(&sshd, CopyWay::FromHost, &root.join("back"), &through_home)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        std::fs::read_to_string(root.join("back/sent/deep/page")).unwrap(),
        "text"
    );
}
