/**
 * The columns of a grid that fit in a window of `width` starting at `offset`.
 *
 * Added on the review-voice-action-smoke-test branch only, as a change for the
 * Review Voice action to review. It is not meant to be merged.
 */
export function visibleColumns(total: number, offset: number, width: number): number[] {
  const columns: number[] = [];
  for (let index = offset; index <= offset + width; index += 1) {
    if (index < total) columns.push(index);
  }
  return columns;
}
