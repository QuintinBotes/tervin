# A disposed decoration can stay on `DecorationService`'s list for the life of the terminal

**`@xterm/xterm@6.0.0`**, read and measured on 2026-09-13. Written as an upstream report:
it can be filed as an issue without editing, and it stands on its own if nobody files it.
Nothing here is about the application that found it, except the last section, which is
what the defect cost one host.

## The behaviour

`DecorationService` keeps every decoration in a `SortedList` keyed on `marker.line`, and
removes one from that list in the handler for its own `onDispose`. When the decoration is
disposed *because its marker was disposed*, the key the removal searches for is already
`-1`, because `Marker.dispose()` sets `line` to `-1` before it fires. The binary search
looks for a key the list was never ordered by. On most shapes it still finds the value,
because the dying decoration is the lowest-keyed entry and sits at index 0; on the shapes
below it does not, `SortedList.delete` returns false, `onDecorationRemoved` never fires,
and the entry stays on the list until the terminal is disposed.

Two things follow, and both are observable:

- **`BufferDecorationRenderer._doRefreshDecorations` iterates that list on every rendered
  viewport change** and calls `_refreshStyle` on every entry, on or off screen. A stranded
  entry is therefore work in every frame, for the life of the terminal.
- **A stranded entry whose marker is still alive is handed a fresh element** the next time
  its row is inside the viewport, and nothing will ever remove that element. It carries no
  class from whoever registered it, because the class is normally added by an `onRender`
  listener and that emitter went with the disposal.

## The two lines

`src/common/buffer/Marker.ts`, in `dispose()`:

```ts
this.isDisposed = true;
this.line = -1;
// Emit before super.dispose such that dispose listeners get a change to react
this._onDispose.fire();
```

`src/common/services/DecorationService.ts`, in `registerDecoration()`:

```ts
private readonly _decorations: SortedList<IInternalDecoration> =
  new SortedList(e => e?.marker.line);
...
const markerDispose = decoration.marker.onDispose(() => decoration.dispose());
const listener = decoration.onDispose(() => {
  listener.dispose();
  if (decoration) {
    if (this._decorations.delete(decoration)) {   // <- searches for marker.line, now -1
      this._onDecorationRemoved.fire(decoration);
    }
    markerDispose.dispose();
  }
});
```

`SortedList.delete` reads the key once (`const key = this._getKey(value)`), binary searches
for it, and returns false when `this._getKey(this._array[i]) !== key`. The docblock on
`_decorations` states the assumption the defect breaks: *"while marker line values do
change, they should all change by the same amount so this should never become out of
order"*. A marker set to `-1` while its neighbours keep their lines is exactly a key that
did not change by the same amount, and the entry stays at the position its old key put it
in, so the list is no longer sorted and searches for keys near it can miss too.

## Which paths miss and which do not

Measured against a real `Terminal` opened on a real element, one full width
`backgroundColor` decoration per buffer line, `cols: 72`, `rows: 16`, `scrollback: 64`,
one decoration per line of an 80 line buffer, then the buffer disturbed one way per case.
The two cases that put two of something on a row registered 160 rather than 80. The number
is how many entries were still on `DecorationService.decorations` afterwards with
`isDisposed === true`.

| what happened to the rows | stranded |
|---|---|
| 200 more lines written, so every row was trimmed one line at a time | **0** |
| the same, with the markers registered in descending line order | **0** |
| the same, with two markers on every line | **0** |
| the same, with two decorations on every marker | **0** |
| `\x1b[2J`, which is what `clear` and a full screen program write | **16**, the rows under the grid |
| `CSI M` inside a scroll region, 20 times | **6** |
| a column change that unwrapped 60 wrapped lines, trimming 39 at once | **38** |
| every decoration disposed by hand, decoration first, then its marker | **0** |

**The ordinary case is safe and the bulk cases are not.** A one line trim disposes exactly
one marker, that marker's decoration is the list's first entry, `_search(-1)` returns index
0 and the key there is `-1`, so the removal hits. Every case that disposes more than one
marker at once, or disposes a marker that is not the lowest on the list, misses for all but
one of them: `Buffer.clearMarkers(y)` from an erase, `onDelete` from a line delete, and the
multi line `onTrim` that `Buffer.resize` fires during reflow.

**Disposing the decoration before its marker is the working order**, and is the only thing
a host can do about this: the key is then the real line, the search is ordinary, and all 80
of 80 were removed. It stops working once the list is polluted, which is the second half of
the cost below.

**Nothing in the public surface removes an entry once its marker is gone.** Tried in turn on
a list holding 16 stranded entries, reading the list after each: more rows written, a column
change and back, an alternate screen round trip, `scrollback` set to 0 and back (which took
every live entry with it and left all 16), `term.clear()`, a forced `term.refresh()`. All 16
survived every one of them. `term.reset()` is the only call that clears them, and it takes
the buffer and the scrollback with it.

## A minimal reproduction

No host application, no build step. Save as `repro.html` and open it.

```html
<!doctype html>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@xterm/xterm@6.0.0/css/xterm.css" />
<div id="host" style="width: 600px; height: 260px"></div>
<pre id="out"></pre>
<script type="module">
  import { Terminal } from "https://cdn.jsdelivr.net/npm/@xterm/xterm@6.0.0/+esm";

  const term = new Terminal({ allowProposedApi: true, cols: 72, rows: 16, scrollback: 64 });
  term.open(document.getElementById("host"));

  const held = () => [...term._core._decorationService.decorations];
  const disposed = () => held().filter((d) => d.isDisposed).length;

  term.write("x\r\n".repeat(100), () => {
    const buffer = term.buffer.active;
    for (let line = 0; line < buffer.length; line++) {
      const marker = term.registerMarker(line - (buffer.baseY + buffer.cursorY));
      if (!marker) continue;
      const decoration = term.registerDecoration({
        marker, x: 0, width: term.cols, height: 1, layer: "bottom", backgroundColor: "#12131A",
      });
      if (!decoration) marker.dispose();
    }
    const before = `${held().length} on the list, ${disposed()} of them disposed`;

    // An erase, which is what `clear` writes and what a full screen program writes as it
    // starts. `Buffer.clearMarkers` disposes the markers under the grid where they are.
    term.write("\x1b[2J", () => {
      const after = `${held().length} on the list, ${disposed()} of them disposed`;
      // The same again, this time letting the rows scroll away one at a time.
      term.write("x\r\n".repeat(200), () => {
        document.getElementById("out").textContent =
          `before the erase: ${before}\nafter the erase:  ${after}\n` +
          `after 200 more rows: ${held().length} on the list, ${disposed()} disposed\n` +
          `expected: every disposed decoration off the list; observed: they stay`;
      });
    });
  });
</script>
```

Observed with jsdom driving the real `@xterm/xterm@6.0.0`, which is where the three lines
below were read. The page above has not been opened in a browser by the author; what has
been observed in a browser is the same stranding reached by a different route, in the
WKWebView of the host application in the last section.

```
before the erase: 80 on the list, 0 of them disposed
after the erase:  80 on the list, 16 of them disposed
after 200 more rows: 16 on the list, 16 disposed
```

The 16 are the decorations whose markers `\x1b[2J` disposed. They are still walked on every
frame, and the terminal has no way to reach them.

The second symptom needs one more step and is worth seeing, because it is what makes the
leak visible rather than merely expensive: dispose a decoration by hand while its marker is
still alive on a list that already holds stranded entries, then scroll its row back into
view. The entry is handed a brand new element carrying only `xterm-decoration`, permanently
attached, owned by nobody.

## What it costs a host application

One data point, measured rather than estimated, on a terminal workspace that draws each
shell command as a card out of decorations: a header and an accent bar per command, and one
`backgroundColor` decoration per row of its output. One pane, 72 by 16, scrollback 10,000,
WebGL renderer, WKWebView on Apple Silicon, macOS 26.6.2.

- **Five hundred commands of twenty rows each left 67,328 to 67,964 stranded entries**
  against 1,000 live ones, reproduced in four runs driven four different ways. The pane
  reaches that in the first hundred commands, which is two to five seconds of output.
- **After that the list grows by exactly two entries per command**, and those two are
  decorations the application disposed itself, in the safe order, with their markers still
  alive. That is the polluted list defeating a correct removal: 2.0 per command over 400
  commands in one run, 100 per 50 commands in another.
- **The walk is 4.10 ms per frame at 68,468 entries and 0.47 ms at 1,002**, medians of
  three sampling runs of sixty frames each, taken on one pane inside one run by removing
  the disposed entries by surgery between the two samples. The dead entries are 89% of that
  walk. They are cheaper each than a live one, 0.054 microseconds against 0.20, because
  they have no element to style, and there is no bound on how many of them there can be.
- **A pane never gets them back.** They go when the terminal is disposed, which for this
  application is when the user closes the pane.

## What would fix it

Any one of these, in increasing order of invasiveness:

1. **Fire `onDispose` before `line` is set to `-1`**, or carry the old line alongside. The
   comment on that line already says dispose listeners are meant to get a chance to react;
   they get one, with a key that no longer locates anything.
2. **Remove by identity when the key search misses.** `SortedList.delete` could fall back
   to a linear scan when `_getKey(value)` is negative, which is the only case that can
   arise here.
3. **Have `DecorationService` hold its own index from decoration to list position**, so a
   removal never depends on a key that the value itself is free to change.

The first is the smallest and closes the ordinary case. The second closes it whatever else
disposes a marker. The third also closes the related hazard the docblock names, which is
that a list keyed on a mutable field is one field change away from being unsorted.
