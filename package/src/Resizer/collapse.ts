/**
 * Pixels a collapsed pane must be pulled past its collapsed size before a drag expands it: without
 * this band, a pane with no threshold above its collapsed size would reopen on pointer jitter.
 */
export const COLLAPSE_HYSTERESIS = 4;

/** A collapsible pane's collapse settings, in pixels along the split axis */
export interface PaneCollapse {
  /** The pane is collapsed now */
  collapsed: boolean;

  /** Size below which the pane collapses */
  threshold: number;

  /** Size of the collapsed pane */
  collapsedSize: number;
}

export interface ResolveCollapseInput {
  beforeSize: number;
  afterSize: number;
  delta: number;
  /** Collapse settings of the pane before the resizer, `undefined` when it is not collapsible */
  before?: PaneCollapse;
  /** Collapse settings of the pane after the resizer, `undefined` when it is not collapsible */
  after?: PaneCollapse;
}

export interface ResolveCollapseResult {
  /** The pane that ends up collapsed */
  side: 'before' | 'after';
  beforeSize: number;
  afterSize: number;
}

/** Smallest size at which a collapsed pane opens again */
export function getExpandSize(pane: PaneCollapse) {
  return Math.max(pane.threshold, pane.collapsedSize + COLLAPSE_HYSTERESIS);
}

function shouldCollapse(pane: PaneCollapse, rawSize: number) {
  if (rawSize < pane.threshold || rawSize <= pane.collapsedSize) {
    return true;
  }

  return pane.collapsed && rawSize < getExpandSize(pane);
}

/**
 * Decides whether moving the resizer by `delta` collapses one of its panes. The decision follows
 * the pointer, not the direction: a pane is collapsed while the size it would take is below its
 * threshold, and opens again once it is past it. The neighbour takes all the freed space, as in
 * Mantine's Splitter, so the collapse bypasses both panes' min and max.
 *
 * @returns the sizes of the collapsed layout, or `null` when no pane collapses
 */
export function resolveCollapse({
  beforeSize,
  afterSize,
  delta,
  before,
  after,
}: ResolveCollapseInput): ResolveCollapseResult | null {
  const total = beforeSize + afterSize;

  if (before && shouldCollapse(before, beforeSize + delta)) {
    const size = Math.min(before.collapsedSize, total);
    return { side: 'before', beforeSize: size, afterSize: total - size };
  }

  if (after && shouldCollapse(after, afterSize - delta)) {
    const size = Math.min(after.collapsedSize, total);
    return { side: 'after', beforeSize: total - size, afterSize: size };
  }

  return null;
}

/**
 * A keyboard step is smaller than the gap between a collapsed pane and its threshold, so a key that
 * grows a collapsed pane jumps straight to the size at which it opens.
 */
export function getKeyboardDelta({
  beforeSize,
  afterSize,
  delta,
  before,
  after,
}: ResolveCollapseInput): number {
  if (before?.collapsed && delta > 0) {
    return Math.max(delta, getExpandSize(before) - beforeSize);
  }

  if (after?.collapsed && delta < 0) {
    return Math.min(delta, afterSize - getExpandSize(after));
  }

  return delta;
}

export interface CollapseCandidate {
  /** The pane takes this toggle */
  candidate: boolean;
  collapsed: boolean;
  size: number;
}

/**
 * Picks the pane a toggle acts on when both panes of a resizer take it: the collapsed one when only
 * one is collapsed, else the smaller one, the pane before the resizer on a tie (Mantine's Splitter
 * makes the same choice for Enter).
 */
export function pickCollapseSide(
  before: CollapseCandidate,
  after: CollapseCandidate
): 'before' | 'after' | null {
  if (before.candidate && after.candidate) {
    if (before.collapsed !== after.collapsed) {
      return before.collapsed ? 'before' : 'after';
    }

    return before.size <= after.size ? 'before' : 'after';
  }

  if (before.candidate) {
    return 'before';
  }

  return after.candidate ? 'after' : null;
}
