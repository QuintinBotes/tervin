/**
 * A Mermaid diagram from a document, drawn to text that is an SVG (#1014).
 *
 * The library is fetched by the `import()` below, so a launch and a document without a diagram never
 * load it. It draws without a page: nothing of the file's enters this window's document, and the
 * caller shows what comes back in an `<img>`, where no script runs, nothing is fetched and no link
 * can be followed. `stricter` takes out links and remote pictures before that as well.
 */

/** Diagram colours in the order Mermaid numbers them. */
const SERIES = ["--primary", "--success", "--path", "--muted-foreground", "--activity"];

export interface Diagram {
  svg: string;
  width: number;
  height: number;
}

export async function drawDiagram(text: string): Promise<Diagram> {
  const { default: mermaid } = await import("mermaid");
  const { svg, width, height } = await mermaid.render("diagram", text, {
    config: {
      startOnLoad: false,
      securityLevel: "stricter",
      // Literal colours: an SVG in an `<img>` cannot see this page's.
      output: { cssVariables: false },
      theme: "base",
      themeVariables: colours(),
      // The system's, because the page's own fonts are not there in an `<img>` either.
      fontFamily: "system-ui, sans-serif",
      // What a file may not choose, beside the library's own list.
      secure: ["theme", "themeVariables", "themeCSS", "fontFamily"],
    },
  });
  return { svg, width, height };
}

/** Mermaid's theme from this window's tokens, as they are now. */
function colours(): Record<string, unknown> {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const [ground, ink, card, box, line, fault] = [
    "--popover",
    "--foreground",
    "--card",
    "--secondary",
    "--muted-foreground",
    "--destructive",
  ].map(token);
  const series = SERIES.map(token);
  const all: Record<string, string | undefined> = {
    background: ground,
    textColor: ink,
    lineColor: line,
    gridColor: line,
    primaryColor: box,
    secondaryColor: card,
    tertiaryColor: card,
    noteBkgColor: card,
    noteTextColor: ink,
    noteBorderColor: line,
    rowOdd: ground,
    rowEven: card,
    pieStrokeColor: line,
    pieOuterStrokeColor: line,
    pieSectionTextColor: ground,
    doneTaskBkgColor: card,
    doneTaskBorderColor: line,
    critBkgColor: card,
    critBorderColor: fault,
    taskTextColor: ink,
    taskTextDarkColor: ink,
  };
  for (const kind of ["primary", "secondary", "tertiary"]) {
    all[`${kind}TextColor`] = ink;
    all[`${kind}BorderColor`] = line;
  }
  for (let i = 0; i < 12; i++) {
    const colour = series[i % series.length];
    Object.assign(all, {
      [`cScale${i}`]: box,
      [`cScaleLabel${i}`]: ink,
      [`cScalePeer${i}`]: line,
      [`cScaleInv${i}`]: line,
      [`pie${i + 1}`]: colour,
      [`git${i}`]: colour,
      [`gitInv${i}`]: ground,
      [`gitBranchLabel${i}`]: ground,
    });
  }
  // A token that is not there (jsdom without `theme.css`) is left to Mermaid.
  const known = Object.entries(all).filter(([, value]) => value);
  return {
    ...Object.fromEntries(known),
    darkMode: document.documentElement.classList.contains("dark"),
    pieOpacity: "1",
    ...(series[0] ? { xyChart: { plotColorPalette: series.join(",") } } : {}),
  };
}
