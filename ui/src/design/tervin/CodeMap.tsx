/**
 * The Graph surface's Code view (spec 053 T009): the sources the project's root has, each
 * saying what pressing it does; once one is read, what it is, when it was read and what it
 * cannot tell; and the map, on the same `Graph` the agents are drawn on, in its code view.
 *
 * JSX and nothing else. `useCodeMap()` decides every word but the two empty sentences,
 * which stay literal here because `components/empty.dom.test.tsx` reads them out of the
 * markup.
 *
 * **A way into a package** (T011): pressing a node lists its directory, one level, and the
 * trail above the map says where the reader is and goes back up.
 *
 * **One source at a time** (D10). The rows above the map are the switch between sources
 * already read as well as the offer of the rest: a read source's row shows it again and
 * reads nothing, and two maps are never drawn as one.
 */

import { Button } from "@/components/ui/button";
import type { useCodeMap } from "@/surfaces/graph/useCodeMap";
import { Graph } from "./Graph";

export function CodeMap({ view }: { view: ReturnType<typeof useCodeMap> }) {
  return (
    <>
      <section
        data-testid="code-offer"
        aria-label={view.sourcesLabel}
        className="flex flex-none flex-col gap-2 border-b px-5 py-3"
      >
        {view.listing && <p className="m-0 text-sm text-muted-foreground">{view.listing}</p>}
        {view.offers.map((offer) => (
          <div key={offer.source} data-testid="code-source" className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
            {offer.press && (
              <Button variant="outline" size="sm" onClick={offer.onPress}>
                {offer.press}
              </Button>
            )}
            <span className="min-w-0 text-muted-foreground">{offer.says}</span>
          </div>
        ))}
      </section>

      {view.header && (
        <section data-testid="code-header" className="flex flex-none flex-col gap-1 border-b px-5 py-3 text-sm">
          <h2 className="m-0 text-sm font-semibold">{view.header.title}</h2>
          <p className="m-0 text-muted-foreground">{view.header.cannotTell}</p>
          {view.header.lines.map((line) => (
            <p key={line} className="m-0 text-muted-foreground">
              {line}
            </p>
          ))}
        </section>
      )}

      {view.trail && (
        <nav
          data-testid="code-trail"
          aria-label={view.trailLabel}
          className="flex flex-none items-center gap-3 border-b px-5 py-2 text-sm"
        >
          <Button variant="ghost" size="sm" onClick={view.onUp}>
            {view.up}
          </Button>
          <span className="min-w-0">{view.trail}</span>
        </nav>
      )}
      {view.levelSays && <p className="m-0 flex-none px-5 py-2 text-sm text-muted-foreground">{view.levelSays}</p>}
      {view.levelOthers && (
        <p data-testid="code-level-others" className="m-0 flex-none px-5 py-2 text-sm text-muted-foreground">
          {view.levelOthers}
        </p>
      )}

      {view.drawn ? (
        view.levelBlank ? (
          // Holds the track at the surface's foot while a level has nothing to draw.
          <div className="min-h-0 flex-1" />
        ) : (
          <Graph view="code" nodes={view.nodes} edges={view.edges} clusters={[]} onNodeClick={view.onNodeClick} />
        )
      ) : view.noSource ? (
        <div data-slot="empty" data-testid="code-no-source" className="flex-1 p-5 text-sm text-muted-foreground">
          No Cargo.toml, package.json, pnpm-workspace.yaml or graphify-out/graph.json at this
          project's root. Those are the files a map is read from, and Tervin parses no source
          code itself, so without one there is nothing to draw.
        </div>
      ) : (
        <div data-slot="empty" data-testid="code-unread" className="flex-1 p-5 text-sm text-muted-foreground">
          No map read yet. Nothing has been read or run: each source above says what pressing
          it does.
        </div>
      )}
    </>
  );
}
