import {
  getPaneInternals,
  type SplitPaneCollapseSettings,
  type SplitPaneInternals,
  type SplitPaneSnapshot,
} from '../Pane/pane-internals';
import type { SPLIT_PANE_SIZE, SplitPaneHandlers } from '../Pane/SplitPane';
import type { SplitResizerOrientationValue } from '../Resizer/SplitResizer';
import type { MovePane, SplitRedistribute } from './move';
import type { PaneSize, SplitAxis } from './pane-controller';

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
  getFirstSize: (handle: SplitPaneHandlers) => PaneSize | undefined;

  /** Whether the parent holds the sizes */
  isControlled: () => boolean;

  /**
   * The part of a container's `size` its panes share: all of it, or in a controlled split what the
   * resizers and the gaps leave, so percentages that add up to 100 fill it exactly
   */
  getSpace: (size: number) => number;

  /**
   * The controlled size of a pane, `undefined` when it has none, and the pane as it was when the
   * parent hands back a layout the split reported
   */
  getControlledSize: (
    handle: SplitPaneHandlers
  ) => { size: PaneSize; snapshot?: SplitPaneSnapshot } | undefined;

  /** What `splitRef` receives: one object for the engine's lifetime */
  handlers: SplitHandlers;
}

/** The panes at the start of a change */
interface Change {
  sizes: number[];
  controlled: string | undefined;
  /** The panes before it, for a controlled split: only that one can refuse the change */
  panes: Array<{ pane: SplitPaneInternals; snapshot: SplitPaneSnapshot }>;
}

function differ(a: number[], b: number[]) {
  return a.length !== b.length || a.some((size, index) => Math.abs(size - b[index]) > 0.01);
}

export function getSplitAxis(orientation: SplitResizerOrientationValue): SplitAxis {
  return orientation === 'vertical' ? 'width' : 'height';
}

/** The space an element takes in its flex container, margins included */
function getOuterSize(element: Element, axis: SplitAxis) {
  const style = window.getComputedStyle(element);

  if (style.position === 'absolute' || style.position === 'fixed') {
    return 0;
  }

  const [start, end] =
    axis === 'width'
      ? [style.marginLeft, style.marginRight]
      : [style.marginTop, style.marginBottom];
  return element.getBoundingClientRect()[axis] + (parseFloat(start) || 0) + (parseFloat(end) || 0);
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

  const { width, height } = element.getBoundingClientRect();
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
  panes: Array<SplitPaneSnapshot | undefined>;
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
  let applied: { key: string; panes: Array<SplitPaneHandlers | null | undefined> } | null = null;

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
      .map((handle) => handle?.splitPane?.getBoundingClientRect()[axis] ?? 0);
  };

  const getControlledKey = () => options.sizes && JSON.stringify(options.sizes);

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
        panes: options.sizes
          ? options.getPanes().flatMap((handle) => {
              const pane = getPaneInternals(handle);
              return pane ? { pane, snapshot: pane.capture() } : [];
            })
          : [],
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
          const panes = options.getPanes().map((handle) => {
            const pane = getPaneInternals(handle);
            pane?.keepRatio();
            return pane?.capture();
          });
          reported = [{ sizes, panes }, ...reported].slice(0, REPORTED_LAYOUTS);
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
    const before = getSizes();
    options.getPanes().forEach((handle, index) => {
      const size = sizes[index];
      if (size !== undefined && size !== null) {
        getPaneInternals(handle)?.applySize(size, before[index]);
      }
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
    const pixels = sizes.map((size, index) => getPaneInternals(panes[index])?.toPixels(size));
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

  /** Changes the panes in one step, and tells the ones that changed as a drag does */
  const changePanes = (run: () => void) =>
    runChange(() => {
      const before = readPanes();
      run();

      const axis = getSplitAxis(options.orientation);
      before.forEach(({ handle, size }) => {
        const pane = readPane(handle, axis);
        if (pane && Math.abs(pane.size - size) > 0.01) {
          handle.onResizing?.(pane.box);
          handle.onResizeEnd?.(pane.box);
        }
      });
    });

  const handlers: SplitHandlers = {
    getSizes,

    setSizes: (sizes) => changePanes(() => applySizes(sizes)),

    resetAll: () =>
      runChange(() => {
        options.getPanes().forEach((handle) => getPaneInternals(handle)?.reset());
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

  const getControlledSize = (handle: SplitPaneHandlers) => {
    const index = options.getPanes().indexOf(handle);
    const size = options.sizes?.[index];
    return size === undefined ? undefined : { size, snapshot: getReportedLayout()?.panes[index] };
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

    getSpace: (size) => {
      if (!options.sizes || !container) {
        return size;
      }

      const axis = getSplitAxis(options.orientation);
      const panes = options.getPanes().map((handle) => handle?.splitPane ?? null);
      const others = [...container.children].filter(
        (child) => !panes.some((pane) => child.contains(pane))
      );
      const gap = parseFloat(
        window.getComputedStyle(container)[axis === 'width' ? 'columnGap' : 'rowGap']
      );
      const taken = others.reduce((sum, child) => sum + getOuterSize(child, axis), 0);
      return Math.max(0, size - taken - (gap || 0) * (container.children.length - 1));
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
      applied = { key, panes };

      const layout = same ? undefined : getReportedLayout();

      if (layout) {
        panes.forEach((handle, index) => {
          const snapshot = layout.panes[index];
          if (snapshot) {
            getPaneInternals(handle)?.restore(snapshot);
          }
        });
      } else if (!same) {
        applySizes(options.sizes);
      } else if (start?.controlled === key) {
        start.panes.forEach(({ pane, snapshot }) => pane.restore(snapshot));
      } else {
        return;
      }

      syncAria();
    },

    getFirstSize: (handle) => options.sizes && first?.[options.getPanes().indexOf(handle)],

    getControlledSize,

    handlers,
  };
}
