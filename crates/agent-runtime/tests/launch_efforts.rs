//! Efforts belong to a model where a runtime names them per model — and a runtime that
//! names one list for itself is untouched by that.
//!
//! `LaunchChoice::efforts` was added for Codex, whose catalogue publishes a different
//! set of reasoning levels per model. The addition is defaulted and additive precisely
//! so the other adapters keep the answer they already had, and this file is what says
//! that out loud: an empty `efforts` on a model row means "the runtime-wide list still
//! applies", never "this model has no efforts".

use agent_runtime::runtime::AgentRuntime;
use agent_runtime::ClaudeCodeRuntime;

#[test]
fn a_runtime_that_names_one_effort_list_still_works() {
    let options = ClaudeCodeRuntime::new().launch_options();

    // Claude Code takes `--effort`, and takes the same set whichever model is chosen, so
    // one runtime-wide list is the true statement for it rather than a limitation.
    assert!(
        !options.efforts.is_empty(),
        "Claude Code publishes its own effort list"
    );
    assert_eq!(options.efforts[0].value, "", "{:?}", options.efforts[0]);

    // Nothing was hung on its model rows. A per-model list here would be this repository
    // asserting a split the CLI does not make.
    assert!(!options.models.is_empty());
    assert!(
        options.models.iter().all(|model| model.efforts.is_empty()),
        "{:?}",
        options.models
    );
}
