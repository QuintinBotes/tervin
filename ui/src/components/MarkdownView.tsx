/**
 * The document viewer. A viewer, not an editor.
 *
 * `README.md`, `AGENTS.md`, a design document, later a notebook — read inside Tervin
 * instead of in a pager that loses the table or an editor that opens a second window.
 *
 * ## No HTML is produced anywhere on this path
 *
 * `lib/markdown.ts` parses to a tree of plain values and this file turns that tree
 * into React elements one node at a time. `dangerouslySetInnerHTML` is not used, and
 * there is no HTML string for it to be used with — a document that arrived with `git
 * clone` cannot introduce an element, because nothing here makes elements out of a
 * document's text. `<script>alert(1)</script>` in a file is twenty-four characters on
 * screen, which is what a viewer owes its reader and what a sanitiser would have
 * deleted without saying it had.
 *
 * ## A link is an action, never navigation
 *
 * No `<a href>` is rendered. That is deliberate twice over. This window holds the
 * workspace, so a navigation inside it is a bug however it was reached; and an href
 * that never exists cannot be the wrong href, which removes the class of mistake
 * rather than filtering instances of it. Every link is a control that asks the host
 * to do something: an `http(s)` or `mailto` URL goes to the system browser through
 * the same opener the terminal's links use, a path goes through `open_path`, which
 * decides against the project root, and a `.md` file opens here instead. A
 * destination `resolveTarget` refused is shown with the reason beside it — a link
 * that quietly stopped being a link would be exactly the silent-disabled-control this
 * project treats as a defect.
 *
 * ## Images are named, not fetched
 *
 * A document from a clone must not cause a request to somebody's server because
 * somebody opened it; a tracking pixel in a README would otherwise report every read.
 * The CSP would refuse the load anyway (`img-src 'self' data: blob:`), which is the
 * argument for doing it here rather than relying on it: a rule that fires invisibly
 * teaches nobody, and the alt text plus the source is more use than a broken frame.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import {
  inlineText,
  parseMarkdown,
  type MdBlock,
  type MdInline,
  type MdTarget,
} from "../lib/markdown";

/** Files this viewer renders as markdown rather than handing to the system. */
const MARKDOWN_SUFFIXES = [".md", ".markdown", ".mdown", ".mkd"];

/** Whether a path is a document this viewer can open. */
export function isMarkdownPath(path: string): boolean {
  const lower = path.toLowerCase();
  return MARKDOWN_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * The measure, in characters.
 *
 * Prose set to the full width of an overlay is prose nobody finishes a paragraph of;
 * every typographic source puts the comfortable line somewhere between 45 and 75
 * characters. Code and tables are exempt below, because wrapping a command line to
 * make it prettier changes what it says.
 */
const MEASURE = "74ch";

export function MarkdownView() {
  const s = useWorkspace();
  const path = s.markdownFile;
  const [file, setFile] = useState<api.TextFile | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Documents opened from a link in another one, so Back means something. */
  const [history, setHistory] = useState<string[]>([]);
  const scroller = useRef<HTMLDivElement | null>(null);

  const close = () => s.setMarkdownFile(null);

  useEffect(() => {
    if (path === null) return;
    let current = true;
    setFile(null);
    setRefusal(null);
    api
      .fsReadText(path)
      .then((read) => {
        if (!current) return;
        setFile(read);
        // A new document starts at its own top, not where the last one was left.
        scroller.current?.scrollTo({ top: 0 });
      })
      .catch((e) => {
        if (!current) return;
        // Answered here rather than on the rail: every refusal this command raises —
        // too large, not text, outside the project — is about the file that was asked
        // for, and the panel showing it is where that sentence belongs.
        setRefusal(describeError(e));
      });
    return () => {
      current = false;
    };
  }, [path]);

  /** Move to another document, remembering where we were. */
  const navigate = useCallback(
    (next: string) => {
      if (path !== null) setHistory((prev) => [...prev, path]);
      s.setMarkdownFile(next);
    },
    [path, s],
  );

  const back = () => {
    const previous = history[history.length - 1];
    if (previous === undefined) return;
    setHistory((prev) => prev.slice(0, -1));
    s.setMarkdownFile(previous);
  };

  const follow = useCallback(
    (target: MdTarget) => {
      if (path === null) return;
      void followTarget(target, path, {
        notice: (message) => useWorkspace.getState().pushNotice(message),
        open: navigate,
        scrollTo: (id) => {
          const element = scroller.current?.querySelector(`[data-md-anchor="${cssEscape(id)}"]`);
          element?.scrollIntoView({ block: "start" });
        },
      });
    },
    [navigate, path],
  );

  if (path === null) return null;
  const blocks = file ? parseMarkdown(file.text) : [];

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${basename(path)}`}
      data-testid="markdown-view"
      onClick={close}
      style={{ display: "grid", placeItems: "start center", paddingTop: "8vh", zIndex: 160 }}
    >
      <div
        className="overlay-surface col"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(860px, 94vw)", maxHeight: "80vh" }}
      >
        <div className="panel-header">
          <span className="label">Document</span>
          <span className="meta truncate grow" title={file?.path ?? path}>
            {basename(path)}
            {file && ` · ${file.bytes.toLocaleString()} bytes`}
          </span>
          {history.length > 0 && (
            <button className="btn btn-xs btn-ghost" data-testid="markdown-back" onClick={back}>
              Back
            </button>
          )}
          <button className="btn btn-xs btn-ghost" data-testid="markdown-close" onClick={close}>
            Close
          </button>
        </div>

        <div
          ref={scroller}
          className="grow selectable"
          data-testid="markdown-body"
          style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-7)" }}
        >
          {refusal ? (
            <div className="empty" data-testid="markdown-refusal">
              {refusal}
            </div>
          ) : file === null ? (
            <div className="meta">Reading…</div>
          ) : blocks.length === 0 ? (
            <div className="empty">This file is empty.</div>
          ) : (
            <div className="col" style={{ gap: "var(--sp-6)", maxWidth: MEASURE }}>
              <MarkdownBlocks blocks={blocks} onFollow={follow} />
            </div>
          )}
        </div>

        <div
          className="meta"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            borderTop: "1px solid var(--tervin-line)",
            textWrap: "pretty",
          }}
        >
          {/* Said once, here, rather than implied by three different absences. */}
          Rendered from the file's own text. HTML in a document is shown as written
          rather than drawn, images are named rather than fetched, and a link opens
          through Tervin — in your browser, in your editor, or here — never in this
          window.
        </div>
      </div>
    </div>
  );
}

/** What a link does, split out so the decision can be read without the panel around it. */
interface FollowPorts {
  notice: (message: string) => void;
  open: (path: string) => void;
  scrollTo: (id: string) => void;
}

/**
 * Act on one link, given the document it was in.
 *
 * Exported for its test: what a `javascript:` destination does is a claim worth
 * asserting directly, and the answer — nothing reaches the host at all — is not
 * visible from the outside of a click handler.
 */
export async function followTarget(
  target: MdTarget,
  documentPath: string,
  ports: FollowPorts,
): Promise<void> {
  switch (target.kind) {
    case "refused":
      // Already said beside the link. Repeating it on the rail would be shouting.
      return;

    case "anchor":
      ports.scrollTo(target.id);
      return;

    case "external": {
      // The same opener the terminal's links use, imported the same way: it is a
      // Tauri plugin, and a test that mounts this component has no host behind it.
      const opener = await import("@tauri-apps/plugin-opener").catch(() => null);
      if (opener === null) {
        ports.notice(`${target.url} could not be opened: this build has no opener.`);
        return;
      }
      try {
        await opener.openUrl(target.url);
      } catch (e) {
        // Said rather than swallowed. A link that was pressed and did nothing is
        // indistinguishable from a link that is merely slow.
        ports.notice(describeError(e));
      }
      return;
    }

    case "path": {
      const resolved = resolveAgainst(documentPath, target.path);
      if (isMarkdownPath(resolved)) {
        ports.open(resolved);
        return;
      }
      try {
        const outcome = await api.openPath(resolved, false);
        if (outcome.kind === "needs_confirmation") {
          // Not opened, and the host's own sentence says why. The viewer does not
          // put up its own confirmation: a link in a document is a weaker request
          // than a path somebody clicked in their own terminal output, and "outside
          // the project" is the answer rather than a question to press through.
          ports.notice(`${outcome.reason} Not opened.`);
        }
      } catch (e) {
        ports.notice(describeError(e));
      }
      return;
    }
  }
}

/** Resolve a document-relative path, leaving an absolute one alone. */
export function resolveAgainst(documentPath: string, href: string): string {
  if (href.startsWith("/")) return href;
  const parts = documentPath.split("/").slice(0, -1);
  for (const segment of href.split("/")) {
    if (segment === "." || segment === "") continue;
    // `..` is resolved here so the path shown in a refusal is the one meant, and
    // resolved again by the host, which canonicalises before it decides. Two
    // resolutions rather than one because only the second one is the check.
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Quote an anchor id for an attribute selector.
 *
 * `CSS.escape` is not in jsdom and the ids here are heading slugs, so the characters
 * that need handling are the quote and the backslash.
 */
function cssEscape(id: string): string {
  return id.replace(/["\\]/g, "\\$&");
}

// ------------------------------------------------------------------- blocks

/**
 * Draw a parsed document.
 *
 * Exported because a notebook's prose is markdown and there is one renderer for that in
 * this product. A second one would be a second answer to what a link does and what
 * happens to raw HTML, and the answers here — no `<a href>` anywhere, HTML shown as
 * source, images named rather than fetched — are the ones worth having in both places.
 */
export function MarkdownBlocks({
  blocks,
  onFollow,
}: {
  blocks: MdBlock[];
  onFollow: (target: MdTarget) => void;
}) {
  return (
    <>
      {blocks.map((block, i) => (
        <Block key={i} block={block} onFollow={onFollow} />
      ))}
    </>
  );
}

function Block({ block, onFollow }: { block: MdBlock; onFollow: (target: MdTarget) => void }) {
  switch (block.kind) {
    case "heading": {
      const Tag = (`h${Math.min(block.level, 6)}` as unknown) as "h1";
      // Three sizes for six levels: past the third, a document is using depth to
      // organise rather than to shout, and four more sizes would be four more
      // near-identical greys. Written as three complete declarations rather than one
      // ternary inside the style, so `design/type-floor.test.ts` can resolve each.
      const size =
        block.level === 1
          ? { fontSize: "var(--text-section)" }
          : block.level === 2
            ? { fontSize: "var(--text-title)" }
            : { fontSize: "var(--text-subsection)" };
      return (
        <Tag
          data-md-anchor={block.id}
          style={{
            margin: 0,
            ...size,
            fontWeight: 600,
            lineHeight: 1.3,
            color: "var(--tervin-ink)",
          }}
        >
          <Inlines content={block.content} onFollow={onFollow} />
        </Tag>
      );
    }

    case "paragraph":
      return (
        <p style={PROSE}>
          <Inlines content={block.content} onFollow={onFollow} />
        </p>
      );

    case "code":
      return (
        <div className="col" style={{ gap: "var(--sp-0)" }}>
          <pre className="mono" style={CODE_BLOCK} data-testid="markdown-code">
            {block.text}
          </pre>
          {!block.closed && (
            // The file, not the viewer: a fence that never closed means everything
            // after it was read as code, and the reader should know which it is.
            <span className="meta tone-amber">
              This fence is not closed in the file, so everything after it is shown as
              code.
            </span>
          )}
        </div>
      );

    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          start={block.ordered ? block.start : undefined}
          style={{ ...PROSE, margin: 0, paddingLeft: "var(--sp-8)" }}
        >
          {block.items.map((item, i) => (
            <li key={i} style={{ marginBottom: "var(--sp-2)" }}>
              <div className="col" style={{ gap: "var(--sp-3)" }}>
                <MarkdownBlocks blocks={item} onFollow={onFollow} />
              </div>
            </li>
          ))}
        </Tag>
      );
    }

    case "quote":
      return (
        <blockquote
          style={{
            margin: 0,
            paddingLeft: "var(--sp-6)",
            borderLeft: "2px solid var(--tervin-line)",
            color: "var(--tervin-ink-2)",
            display: "flex",
            flexDirection: "column",
            gap: "var(--sp-4)",
          }}
        >
          <MarkdownBlocks blocks={block.blocks} onFollow={onFollow} />
        </blockquote>
      );

    case "table":
      return (
        // Its own scroller: a wide table must not push the panel sideways, which is
        // what a table of shell commands does at any window somebody actually uses.
        <div style={{ overflowX: "auto", maxWidth: "100%" }}>
          <table
            data-testid="markdown-table"
            style={{ borderCollapse: "collapse", fontSize: "var(--text-secondary)" }}
          >
            <thead>
              <tr>
                {block.header.map((cell, i) => (
                  <th key={i} style={{ ...CELL, textAlign: block.align[i] ?? "left" }}>
                    <Inlines content={cell} onFollow={onFollow} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} style={{ ...CELL, textAlign: block.align[c] ?? "left" }}>
                      <Inlines content={cell} onFollow={onFollow} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "rule":
      return <hr style={{ border: 0, borderTop: "1px solid var(--tervin-line)", margin: 0 }} />;

    case "html":
      // The characters, as written, drawn as the source they are. Not rendered and
      // not hidden: a reader comparing this with the file has to find them here.
      return (
        <pre
          className="mono meta"
          style={{ ...CODE_BLOCK, background: "transparent" }}
          data-testid="markdown-html"
        >
          {block.text}
        </pre>
      );
  }
}

/**
 * Prose sizing.
 *
 * 14px rather than the 13px `--text-body` that chrome takes, because this is the one
 * surface in Tervin whose job is to be read for minutes at a time — spec 06.4 sets
 * the floor for a document panel at 14, and `--text-subsection` is that size already
 * on the scale rather than a number written in beside it.
 */
const PROSE: React.CSSProperties = {
  margin: 0,
  fontSize: "var(--text-subsection)",
  lineHeight: 1.6,
  color: "var(--tervin-ink)",
  textWrap: "pretty",
};

const CODE_BLOCK: React.CSSProperties = {
  margin: 0,
  padding: "var(--sp-4)",
  background: "var(--tervin-bg)",
  border: "1px solid var(--tervin-line)",
  borderRadius: "var(--radius-md)",
  fontSize: "var(--text-body)",
  lineHeight: 1.5,
  // A command line is wrapped rather than clipped: a reader who cannot see the end
  // of a command cannot check it, and this panel exists for checking things.
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  overflowX: "auto",
};

const CELL: React.CSSProperties = {
  border: "1px solid var(--tervin-line)",
  padding: "var(--sp-2) var(--sp-4)",
  verticalAlign: "top",
};

// ------------------------------------------------------------------- inlines

function Inlines({
  content,
  onFollow,
}: {
  content: MdInline[];
  onFollow: (target: MdTarget) => void;
}) {
  return (
    <>
      {content.map((node, i) => (
        <Inline key={i} node={node} onFollow={onFollow} />
      ))}
    </>
  );
}

function Inline({ node, onFollow }: { node: MdInline; onFollow: (target: MdTarget) => void }) {
  switch (node.kind) {
    case "text":
      return <>{node.text}</>;

    case "code":
      return (
        <code
          className="mono"
          style={{
            // The scale's own rung rather than a fraction of the prose around it: a
            // relative size resolves to a different number in a heading, a paragraph
            // and a table cell, and none of the three could be measured against the
            // floor by anything.
            fontSize: "var(--text-body)",
            padding: "0 3px",
            background: "var(--tervin-bg)",
            border: "1px solid var(--tervin-hairline)",
            borderRadius: "var(--radius-chip)",
          }}
        >
          {node.text}
        </code>
      );

    case "emphasis":
      return (
        <em>
          <Inlines content={node.content} onFollow={onFollow} />
        </em>
      );

    case "strong":
      return (
        <strong style={{ fontWeight: 600 }}>
          <Inlines content={node.content} onFollow={onFollow} />
        </strong>
      );

    case "break":
      return <br />;

    case "image":
      // Named, never loaded. The reason is in this file's header; the sentence here
      // is what a reader needs, which is that something is missing and what it was.
      return (
        <span data-testid="markdown-image" className="meta" title={node.source}>
          [image not loaded{node.alt ? `: ${node.alt}` : ""} — {node.source}]
        </span>
      );

    case "link": {
      if (node.target.kind === "refused") {
        return (
          <span data-testid="markdown-refused-link">
            <Inlines content={node.content} onFollow={onFollow} />{" "}
            <span className="meta tone-amber">({node.target.reason})</span>
          </span>
        );
      }
      const label = inlineText(node.content);
      return (
        <button
          type="button"
          data-testid="markdown-link"
          // A button rather than an anchor, and the header says why: this window is
          // the workspace, so nothing in a document may navigate it.
          onClick={() => onFollow(node.target)}
          title={describeTarget(node.target)}
          aria-label={`${label} — ${describeTarget(node.target)}`}
          style={{
            display: "inline",
            padding: 0,
            border: 0,
            background: "none",
            font: "inherit",
            color: "var(--tervin-accent)",
            textDecoration: "underline",
            textUnderlineOffset: "2px",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <Inlines content={node.content} onFollow={onFollow} />
        </button>
      );
    }
  }
}

/** What pressing this link will do, in the words the tooltip and the label share. */
function describeTarget(target: MdTarget): string {
  switch (target.kind) {
    case "external":
      return `Opens ${target.url} in your browser`;
    case "path":
      return isMarkdownPath(target.path)
        ? `Opens ${target.path} here`
        : `Opens ${target.path} with your default application`;
    case "anchor":
      return "Moves to that place in this document";
    case "refused":
      return target.reason;
  }
}
