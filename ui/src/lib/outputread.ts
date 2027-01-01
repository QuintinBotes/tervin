/**
 * What a pane has parsed of the output it was sent, told to the host (#1073).
 *
 * The host has a program wait while too much of its output is not parsed yet
 * (`tervin-app/src/output_flow.rs`), because xterm throws away what comes past 50 MB.
 */

/** How much is parsed between two reports: some fifty a second at the most xterm manages. The host
 * lets a program go on with 4 MiB left, so what is not reported yet never keeps it waiting. */
export const REPORT_BYTES = 1024 * 1024;

/**
 * How long after its last report a pane that is behind says again where it is, when output arrives.
 * A third of the host's 15-second lease. On arrival and not on a timer: WebKit slows a hidden
 * page's timers, which xterm parses on, and does not hold back what the host sends it.
 */
const QUIET_MS = 5_000;

/** Count one channel's output. `report` takes the bytes parsed in all, so any report makes up for
 * the ones that were lost. */
export function outputRead(report: (total: number) => Promise<unknown>) {
  let arrived = 0;
  let parsed = 0;
  let said = 0;
  let heard = 0;
  let saidAt = performance.now();

  const say = () => {
    const total = parsed;
    said = total;
    saidAt = performance.now();
    report(total).then(
      () => {
        heard = Math.max(heard, total);
      },
      () => {
        // Said again with the next bytes, parsed or arriving.
        said = heard;
      },
    );
  };

  return {
    arrive(bytes: number) {
      arrived += bytes;
      if (arrived - heard >= REPORT_BYTES && performance.now() - saidAt >= QUIET_MS) say();
    },
    parse(bytes: number) {
      parsed += bytes;
      if (parsed - said >= REPORT_BYTES) say();
    },
  };
}
