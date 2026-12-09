// Layout helpers kept free of React so they can be unit-tested.

/** How many columns for n icons so that every cell is filled: one row if it fits, else the widest even split. */
export function iconColumns(n, maxCols) {
  if (n <= maxCols) return n;
  for (let c = maxCols; c >= 3; c -= 1) if (n % c === 0) return c;
  return maxCols;       // no even split: shrink to one row instead (the caller then reduces the size)
}
