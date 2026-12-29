import {
  getPaneInternals,
  type SplitPaneCollapseSettings,
  type SplitPaneSnapshot,
} from '../Pane/pane-internals';
import type { SPLIT_PANE_SIZE, SplitPaneHandlers } from '../Pane/SplitPane';
import type { SplitResizerOrientationValue } from '../Resizer/SplitResizer';
import type { MovePane, SplitRedistribute } from './move';
import {
  collapsesAt,
  getLayoutSize,
  isPercentageValue,
  type PaneSize,
  type SplitAxis,
} from './pane-controller';

/** A mounted pane read at one moment: its size and limits in pixels along the split axis */
export interface PaneState extends MovePane {
  handle: SplitPaneHandlers;
  element: HTMLDivElement;
  /** The pane's measured box, `size` included */
  box: SPLIT_PANE_SIZE;
  /** The collapse settings, `undefined` when the pane is not collapsible */
  collapse: SplitPaneCollapseSettings | undefined;
}

export interface SplitEngineOptions {
  orientation: SplitResizerOrientationValue;

  /** How a resizer borrows space from the panes past its neighbour, `'none'` by default */
  redistribute?: SplitRedistribute;

  /** The split's panes in order, `null` for one that is not mounted */
  getPanes: () => Array<SplitPaneHandlers | null | undefined>;

  /** Controlled sizes, one per pane in order */
  sizes?: PaneSize[];

  onSizesChange?: (sizes: number[]) => void;
  onSizesChanging?: (sizes: number[]) => void;

  /** Renders the split again after a change to a controlled one, to settle it on its `sizes` */
  onSettle?: () => void;

  /** Hears every change of the sizes, once it ends */
  onChanged?: () => void;
}

/** Imperative handlers for the whole split, received by `splitRef` */
export interface SplitHandlers {
  /** The size of every pane in pixels along the split axis, in order */
  getSizes: () => number[];

  /**
   * Gives the panes new sizes, in order: numbers in pixels or strings with a CSS unit, within each
   * pane's min and max. A pane without an entry (or with `undefined`) keeps its size.
   */
  setSizes: (sizes: Array<number | string | undefined>) => void;

  /** Resets every pane to its initial size, as a double-click on each resizer does */
  resetAll: () => void;

  /** Collapses the pane at `index`, when it is `collapsible` */
  collapse: (index: number) => void;

  /** Expands the pane at `index` back to the size it had before collapsing */
  expand: (index: number) => void;

  /** Collapses the pane at `index` when it is expanded, expands it when it is collapsed */
  toggleCollapse: (index: number) => void;
}

/** What the engine asks of each resizer */
export interface SplitEngineResizer {
  /** Writes the `aria-value*` and `aria-controls` attributes for the panes' current sizes */
  syncAria: (panes: PaneState[]) => void;
}

/** What the panes and the resizers of one split share */
export interface SplitEngine {
  /** The element that lays the panes out; a ref callback */
  setContainer: (element: HTMLElement | null) => void;

  /** Hands the engine a render's settings, once React commits them */
  commit: (options: SplitEngineOptions) => void;

  /**
   * `true` when the panes run right to left: a vertical split whose container has the computed
   * direction `rtl`, whether it comes from Mantine's `DirectionProvider` (which sets `dir` on the
   * document) or from a `dir` attribute anywhere above
   */
  isReversed: () => boolean;

  getRedistribute: () => SplitRedistribute;

  /** The mounted panes, in order */
  readPanes: () => PaneState[];

  /** Adds a resizer; returns the function that removes it */
  addResizer: (resizer: SplitEngineResizer) => () => void;

  /**
   * Brings every resizer's value attributes up to date. The resizers write them to the DOM
   * themselves, like the panes' sizes, so a resize needs no render. Runs after a commit and at the
   * end of a resize, never while the pointer moves.
   */
  syncAria: () => void;

  /**
   * Opens a change of the panes' sizes. `endChange` closes it and reports the new sizes once,
   * whatever happened in between: a change inside another one (a pane collapsed from `onResizing`)
   * belongs to it.
   */
  beginChange: () => void;

  /** @param cancelled - the split is going away: nothing is reported */
  endChange: (cancelled?: boolean) => void;

  /** Whether a change is open: the panes are moving, and their final sizes are still to come */
  isChanging: () => boolean;

  /**
   * Writes the panes in one step. When that moves the container too (rows with no height are as
   * tall as their panes), their shares are taken again of what it has become: following it with the
   * old ones would make it grow without end.
   */
  writePanes: (write: () => void) => void;

  /**
   * Scales a controlled split to a container that grew during a drag (a scrollbar that goes away),
   * before anyone hears of the new sizes. Space that was empty before the drag stays empty.
   */
  fillAfterDrag: (dragged: Array<SplitPaneHandlers | null | undefined>) => void;

  /** Runs `change` between `beginChange` and `endChange` */
  change: (change: () => void) => void;

  /** Reports the sizes of a drag in progress to `onSizesChanging` */
  reportChanging: () => void;

  /**
   * Lays the panes out at the controlled `sizes` when those or the panes have changed, or back as
   * they were before a change the parent refused. Runs after every commit.
   */
  applyControlledSizes: () => void;

  /** The size a pane had in the first controlled `sizes` for these panes, where a reset goes */
  getFirstSize: (handle: SplitPaneHandlers) => ControlledSize | undefined;

  /** Whether the parent holds the sizes */
  isControlled: () => boolean;

  /**
   * What the panes' shares are taken of, `0` when the container is hidden: all of it (`size` when
   * the caller has measured it), or in a controlled split what the resizers, the gaps, the padding
   * and the collapsed panes leave, so percentages that add up to 100 fill it exactly
   */
  getSpace: (size?: number) => number;

  /** The controlled size of a pane, `undefined` when it has none */
  getControlledSize: (handle: SplitPaneHandlers) => ControlledSize | undefined;

  /** What `splitRef` receives: one object for the engine's lifetime */
  handlers: SplitHandlers;
}

/** A size the parent holds */
interface ControlledSize {
  size: PaneSize;
  /** In pixels, `undefined` when it cannot be told: a percentage of a hidden container */
  target: number | undefined;
}

/** The panes at the start of a change */
interface Change {
  sizes: number[];
  controlled: string | undefined;
  /** The panes before it, for a controlled split: only that one can refuse the change */
  panes: Snapshots;
  /** The space they left empty */
  empty: number;
}

/** The panes as they were, in order, `undefined` for one that was not mounted */
type Snapshots = Array<SplitPaneSnapshot | undefined>;

function differ(a: number[], b: number[]) {
  return a.length !== b.length || a.some((size, index) => Math.abs(size - b[index]) > 0.01);
}

export function getSplitAxis(orientation: SplitResizerOrientationValue): SplitAxis {
  return orientation === 'vertical' ? 'width' : 'height';
}

/** The room the container leaves inside its padding and border */
function getInnerSize(element: Element, axis: SplitAxis, size: number) {
  const style = window.getComputedStyle(element);
  const edges = axis === 'width' ? ['left', 'right'] : ['top', 'bottom'];
  const read = (property: string) => parseFloat(style.getPropertyValue(property)) || 0;
  return edges.reduce(
    (inner, edge) => inner - read(`padding-${edge}`) - read(`border-${edge}-width`),
    size
  );
}

function isInFlow(element: Element) {
  const { display, position } = window.getComputedStyle(element);
  return display !== 'none' && position !== 'absolute' && position !== 'fixed';
}

/** The space an element takes in its flex container, margins included */
function getOuterSize(element: Element, axis: SplitAxis) {
  const style = window.getComputedStyle(element);
  const [start, end] =
    axis === 'width'
      ? [style.marginLeft, style.marginRight]
      : [style.marginTop, style.marginBottom];
  return getLayoutSize(element, axis) + (parseFloat(start) || 0) + (parseFloat(end) || 0);
}

/** Reads a pane along `axis`, `null` when it is not mounted */
export function readPane(
  handle: SplitPaneHandlers | null | undefined,
  axis: SplitAxis
): PaneState | null {
  const element = handle?.splitPane;

  if (!handle || !element) {
    return null;
  }

  const width = getLayoutSize(element, 'width');
  const height = getLayoutSize(element, 'height');
  const box = { width, height };

  return {
    handle,
    element,
    box,
    size: box[axis],
    min: axis === 'width' ? handle.getMinWidth?.() : handle.getMinHeight?.(),
    max: axis === 'width' ? handle.getMaxWidth?.() : handle.getMaxHeight?.(),
    collapse: getPaneInternals(handle)?.getCollapse(axis),
  };
}

/** A layout `onSizesChange` reported, and the panes as they were */
interface ReportedLayout {
  sizes: number[];
  panes: Snapshots;
}

/** How many reported layouts an engine recognises: a long undo history, arrow keys included */
const REPORTED_LAYOUTS = 1000;

export function createSplitEngine(initialOptions: SplitEngineOptions): SplitEngine {
  let options = initialOptions;
  let container: HTMLElement | null = null;
  const resizers = new Set<SplitEngineResizer>();

  // The change in progress, and how many are open inside it
  let change: Change | null = null;
  let depth = 0;
  // A change to a controlled split that React has not settled yet
  let unsettled: Change | null = null;
  let lastReported: number[] = [];
  // The latest layouts `onSizesChange` reported: when one comes back as `sizes`, at once, later or
  // from an undo, the panes are brought back as they were, not worked out again from its numbers
  let reported: ReportedLayout[] = [];
  // The first controlled sizes for as many panes as there are now
  let first: SplitEngineOptions['sizes'];
  // The controlled sizes the panes were last laid out at, and those panes in order
  let applied: {
    key: string;
    panes: Array<SplitPaneHandlers | null | undefined>;
    /** What their shares were taken of */
    space: number;
  } | null = null;

  const readPanes = () => {
    const axis = getSplitAxis(options.orientation);
    return options
      .getPanes()
      .map((handle) => readPane(handle, axis))
      .filter((pane) => pane !== null);
  };

  /** By position: a pane that is not mounted counts as `0`, so the others keep their index */
  const getSizes = () => {
    const axis = getSplitAxis(options.orientation);
    return options
      .getPanes()
      .map((handle) => (handle?.splitPane ? getLayoutSize(handle.splitPane, axis) : 0));
  };

  const getControlledKey = () =>
    options.sizes && JSON.stringify([options.orientation, options.sizes]);

  const getInternals = () => options.getPanes().map(getPaneInternals);

  const getContainerSize = () =>
    container ? getLayoutSize(container, getSplitAxis(options.orientation)) : 0;

  /** @param sizes - the layout the panes are about to take, when it is not the one they have */
  const getSpace = (size = getContainerSize(), sizes?: Array<PaneSize | undefined>) => {
    if (!options.sizes || !container || size === 0) {
      return size;
    }

    const axis = getSplitAxis(options.orientation);
    const elements = options.getPanes().map((handle) => handle?.splitPane ?? null);
    const children = [...container.children].filter(isInFlow);
    const gap = parseFloat(
      window.getComputedStyle(container)[axis === 'width' ? 'columnGap' : 'rowGap']
    );
    const free = children
      .filter((child) => !elements.some((element) => child.contains(element)))
      .reduce(
        (rest, child) => rest - getOuterSize(child, axis),
        getInnerSize(container, axis, size) - (gap || 0) * Math.max(0, children.length - 1)
      );

    // A collapsed pane keeps its pixels, as a resizer does. One the layout collapses with a
    // percentage does not count: that is a share too, of the same whole as the others.
    const space = getInternals().reduce((rest, pane, index) => {
      const collapse = pane?.getCollapse(axis);
      const size = sizes?.[index];
      const collapsed =
        size === undefined || size === null
          ? collapse?.collapsed
          : !isPercentageValue(size) && collapsesAt(pane?.toPixels(size, free) ?? NaN, collapse);
      return collapse && collapsed && children.some((child) => child.contains(elements[index]))
        ? rest - collapse.collapsedSize
        : rest;
    }, free);
    return Math.max(0, space);
  };

  const capturePanes = (): Snapshots => {
    const space = getSpace();
    return getInternals().map((pane) => pane?.capture(space));
  };

  /** The strip the panes of a controlled split leave at the end of the space they share */
  const getEmpty = () =>
    readPanes().reduce(
      (rest, { size, collapse }) => (collapse?.collapsed ? rest : rest - size),
      getSpace()
    );

  const writePanes = (write: () => void) => {
    const before = getContainerSize();
    write();
    if (Math.abs(getContainerSize() - before) > 0.5) {
      getInternals().forEach((pane) => pane?.keepRatio());
    }
  };

  /** Brings the panes back as they were, scaled if the space they share has changed since */
  const restorePanes = (snapshots: Snapshots) =>
    writePanes(() => {
      const panes = getInternals();
      panes.forEach((pane, index) => snapshots[index] && pane?.restore(snapshots[index]));

      const space = getSpace();
      panes.forEach((pane, index) => {
        const snapshot = snapshots[index];
        if (snapshot && space > 0 && Math.abs(space - snapshot.space) > 1) {
          pane?.follow(space);
        }
      });
    });

  const syncAria = () => {
    // While the panes change their values can wait: the end of the change brings them up to date
    if (resizers.size === 0 || depth > 0) {
      return;
    }

    const panes = readPanes();
    resizers.forEach((resizer) => resizer.syncAria(panes));
  };

  const beginChange = () => {
    depth += 1;

    if (depth === 1) {
      lastReported = getSizes();
      change = {
        sizes: lastReported,
        controlled: getControlledKey(),
        panes: options.sizes ? capturePanes() : [],
        empty: options.sizes ? getEmpty() : 0,
      };
    }
  };

  const endChange = (cancelled = false) => {
    depth = Math.max(0, depth - 1);

    if (depth > 0 || !change) {
      return;
    }

    const start = change;
    change = null;

    if (!cancelled) {
      syncAria();

      const sizes = getSizes();
      if (differ(sizes, start.sizes)) {
        if (options.sizes) {
          getInternals().forEach((pane) => pane?.keepRatio());
          reported = [{ sizes, panes: capturePanes() }, ...reported].slice(0, REPORTED_LAYOUTS);
        }
        options.onSizesChange?.(sizes);
        options.onChanged?.();
      }
    }

    // Like a React input: the parent has had its say, and the next render settles the panes on
    // its `sizes`, whether they are the new ones or still the old ones. Of two changes the parent
    // refuses in one go, the panes go back to before the first.
    if (options.sizes) {
      if (unsettled?.controlled !== start.controlled) {
        unsettled = start;
      }
      options.onSettle?.();
    }
  };

  const runChange = (run: () => void) => {
    beginChange();
    try {
      run();
    } finally {
      endChange();
    }
  };

  /** Measures every pane before it writes any: flexbox moves the others as soon as one changes */
  const applySizes = (sizes: Array<PaneSize | undefined>) => {
    const panes = getInternals();
    const before = getSizes();
    const space = getSpace(undefined, sizes);
    const targets = panes.map((pane, index) => {
      const size = sizes[index];
      return size === undefined || size === null ? undefined : pane?.toPixels(size, space);
    });

    writePanes(() => {
      const kept = panes.filter((pane, index) => {
        const size = sizes[index];
        return (
          size !== undefined &&
          size !== null &&
          pane?.applySize(size, targets[index], before[index]) === false
        );
      });
      // The others share what a pane collapsed by its own percentage has left them
      const axis = getSplitAxis(options.orientation);
      const collapsed = panes.some(
        (pane, index) => isPercentageValue(sizes[index]) && pane?.getCollapse(axis)?.collapsed
      );
      (collapsed ? panes : kept).forEach((pane) => pane?.keepRatio());
    });
  };

  /**
   * The reported layout the controlled sizes stand for, in pixels or as shares of the space, rounded
   * or not: the nearest one less than a pixel away
   */
  const getReportedLayout = () => {
    const { sizes } = options;
    if (!sizes || reported.length === 0) {
      return undefined;
    }

    const panes = options.getPanes();
    const space = getSpace(undefined, sizes);
    const pixels = sizes.map((size, index) =>
      getPaneInternals(panes[index])?.toPixels(size, space)
    );
    let nearest: ReportedLayout | undefined;
    let distance = 1;

    reported.forEach((layout) => {
      if (layout.sizes.length !== sizes.length) {
        return;
      }
      const farthest = Math.max(
        ...layout.sizes.map((size, index) => Math.abs((pixels[index] ?? NaN) - size))
      );
      if (farthest < distance) {
        nearest = layout;
        distance = farthest;
      }
    });

    return nearest;
  };

  const handlers: SplitHandlers = {
    getSizes,

    // The panes that changed hear of it as they do of a drag, and follow the container from there: a
    // percentage does already
    setSizes: (sizes) =>
      runChange(() => {
        const before = readPanes();
        applySizes(sizes);

        const axis = getSplitAxis(options.orientation);
        before.forEach(({ handle, size }) => {
          const pane = readPane(handle, axis);
          if (pane && Math.abs(pane.size - size) > 0.01) {
            handle.onResizing?.(pane.box);
            if (getPaneInternals(handle)?.isShare()) {
              handle.notifyResizeEnd?.(pane.box);
            } else {
              handle.onResizeEnd?.(pane.box);
            }
          }
        });
      }),

    resetAll: () =>
      runChange(() => {
        writePanes(() => getInternals().forEach((pane) => pane?.reset()));
        // `notify*`: a reset pane is not a dragged one, see the resizer's double-click
        readPanes().forEach(({ handle, box }) => {
          handle.notifyResizing?.(box);
          handle.notifyResizeEnd?.(box);
        });
      }),

    collapse: (index) => options.getPanes()[index]?.collapse?.(),
    expand: (index) => options.getPanes()[index]?.expand?.(),
    toggleCollapse: (index) => options.getPanes()[index]?.toggleCollapse?.(),
  };

  const getSizeIn = (sizes: SplitEngineOptions['sizes'], handle: SplitPaneHandlers) => {
    const size = options.sizes && sizes?.[options.getPanes().indexOf(handle)];
    return size === undefined
      ? undefined
      : {
          size,
          target: getPaneInternals(handle)?.toPixels(size, getSpace(undefined, sizes)),
        };
  };

  return {
    setContainer: (element) => {
      container = element;
    },

    commit: (next) => {
      options = next;
    },

    isReversed: () =>
      options.orientation === 'vertical' &&
      !!container &&
      window.getComputedStyle(container).direction === 'rtl',

    getRedistribute: () => options.redistribute ?? 'none',

    readPanes,

    addResizer: (resizer) => {
      resizers.add(resizer);
      return () => {
        resizers.delete(resizer);
      };
    },

    syncAria,

    beginChange,

    endChange,

    isChanging: () => depth > 0,

    isControlled: () => !!options.sizes,

    getSpace: (size) => getSpace(size),

    writePanes,

    fillAfterDrag: (dragged) => {
      if (!options.sizes || !change) {
        return;
      }

      const grown = getEmpty() - change.empty;
      if (grown > 1) {
        const space = getSpace();
        const handles = options.getPanes();
        handles.forEach((handle) =>
          getPaneInternals(handle)?.keepRatio(space - grown, dragged.includes(handle))
        );
        handles.forEach((handle) => getPaneInternals(handle)?.follow(space));
      }
    },

    change: runChange,

    reportChanging: () => {
      if (!options.onSizesChanging) {
        return;
      }

      const sizes = getSizes();
      if (differ(sizes, lastReported)) {
        lastReported = sizes;
        options.onSizesChanging(sizes);
      }
    },

    applyControlledSizes: () => {
      // While a pane moves the pointer decides: the end of the change settles the rest
      if (depth > 0) {
        return;
      }

      const key = getControlledKey();
      const start = unsettled;
      unsettled = null;

      if (!options.sizes || key === undefined) {
        applied = null;
        return;
      }

      const panes = options.getPanes();
      const same =
        applied?.key === key &&
        applied.panes.length === panes.length &&
        applied.panes.every((pane, index) => pane === panes[index]);
      if (applied?.panes.length !== panes.length) {
        first = options.sizes;
      }

      // The size a pane had across the split was along it before a turn: text would wrap in it
      if (!same) {
        const across = options.orientation === 'vertical' ? 'height' : 'width';
        panes.forEach((handle) => handle?.splitPane?.style.setProperty(across, 'auto'));
      }

      const space = getSpace();
      const refused = same && start?.controlled === key;
      const shown = same && applied!.space === 0 && space > 0;

      if (refused) {
        restorePanes(start.panes);
      } else if (!same || shown) {
        const layout = getReportedLayout();
        if (layout) {
          restorePanes(layout.panes);
        } else {
          applySizes(options.sizes);
        }
      } else if (space > 0 && Math.abs(space - applied!.space) > 1) {
        // The container has a new size, or the resizers have
        writePanes(() => getInternals().forEach((pane) => pane?.follow(space)));
      } else {
        return;
      }

      applied = { key, panes, space: getSpace() };
      syncAria();
    },

    getFirstSize: (handle) => getSizeIn(first, handle),

    getControlledSize: (handle) => getSizeIn(options.sizes, handle),

    handlers,
  };
}
