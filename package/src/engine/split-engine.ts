import { getPaneInternals, type SplitPaneCollapseSettings } from '../Pane/pane-internals';
import type { SplitPaneHandlers } from '../Pane/SplitPane';
import type { SplitResizerOrientationValue } from '../Resizer/SplitResizer';
import type { MovePane, SplitRedistribute } from './move';
import type { SplitAxis } from './pane-controller';

/** A mounted pane read at one moment: its size and limits in pixels along the split axis */
export interface PaneState extends MovePane {
  handle: SplitPaneHandlers;
  element: HTMLDivElement;
  /** The collapse settings, `undefined` when the pane is not collapsible */
  collapse: SplitPaneCollapseSettings | undefined;
}

export interface SplitEngineOptions {
  orientation: SplitResizerOrientationValue;

  /** How a resizer borrows space from the panes past its neighbour, `'none'` by default */
  redistribute?: SplitRedistribute;

  /** The split's panes in order, `null` for one that is not mounted */
  getPanes: () => Array<SplitPaneHandlers | null | undefined>;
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
}

export function getSplitAxis(orientation: SplitResizerOrientationValue): SplitAxis {
  return orientation === 'vertical' ? 'width' : 'height';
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

  return {
    handle,
    element,
    size: element.getBoundingClientRect()[axis],
    min: axis === 'width' ? handle.getMinWidth?.() : handle.getMinHeight?.(),
    max: axis === 'width' ? handle.getMaxWidth?.() : handle.getMaxHeight?.(),
    collapse: getPaneInternals(handle)?.getCollapse(axis),
  };
}

export function createSplitEngine(initialOptions: SplitEngineOptions): SplitEngine {
  let options = initialOptions;
  let container: HTMLElement | null = null;
  const resizers = new Set<SplitEngineResizer>();

  const readPanes = () => {
    const axis = getSplitAxis(options.orientation);
    return options
      .getPanes()
      .map((handle) => readPane(handle, axis))
      .filter((pane) => pane !== null);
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

    syncAria: () => {
      if (resizers.size === 0) {
        return;
      }

      const panes = readPanes();
      resizers.forEach((resizer) => resizer.syncAria(panes));
    },
  };
}
