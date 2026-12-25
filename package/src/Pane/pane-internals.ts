// Kept out of SplitPane.tsx: the docs generator reads every function that file exports as a
// component, and would take a handle parameter for the pane's props.
import type { PaneCollapse } from '../Resizer/collapse';
import type { SplitPaneHandlers } from './SplitPane';

export type SplitPaneCollapseAction = 'collapse' | 'expand' | 'toggle';

/** A collapse action, or `'rail'`: move a collapsed pane to its current collapsed size */
export type SplitResizerAction = SplitPaneCollapseAction | 'rail';

/**
 * What a resizer offers the panes on its two sides
 * @access private
 */
export interface SplitResizerLink {
  /** Acts on the pane on `side` of the resizer, the other pane taking the difference; `false` when nothing changed */
  run: (side: 'before' | 'after', action: SplitResizerAction) => boolean;
}

/** A collapsible pane's settings, resolved to pixels along one axis */
export interface SplitPaneCollapseSettings extends PaneCollapse {
  /** A double-click on an adjacent resizer toggles the pane */
  onDoubleClick: boolean;

  /** The pane's size before it last collapsed */
  preCollapseSize?: number;
}

/** A pane at one moment: its size along the split axis and everything that size depends on */
export interface SplitPaneSnapshot {
  size: string;
  /** What `ratio` and a percentage were taken of */
  space: number;
  ratio: number | null;
  declared: number | string | undefined;
  unresolved: boolean;
  collapsed: boolean;
  preCollapseSize: number | undefined;
}

/**
 * The part of a pane only its resizers use, kept off the public handle
 * @access private
 */
export interface SplitPaneInternals {
  /** The collapse settings, `undefined` when the pane is not collapsible */
  getCollapse: (axis: 'width' | 'height') => SplitPaneCollapseSettings | undefined;

  /** Records a collapse or an expansion, and fires `onCollapseChange` when the state changes */
  setCollapsed: (collapsed: boolean, preCollapseSize?: number) => void;

  /**
   * Gives the pane a size from outside a drag, a number in pixels or a string with a CSS unit,
   * within its min and max. A collapsible pane collapses at its `collapsedSize` or below it, and
   * opens again at `current`, the size it had before any pane of the same change was written.
   */
  applySize: (size: number | string, current: number) => void;

  /** What `applySize` makes of a size in pixels, before the limits */
  toPixels: (size: number | string) => number | undefined;

  /**
   * Has a container resize scale the pane from the size it has now, if the pane follows the
   * container: it was dragged, or its size was set as a percentage
   */
  keepRatio: () => void;

  /** Resets the pane to its initial size, without an event */
  reset: () => void;

  /** The pane as it is now, for `restore` to bring back */
  capture: () => SplitPaneSnapshot;

  /** Brings a captured pane back as it was, scaled if the container has changed since */
  restore: (snapshot: SplitPaneSnapshot) => void;

  /** The resizers on each side of the pane, linked by the resizers themselves */
  resizers: { before?: SplitResizerLink; after?: SplitResizerLink };
}

const paneInternals = new WeakMap<SplitPaneHandlers, SplitPaneInternals>();

export function registerPaneInternals(handle: SplitPaneHandlers, internals: SplitPaneInternals) {
  paneInternals.set(handle, internals);
}

/** The internals behind a pane handle, `undefined` for anything else */
export function getPaneInternals(handle: SplitPaneHandlers | null | undefined) {
  return handle ? paneInternals.get(handle) : undefined;
}
