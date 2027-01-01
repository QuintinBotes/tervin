/**
 * What a pane has parsed of the output it was sent, told to the host (#1073).
 *
 * The host has a program wait while too much of its output is not parsed yet
 * (`tervin-app/src/output_flow.rs`), because xterm throws away what comes past 50 MB.
 */

/** How much is parsed between two reports: some fifty a second at the most xterm manages. The host
 * lets a program go on with 4 MiB left, so what is not reported yet never keeps it waiting. */
export const REPORT_BYTES = 1024 * 1024;

/** Count one channel's output. `report` takes the bytes parsed in all, so any report makes up for
 * the ones that were lost. */
export function outputRead(report: (total: number) => Promise<unknown>) {
  let parsed = 0;
  let said = 0;

  /** Also what the host asks for while a program waits, every five seconds. */
  const say = () => {
    said = parsed;
    // A lost one is made up for by the next.
    report(parsed).catch(() => {});
  };

  return {
    say,
    parse(bytes: number) {
      parsed += bytes;
      if (parsed - said >= REPORT_BYTES) say();
    },
  };
}
