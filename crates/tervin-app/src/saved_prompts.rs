//! Prompts a person keeps for their agents, with a workflow's arguments (#984).
//!
//! In a file of the person's own beside `agents.toml`, and never a project's: a prompt decides
//! what an agent is asked to do. A name and a text with `{{holes}}`, so the parser is
//! [`block_engine::workflow`]'s. Nothing here reaches an agent: a filled prompt goes back to the
//! window, which puts it in the composer.

use std::path::{Path, PathBuf};

use block_engine::workflow::{self, Argument};
use block_engine::{saved, WorkflowParameter};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::commands::{blocking, CommandError, Result};

/// A read, a change and a write are one act: two windows may save at once.
static WRITING: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SavedPrompt {
    /// What the list calls it, and its key.
    pub name: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub arguments: Vec<Argument>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    #[serde(default, rename = "prompt")]
    prompts: Vec<SavedPrompt>,
}

/// One prompt, with its holes worked out for the window as a workflow's are.
#[derive(Debug, Serialize)]
pub struct SavedPromptView {
    #[serde(flatten)]
    pub prompt: SavedPrompt,
    pub parameters: Vec<WorkflowParameter>,
}

pub fn path() -> PathBuf {
    tervin_core::paths::config_dir().join("prompts.toml")
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("saved_prompts", why)
}

fn parameters(prompt: &SavedPrompt) -> Result<Vec<WorkflowParameter>> {
    workflow::merge_parameters(&[&prompt.text], &prompt.arguments)
        .map(|(parameters, _)| parameters)
        .map_err(|e| refused(format!("In the prompt “{}”, {e}.", prompt.name)))
}

/// A file that cannot be read is an error and never an empty list, which a save would then write
/// over a hand edit.
fn read(path: &Path) -> Result<File> {
    match std::fs::read_to_string(path) {
        Ok(text) => toml::from_str(&text)
            .map_err(|e| refused(format!("{} could not be parsed: {e}", path.display()))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(File::default()),
        Err(e) => Err(refused(format!(
            "{} could not be read: {e}",
            path.display()
        ))),
    }
}

fn write(path: &Path, file: &File) -> Result<()> {
    let text = toml::to_string_pretty(file).map_err(refused)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(refused)?;
    }
    let header = "# Prompts you keep for your agents. {{name}} is a part to fill in, and an\n\
                  # [[prompt.arguments]] entry says more about one: description, default_value,\n\
                  # and choices or choices_command, as in a workflow.\n\n";
    tervin_core::paths::write_private(path, format!("{header}{text}")).map_err(refused)
}

fn find<'a>(file: &'a File, name: &str) -> Result<&'a SavedPrompt> {
    file.prompts.iter().find(|p| p.name == name).ok_or_else(|| {
        refused(format!(
            "There is no saved prompt called “{name}” any more."
        ))
    })
}

pub(crate) fn parameters_of(path: &Path, name: &str) -> Result<Vec<WorkflowParameter>> {
    parameters(find(&read(path)?, name)?)
}

fn list(path: &Path) -> Result<Vec<SavedPromptView>> {
    read(path)?
        .prompts
        .into_iter()
        .map(|prompt| {
            Ok(SavedPromptView {
                parameters: parameters(&prompt)?,
                prompt,
            })
        })
        .collect()
}

/// Keep `prompt`, in the place of the one called `replaces` where this is an edit.
fn save(path: &Path, mut prompt: SavedPrompt, replaces: Option<&str>) -> Result<()> {
    let _writing = WRITING.lock();
    prompt.name = prompt.name.trim().to_string();
    let name_fits = prompt.name.chars().count() <= workflow::MAX_NAME;
    if prompt.name.is_empty() || !name_fits || !block_engine::extension::plain(&prompt.name) {
        return Err(refused(format!(
            "A prompt needs a name of one line, at most {} characters.",
            workflow::MAX_NAME
        )));
    }
    if prompt.text.trim().is_empty() {
        return Err(refused("A prompt needs a text."));
    }
    if prompt.text.len() > saved::MAX_TEMPLATE {
        return Err(refused(format!(
            "The text is {} bytes, more than the {} a prompt may have.",
            prompt.text.len(),
            saved::MAX_TEMPLATE
        )));
    }
    parameters(&prompt)?;
    let mut file = read(path)?;
    if let Some(old) = replaces {
        find(&file, old)?;
    }
    if replaces != Some(prompt.name.as_str()) && find(&file, &prompt.name).is_ok() {
        return Err(refused(format!(
            "There is a saved prompt called “{}” already. Give this one another name.",
            prompt.name
        )));
    }
    match file
        .prompts
        .iter()
        .position(|p| Some(p.name.as_str()) == replaces)
    {
        Some(at) => file.prompts[at] = prompt,
        None => file.prompts.push(prompt),
    }
    write(path, &file)
}

fn delete(path: &Path, name: &str) -> Result<()> {
    let _writing = WRITING.lock();
    let mut file = read(path)?;
    file.prompts.retain(|p| p.name != name);
    write(path, &file)
}

/// The text with its holes filled. One left empty stays as it is written, to be seen.
fn render(path: &Path, name: &str, values: &[(String, String)]) -> Result<String> {
    let file = read(path)?;
    let prompt = find(&file, name)?;
    let values = workflow::with_defaults(&parameters(prompt)?, values);
    Ok(saved::render(&prompt.text, &values))
}

#[tauri::command]
pub async fn saved_prompts() -> Result<Vec<SavedPromptView>> {
    blocking(|| list(&path())).await
}

#[tauri::command]
pub async fn saved_prompt_save(prompt: SavedPrompt, replaces: Option<String>) -> Result<()> {
    blocking(move || save(&path(), prompt, replaces.as_deref())).await
}

#[tauri::command]
pub async fn saved_prompt_delete(name: String) -> Result<()> {
    blocking(move || delete(&path(), &name)).await
}

#[tauri::command]
pub async fn saved_prompt_render(name: String, values: Vec<(String, String)>) -> Result<String> {
    blocking(move || render(&path(), &name, &values)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prompt(name: &str, text: &str) -> SavedPrompt {
        SavedPrompt {
            name: name.into(),
            text: text.into(),
            description: None,
            arguments: Vec::new(),
        }
    }

    #[test]
    fn a_prompt_kept_with_its_arguments_comes_back_filled() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("prompts.toml");
        let mut review = prompt("Review", "Review {{area}} for {{what}}.\nBe brief.");
        review.arguments = toml::from_str::<std::collections::BTreeMap<String, Vec<Argument>>>(
            "[[a]]\nname = \"what\"\ndefault_value = \"races\"\nchoices = [\"races\", \"leaks\"]\n",
        )
        .unwrap()
        .remove("a")
        .unwrap();
        save(&path, review.clone(), None).unwrap();

        let listed = list(&path).unwrap();
        assert_eq!(listed[0].prompt, review);
        assert_eq!(listed[0].parameters[1].choices, ["races", "leaks"]);
        let area = [("area".to_string(), "the queue".to_string())];
        assert_eq!(
            render(&path, "Review", &area).unwrap(),
            "Review the queue for races.\nBe brief."
        );
        assert!(render(&path, "Review", &[]).unwrap().contains("{{area}}"));
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn a_save_never_takes_the_place_of_another_prompt_or_of_a_file_it_could_not_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("prompts.toml");
        save(&path, prompt("a", "one"), None).unwrap();
        save(&path, prompt("b", "two"), None).unwrap();
        assert!(save(&path, prompt("a", "new"), None).is_err());
        assert!(save(&path, prompt("a", "new"), Some("b")).is_err());
        save(&path, prompt("c", "three"), Some("a")).unwrap();
        let names: Vec<_> = list(&path)
            .unwrap()
            .into_iter()
            .map(|p| p.prompt.name)
            .collect();
        assert_eq!(names, ["c", "b"]);
        delete(&path, "c").unwrap();
        assert_eq!(list(&path).unwrap().len(), 1);

        std::fs::write(&path, "[[prompt]]\nname = ").unwrap();
        assert!(save(&path, prompt("d", "four"), None).is_err());
        assert!(delete(&path, "b").is_err());
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "[[prompt]]\nname = "
        );
    }
}
