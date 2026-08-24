#!/usr/bin/env bash
#
# Build a scratch project worth pointing Tervin at.
#
# Manual testing against this repo is a poor test: it is huge, it is the thing
# being tested, and an agent let loose in it can edit Tervin itself. This makes a
# small, self-contained, throwaway repository that still has enough in it for
# Blocks, Threads, the file explorer and a Plan handoff to have something real to
# chew on — including a genuinely failing test, so "fix this" is a real request.
#
#   ./scripts/testbed.sh            # create it, print the path
#   ./scripts/testbed.sh --clean    # remove it
#
set -euo pipefail

BED="${TERVIN_TESTBED:-$HOME/tervin-testbed}"

if [[ "${1:-}" == "--clean" ]]; then
  rm -rf "$BED"
  echo "removed $BED"
  exit 0
fi

if [[ -e "$BED" ]]; then
  echo "already exists: $BED"
  echo "run with --clean first if you want a fresh one"
  exit 0
fi

mkdir -p "$BED/src" "$BED/docs"
cd "$BED"

cat > README.md <<'EOF'
# widget-service

A deliberately small service, used to exercise Tervin by hand.

Nothing here is real. It exists so Blocks, Threads, the file explorer and Plan
handoff have something to act on that is not Tervin's own source tree.
EOF

cat > AGENTS.md <<'EOF'
# Instructions for agents working here

- This is a throwaway test project. Nothing in it ships.
- Prefer small, surgical edits.
- The suite is stdlib `unittest`. Run it with `python3 -m unittest -v`.
EOF

cat > src/widget.py <<'EOF'
"""A widget, and the arithmetic it is bad at."""


def price_with_tax(price, rate):
    # Deliberately wrong: the rate is applied twice.
    taxed = price + (price * rate)
    return taxed + (price * rate)


def discount(price, percent):
    if percent < 0 or percent > 100:
        raise ValueError("percent must be between 0 and 100")
    return price * (1 - percent / 100)


def describe(name, price):
    return f"{name}: {price:.2f}"
EOF

cat > src/inventory.py <<'EOF'
"""Stock tracking, such as it is."""

from collections import defaultdict


class Inventory:
    def __init__(self):
        self._counts = defaultdict(int)

    def add(self, sku, count=1):
        self._counts[sku] += count

    def remove(self, sku, count=1):
        self._counts[sku] -= count
        return self._counts[sku]

    def total(self):
        return sum(self._counts.values())
EOF

# stdlib unittest, so the suite runs on a bare machine with no pip install.
cat > test_widget.py <<'EOF'
import unittest

from src.widget import price_with_tax, discount, describe


class TestWidget(unittest.TestCase):
    def test_price_with_tax(self):
        # This one fails: price_with_tax applies the rate twice.
        self.assertEqual(price_with_tax(100.0, 0.1), 110.0)

    def test_discount(self):
        self.assertEqual(discount(100.0, 25), 75.0)

    def test_describe(self):
        self.assertEqual(describe("bolt", 1.5), "bolt: 1.50")


if __name__ == "__main__":
    unittest.main()
EOF

touch src/__init__.py

cat > docs/NOTES.md <<'EOF'
# Notes

The tax calculation has been wrong since the first commit. Nobody has fixed it
because nobody reads the tests.
EOF

# A document written to exercise the viewer's refusals rather than its prose. A
# README that renders beautifully proves nothing about the case that matters: markup
# in a file somebody else committed. Every construct below is one the viewer has to
# show as text or name as unopened, and none of them can be checked against
# `README.md`, where they do not appear.
cat > docs/RENDERING.md <<'EOF'
# Rendering

A table, because a wide one must scroll inside its own box rather than push the
panel sideways:

| Route | Gate? | Notes |
| --- | --- | --- |
| `curl … \| sh` | **No** | An escaped pipe, inside a cell, inside a command. |
| `brew install` | Yes, once | Homebrew quarantines its own downloads. |

Links of every kind: [the notes](NOTES.md), [the README](../README.md),
[the project](https://example.com/), [this section](#rendering), and
[one that will not open](javascript:alert(1)).

A markdown image, which must be named rather than fetched:

![a tracking pixel](https://tracker.example.com/pixel.gif)

And the same thing written as HTML, which must be shown as the characters it is:

<div align="center">
<img src="https://tracker.example.com/pixel.gif" alt="a tracking pixel">
</div>

An inline <img src=x onerror=alert(1)> attribute and a <script>alert(1)</script>
tag, both of which belong on screen as the characters they are.

> A quote, with `code` in it and a **bold** run.

```sh
awk '{print $1}' /etc/hosts
```
EOF

cat > .gitignore <<'EOF'
__pycache__/
*.pyc
.pytest_cache/
EOF

# A committed `.tervin/`, which is the thing spec 06 is about: a directory of
# somebody else's commands that arrives with the clone. It is committed below with
# everything else, because "it came with the repository" is the whole situation the
# consent question exists for. One member of each kind, plus a workflow that does not
# parse — a listing that hides the broken file is the failure that matters most here,
# and it cannot be seen against a directory where everything is valid.
mkdir -p .tervin/workflows .tervin/notebooks

cat > .tervin/workflows/release.yaml <<'EOF'
name: Cut a release
description: Run the suite, then tag. Stops at the first failure.
steps:
  - name: Test
    command: python3 -m unittest -v
  - name: Tag
    command: git tag -a {{version}} -m "release {{version}}"
EOF

# Three steps whose middle one exits non-zero, because "a failed step stops the
# sequence" is the claim of spec 06 that cannot be checked against a workflow where
# everything passes. Running this by hand should leave two Blocks and a sentence naming
# step 2 — and no third Block at all.
cat > .tervin/workflows/checks.yaml <<'EOF'
name: Pre-commit checks
description: Three steps. The second fails on purpose, so the halt can be seen.
steps:
  - name: Find the tests
    command: ls test_widget.py
  - name: Fail on purpose
    command: python3 -c "import sys; sys.exit(3)"
  - name: Never reached
    command: echo "this step should not have run"
EOF

# Warp's own format, single-command, exactly as its published corpus writes it.
cat > .tervin/workflows/set-remote.yaml <<'EOF'
---
name: Change URL of remote git repository
command: "git remote set-url origin {{url}}"
tags:
  - git
description: Sets the URL for a remote git repository to a new URL
arguments:
  - name: url
    description: The new URL the remote repository should point to
    default_value: ~
EOF

# Warp's other shape, verbatim from its published corpus: one `command:` that is two
# shell lines. It is here because a newline typed at a prompt is a Return, so this is the
# file that tells a single-command claim from a claim that is only true of one-liners —
# and the step runner has to frame it as a paste to keep it one command and one Block.
cat > .tervin/workflows/delete-branch.yaml <<'EOF'
---
name: Delete local and remote git branch
command: "git push -d {{remote_name}} {{branch_name}}\ngit branch -d {{branch_name}}"
tags:
  - git
description: "Deletes a branch both locally and remotely. Two lines, one command."
arguments:
  - name: remote_name
    description: The name of the remote where the branch lives
    default_value: ~
  - name: branch_name
    description: The name of the branch to delete
    default_value: ~
EOF

# Deliberately not YAML, so the panel has a parse error to report.
cat > .tervin/workflows/broken.yaml <<'EOF'
name: Broken on purpose
command: [unclosed
EOF

cat > .tervin/commands.toml <<'EOF'
[[command]]
name = "Run one test"
command = "python3 -m unittest -v test_widget.TestWidget.{{test:test_discount}}"
description = "Run a single test by name"
EOF

# A notebook with all four states in it, because none of them can be seen against a
# document where everything resolves: a cell nobody has run, a cell whose recorded Block
# is not in this machine's history, a fenced example that is *not* a command, and prose
# in between. `blk_from_another_machine` is exactly what a notebook that arrived with a
# pull looks like — the reference is real and the Block is somebody else's.
cat > .tervin/notebooks/onboarding.md <<'EOF'
# Working on the widget service

The suite is stdlib `unittest`. One test fails on purpose:

```sh tervin
python3 -m unittest -v
```
```tervin-run
block blk_from_another_machine
at 2026-08-01T08:00:00Z
exit 1
status failed
command python3 -m unittest -v
```

Discounts are the interesting part. This one has never been run here:

```sh tervin
python3 -m unittest -v test_widget.TestWidget.test_discount
```

Do **not** run this one — it is an example of what the CI job does, not something to
type, and Tervin must not offer it:

```sh
rm -rf build/ && git clean -xdf
```
EOF

git init -q
git add -A
git -c user.email=testbed@example.com -c user.name="Testbed" \
  commit -q -m "Initial commit: a widget service with one real bug"

# A dirty working tree, so the Git panel has something to show.
printf '\ndef restock(self, sku, count):\n    self.add(sku, count)\n' >> src/inventory.py
printf 'scratch file, untracked\n' > scratch.txt

echo "$BED"
