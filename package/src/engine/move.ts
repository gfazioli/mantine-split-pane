import {
  getExpandSize,
  getKeyboardDelta,
  resolveCollapse,
  type PaneCollapse,
  keyCollapses,
  shouldCollapse,
} from '../Resizer/collapse';
import {
  calculateSnappedPaneSizes,
  getBeforeRange,
  type NormalizeSnapPointsResult,
  type SnapReference,
} from '../Resizer/snap';

/** A pane's limits in pixels, as a custom `redistribute` function receives them */
export interface SplitRedistributePane {
  /** Minimum size, `0` when the pane has none */
  min: number;

  /** Maximum size, `Infinity` when the pane has none */
  max: number;

  /** `true` while the pane is collapsed */
  collapsed: boolean;
}

/** What a custom `redistribute` function receives */
export interface SplitRedistributeContext {
  /** The size of every pane in pixels, in order: at the start of the drag, or before the key */
  sizes: number[];

  /** The limits of every pane, in the same order */
  panes: SplitRedistributePane[];

  /** The resizer that moves: it sits between the panes `resizerIndex` and `resizerIndex + 1` */
  resizerIndex: number;

  /** Pixels the resizer is asked to move by, positive towards the last pane */
  delta: number;
}

/** Returns the new size of every pane in pixels, in order; they should add up to the same total */
export type SplitRedistributeFn = (context: SplitRedistributeContext) => number[];

export type SplitRedistribute = 'none' | 'nearest' | 'equal' | SplitRedistributeFn;

/** A pane's size and settings along the split axis, in pixels */
export interface MovePane {
  size: number;
  min?: number;
  max?: number;
  collapse?: PaneCollapse;
}

export interface MoveInput {
  /** Every pane the move can touch, in order */
  panes: MovePane[];

  /** The resizer sits between the panes `index` and `index + 1` */
  index: number;

  /** Pixels to move the resizer by, positive towards the last pane */
  delta: number;

  redistribute: SplitRedistribute;

  /** An arrow key: it jumps over a collapsible pane's dead zone, to open it or to collapse it */
  keyboard?: boolean;

  snap: NormalizeSnapPointsResult;
  snapFrom?: SnapReference;
}

export interface MoveResult {
  /** The next size of every pane */
  sizes: number[];

  /** The index of the pane the move leaves collapsed by its threshold */
  collapsedIndex?: number;

  snappedPoint: number | null;
}

const EPSILON = 0.001;

function isCollapsed(pane: MovePane) {
  return !!pane.collapse?.collapsed;
}

/**
 * The smallest size a pane gives space down to; one already below its minimum gives none. An open
 * collapsible pane stops where a smaller size would collapse it.
 */
function getFloor({ size, min = 0, collapse }: MovePane) {
  if (collapse?.collapsed) {
    return size;
  }

  return Math.min(size, Math.max(0, min, collapse ? getExpandSize(collapse) : 0));
}

/** Takes `wanted` pixels from the donors in order, each down to its floor */
function takeNearest(sizes: number[], floors: number[], donors: number[], wanted: number) {
  let left = wanted;
  donors.forEach((donor) => {
    const take = Math.min(sizes[donor] - floors[donor], left);
    sizes[donor] -= take;
    left -= take;
  });
  return wanted - left;
}

/** Takes `wanted` pixels in equal shares; what a donor at its floor cannot give, the others do */
function takeEqual(sizes: number[], floors: number[], donors: number[], wanted: number) {
  let left = wanted;
  let active = donors.filter((donor) => sizes[donor] > floors[donor]);

  while (left > EPSILON && active.length > 0) {
    const share = left / active.length;
    active.forEach((donor) => {
      const take = Math.min(sizes[donor] - floors[donor], share);
      sizes[donor] -= take;
      left -= take;
    });
    active = active.filter((donor) => sizes[donor] - floors[donor] > EPSILON);
  }

  return wanted - left;
}

interface Distribution {
  sizes: number[];
  collapsedIndex?: number;
}

/**
 * Grows the pane the resizer moves away from, with space from the panes on the other side. The
 * pane next to the resizer can collapse; the ones past it only give down to their minimum.
 */
function distribute(
  panes: MovePane[],
  index: number,
  delta: number,
  strategy: 'nearest' | 'equal',
  allowCollapse: boolean
): Distribution {
  const unchanged = panes.map((pane) => pane.size);

  if (delta === 0) {
    return { sizes: unchanged };
  }

  const grower = delta > 0 ? index : index + 1;
  const donors =
    delta > 0
      ? panes.map((_, i) => i).slice(index + 1)
      : panes
          .map((_, i) => i)
          .slice(0, index + 1)
          .reverse();
  const growing = panes[grower];
  const opens = isCollapsed(growing);
  const amount = Math.abs(delta);

  // A collapsed pane stays collapsed until it is moved past the size at which it opens
  if (
    opens &&
    (!allowCollapse || shouldCollapse(growing.collapse!, growing.size + amount, false))
  ) {
    return { sizes: unchanged, collapsedIndex: allowCollapse ? grower : undefined };
  }

  const wanted = Math.min(amount, Math.max(0, (growing.max ?? Infinity) - growing.size));
  const take = strategy === 'nearest' ? takeNearest : takeEqual;
  const floors = panes.map(getFloor);

  const neighbour = donors[0];
  const collapse = panes[neighbour].collapse;

  if (allowCollapse && collapse && !collapse.collapsed) {
    const sizes = [...unchanged];
    const openFloors = [...floors];
    openFloors[neighbour] = Math.min(panes[neighbour].size, collapse.collapsedSize);
    sizes[grower] += take(sizes, openFloors, donors, wanted);

    if (shouldCollapse(collapse, sizes[neighbour], sizes[neighbour] < unchanged[neighbour])) {
      // The grower takes all the freed space, past its own max as well
      sizes[grower] += sizes[neighbour] - openFloors[neighbour];
      sizes[neighbour] = openFloors[neighbour];
      return { sizes, collapsedIndex: neighbour };
    }
  }

  const sizes = [...unchanged];
  sizes[grower] += take(sizes, floors, donors, wanted);

  // Not enough room to open it
  if (opens && sizes[grower] < getExpandSize(growing.collapse!) - EPSILON) {
    return { sizes: unchanged, collapsedIndex: grower };
  }

  return { sizes };
}

/** Moves the two panes around the resizer only: the behaviour without `redistribute` */
function moveAdjacent({ panes, index, delta, snap, snapFrom }: MoveInput): MoveResult {
  const before = panes[index];
  const after = panes[index + 1];
  const replace = (beforeSize: number, afterSize: number) =>
    panes.map((pane, i) => {
      if (i === index) return beforeSize;
      return i === index + 1 ? afterSize : pane.size;
    });

  const collapse = resolveCollapse({
    beforeSize: before.size,
    afterSize: after.size,
    delta,
    before: before.collapse,
    after: after.collapse,
  });

  if (collapse) {
    return {
      sizes: replace(collapse.beforeSize, collapse.afterSize),
      collapsedIndex: collapse.side === 'before' ? index : index + 1,
      snappedPoint: null,
    };
  }

  const next = calculateSnappedPaneSizes({
    beforeSize: before.size,
    afterSize: after.size,
    delta,
    minBeforeSize: before.min,
    maxBeforeSize: before.max,
    minAfterSize: after.min,
    maxAfterSize: after.max,
    snapPoints: snap.snapPoints,
    snapTolerance: snap.snapTolerance,
    snapFrom,
  });

  return { sizes: replace(next.beforeSize, next.afterSize), snappedPoint: next.snappedPoint };
}

/** Moves the resizer with a strategy, then settles the two panes around it on a snap point */
function moveWithStrategy(
  { panes, index, delta, snap, snapFrom = 'before' }: MoveInput,
  strategy: 'nearest' | 'equal'
): MoveResult {
  const moved = distribute(panes, index, delta, strategy, true);

  if (moved.collapsedIndex !== undefined || snap.snapPoints.length === 0) {
    return { ...moved, snappedPoint: null };
  }

  // A collapsed pane next to the resizer does not move to reach a point
  const limits = (i: number) =>
    isCollapsed(panes[i]) && moved.sizes[i] === panes[i].size
      ? { min: moved.sizes[i], max: moved.sizes[i] }
      : { min: panes[i].min, max: panes[i].max };
  const before = limits(index);
  const after = limits(index + 1);
  const pair = calculateSnappedPaneSizes({
    beforeSize: moved.sizes[index],
    afterSize: moved.sizes[index + 1],
    delta: 0,
    minBeforeSize: before.min,
    maxBeforeSize: before.max,
    minAfterSize: after.min,
    maxAfterSize: after.max,
    snapPoints: snap.snapPoints,
    snapTolerance: snap.snapTolerance,
    snapFrom,
  });

  // A point in pixels just ahead of the growing pane, when `snapFrom` names that pane: the pane
  // across the resizer may have nothing left to give, so the space comes from the farther ones
  const grower = delta > 0 ? index : index + 1;
  if (snapFrom === (delta > 0 ? 'before' : 'after')) {
    const size = moved.sizes[grower];
    const pairDistance =
      pair.snappedPoint === null ? Infinity : Math.abs(pair.beforeSize - moved.sizes[index]);
    const ahead = snap.snapPoints
      .filter((point) => typeof point === 'number')
      .filter((point) => point > size && point - size <= snap.snapTolerance)
      .sort((a, b) => a - b)[0];

    if (ahead !== undefined && ahead - size < pairDistance) {
      const pulled = distribute(
        panes,
        index,
        Math.sign(delta) * (ahead - panes[grower].size),
        strategy,
        true
      );
      if (pulled.collapsedIndex === undefined && Math.abs(pulled.sizes[grower] - ahead) < EPSILON) {
        return { sizes: pulled.sizes, snappedPoint: ahead };
      }
    }
  }

  if (pair.snappedPoint === null) {
    return { ...moved, snappedPoint: null };
  }

  const sizes = [...moved.sizes];
  sizes[index] = pair.beforeSize;
  sizes[index + 1] = pair.afterSize;
  return { sizes, snappedPoint: pair.snappedPoint };
}

/** Asks a custom function for the sizes; an answer that is not one size per pane is ignored */
function moveWithFunction(
  { panes, index, delta }: Pick<MoveInput, 'panes' | 'index' | 'delta'>,
  redistribute: SplitRedistributeFn
): MoveResult {
  const current = panes.map((pane) => pane.size);
  const next = redistribute({
    sizes: [...current],
    panes: panes.map((pane) => ({
      min: Math.max(0, pane.min ?? 0),
      max: pane.max ?? Infinity,
      collapsed: isCollapsed(pane),
    })),
    resizerIndex: index,
    delta,
  });
  const valid =
    Array.isArray(next) &&
    next.length === panes.length &&
    next.every((size) => Number.isFinite(size));

  return { sizes: valid ? next.map((size) => Math.max(0, size)) : current, snappedPoint: null };
}

/**
 * The sizes the panes take when a resizer moves by `delta`, enforcing their min and max, the snap
 * points and the collapse thresholds.
 */
export function resolveMove(input: MoveInput): MoveResult {
  const { panes, index, delta, redistribute, keyboard } = input;

  if (typeof redistribute === 'function') {
    return moveWithFunction(input, redistribute);
  }

  const before = panes[index];
  const after = panes[index + 1];
  const nextDelta = keyboard
    ? getKeyboardDelta({
        beforeSize: before.size,
        afterSize: after.size,
        delta,
        before: before.collapse,
        after: after.collapse,
        beforeMin: before.min,
        afterMin: after.min,
      })
    : delta;
  const next = { ...input, delta: nextDelta };

  // A key that collapses the pane next to the resizer moves those two panes only
  const shrinking = delta < 0 ? before : after;
  const collapsesNeighbour =
    keyboard && keyCollapses(shrinking.collapse, shrinking.size, shrinking.min);

  const resolve = (from: MoveInput) =>
    redistribute === 'none' || collapsesNeighbour
      ? moveAdjacent(from)
      : moveWithStrategy(from, redistribute);
  const result = resolve(next);

  // A key gets away from the point the resizer is on, or it would stay there for good whenever the
  // step is shorter than the tolerance. A point that holds a collapsed pane closed keeps it.
  const advances = ({ sizes }: MoveResult) =>
    (sizes[index] - before.size) * Math.sign(delta) > EPSILON;
  const held = isCollapsed(before) || isCollapsed(after);
  if (keyboard && !held && result.snappedPoint !== null && !advances(result)) {
    const free = resolve({ ...next, snap: { ...next.snap, snapPoints: [] } });
    return advances(free) ? free : result;
  }

  return result;
}

/**
 * The sizes the panes take with the resizer moved as far as it goes towards the first pane (`min`)
 * or the last (`max`) without collapsing or opening a pane. A collapsed pane does not move.
 */
export function resolveLimit(
  { panes, index, redistribute }: Pick<MoveInput, 'panes' | 'index' | 'redistribute'>,
  limit: 'min' | 'max'
): number[] {
  const current = panes.map((pane) => pane.size);
  const before = panes[index];
  const after = panes[index + 1];

  if (redistribute === 'nearest' || redistribute === 'equal') {
    const total = current.reduce((sum, size) => sum + size, 0);
    return distribute(panes, index, limit === 'max' ? total : -total, redistribute, false).sizes;
  }

  if (typeof redistribute === 'function') {
    const reach = getReach({ panes, index, redistribute });
    const delta = reach[limit] - before.size;
    return delta === 0 ? current : moveWithFunction({ panes, index, delta }, redistribute).sizes;
  }

  if (isCollapsed(before) || isCollapsed(after)) {
    return current;
  }

  const totalSize = before.size + after.size;
  const range = getBeforeRange({
    totalSize,
    minBeforeSize: before.collapse ? getFloor(before) : before.min,
    maxBeforeSize: before.max,
    minAfterSize: after.collapse ? getFloor(after) : after.min,
    maxAfterSize: after.max,
  });

  if (range.min > range.max) {
    return current;
  }

  current[index] = range[limit];
  current[index + 1] = totalSize - range[limit];
  return current;
}

/**
 * The sizes the pane before the resizer can reach without collapsing or opening a pane, its
 * current size included, as Mantine's Splitter reports them. A custom function decides for itself:
 * its range is the pane's own min and max.
 */
export function getReach(input: Pick<MoveInput, 'panes' | 'index' | 'redistribute'>): {
  min: number;
  max: number;
} {
  const { panes, index, redistribute } = input;
  const { size, min, max } = panes[index];

  if (typeof redistribute === 'function') {
    const room = panes.slice(index).reduce((sum, pane) => sum + pane.size, 0);
    return { min: Math.min(min ?? 0, size), max: Math.max(Math.min(max ?? room, room), size) };
  }

  return {
    min: Math.min(resolveLimit(input, 'min')[index], size),
    max: Math.max(resolveLimit(input, 'max')[index], size),
  };
}
