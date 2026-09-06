import { useState } from "react";
import { t } from "../../lib/strings";

export function PromptsAbout() {
  const [open, setOpen] = useState(false);
  return (
    <div className="col" style={{ flex: "none", borderTop: "1px solid var(--tervin-line)" }}>
      <button
        className="list-row"
        aria-expanded={open}
        data-testid="prompts-about"
        title={open ? t("history.about.hide") : t("history.about.show")}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="dim tabular" style={{ width: 10, flex: "none" }} aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
        <span className="label">About prompt history</span>
      </button>
      <div
        hidden={!open}
        style={{ padding: "var(--sp-6)", maxHeight: "33vh", overflow: "auto", textWrap: "pretty" }}
      >
        <p style={{ margin: 0, fontSize: "var(--text-body)" }}>
          A shell records what you typed. No agent records what you <em>asked</em> in a
          form you can search.
        </p>
        <p style={{ marginTop: "var(--sp-4)", fontSize: "var(--text-body)" }}>
          Every Thread's prompts and replies are kept here, searchable by their text,
          whichever agent produced them. Reasoning passages are left out: they are long,
          model-specific, and would bury what you wrote under a model's thinking about it.
        </p>
        <div className="meta" style={{ marginTop: "var(--sp-6)" }}>
          {/* "The two histories are kept differently" was the string here, and spec
              20.6 is what made it wrong: `.label` became 10.5px uppercase mono, and a
              thirty-eight character sentence in tracked caps is 271px of text that has
              to be spelled out rather than recognised. The difference it announced now
              lives in the two lines under it: one never deleted, the other expires. The
              label names the subject, and the sentences carry the fact. */}
          <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
            Retention
          </div>
          <div>
            <strong>Commands</strong> are never deleted. A command and its output are
            small and stay useful for years.
          </div>
          <div style={{ marginTop: "var(--sp-1)" }}>
            <strong>Prompts</strong> expire after a window, thirty days by default,
            because a transcript is large and stops being useful quickly. The control is
            at the bottom of the list.
          </div>
        </div>
      </div>
    </div>
  );
}

