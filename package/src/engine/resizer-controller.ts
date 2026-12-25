import { clamp } from '@mantine/hooks';
import type React from 'react';
import {
  getPaneInternals,
  type SplitResizerAction,
  type SplitResizerLink,
} from '../Pane/pane-internals';
import type { SPLIT_PANE_SIZE, SplitPaneHandlers } from '../Pane/SplitPane';
import {
  endsCollapsed,
  getExpandSize,
  getKeyboardDelta,
  pickCollapseSide,
  resolveCollapse,
} from '../Resizer/collapse';
import {
  calculateSnappedPaneSizes,
  getBeforeRange,
  type NormalizeSnapPointsResult,
  type SnapReference,
} from '../Resizer/snap';
import type {
  SPLIT_PANE_RESIZE_SIZES,
  SplitResizerOrientationValue,
} from '../Resizer/SplitResizer';
import type { SplitAxis } from './pane-controller';
import { getSplitAxis, readPane, type PaneState, type SplitEngine } from './split-engine';

/** A resizer's settings, resolved for the current viewport */
export interface ResizerControllerOptions {
  engine: SplitEngine;
  orientation: SplitResizerOrientationValue;
  disabled?: boolean;
  step?: number;
  shiftStep?: number;
  snap: NormalizeSnapPointsResult;
  snapFrom?: SnapReference;
  cursorVertical?: React.CSSProperties['cursor'];
  cursorHorizontal?: React.CSSProperties['cursor'];

  /** The pane before the resizer in reading order (left or top of it, right of it in RTL) */
  getBefore: () => SplitPaneHandlers | null | undefined;

  /** The pane after the resizer in reading order (right or bottom of it, left of it in RTL) */
  getAfter: () => SplitPaneHandlers | null | undefined;

  onResizeStart?: () => void;
  onResizing?: (sizes: SPLIT_PANE_RESIZE_SIZES) => void;
  onResizeEnd?: (sizes: SPLIT_PANE_RESIZE_SIZES) => void;
  onSnap?: (point: number | null) => void;
  onDoubleClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;

  /** Keeps the rendered `data-snapping` attribute in step with the snap state */
  onSnappingRender?: (snapping: boolean) => void;
}

export interface ResizerController {
  /** The resizer's DOM element; a ref callback */
  setElement: (element: HTMLElement | null) => void;

  /** Hands the controller a render's settings, once React commits them */
  commit: (options: ResizerControllerOptions) => void;

  /**
   * Links the resizer to the panes on its two sides, for their `collapse()` / `expand()` handlers.
   * Run it after every commit: a pane can be replaced without its ref object changing.
   *
   * @returns the cleanup that unlinks it
   */
  link: () => () => void;

  /** Ends the drag in progress, if any */
  endDrag: () => void;

  /** Writes the value attributes of the separator role, and `aria-controls`, to the DOM */
  syncAria: (panes: PaneState[]) => void;

  /** The resizer's event handlers, the same functions for the controller's lifetime */
  handlers: {
    onMouseDown: (event: React.MouseEvent<HTMLElement>) => void;
    onTouchStart: (event: React.TouchEvent<HTMLElement>) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    onDoubleClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  };
}

/** The point of a mouse event, or the first touch of a touch event */
function getPoint(event: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent) {
  return 'touches' in event ? event.touches[0] : event;
}

/**
 * Moves the two panes around one resizer, from the pointer, the keyboard, a double-click or a
 * pane's own handlers. It writes the panes' styles and never renders during a drag. `Split.Resizer`
 * and the headless hook both run on it.
 */
export function createResizerController(
  initialOptions: ResizerControllerOptions
): ResizerController {
  let options = initialOptions;
  let element: HTMLElement | null = null;

  let lastSnappedPoint: number | null = null;
  let isSnapping = false;

  // The sizes the panes had when the drag started: a pane the drag collapses expands back to it
  let dragStartSizes: { before: number; after: number } | null = null;
  // Where the pointer took hold of the resizer, from its centre: a drag is measured from that
  // point, so a press off the centre neither jumps the panes nor collapses a pane at its threshold
  let grabOffset = 0;
  let dragging = false;

  const getAxis = (): SplitAxis => getSplitAxis(options.orientation);

  const reportSnap = (snappedPoint: number | null) => {
    if (snappedPoint !== lastSnappedPoint) {
      lastSnappedPoint = snappedPoint;
      options.onSnap?.(snappedPoint);
    }
    const nextSnapping = snappedPoint !== null;
    if (nextSnapping !== isSnapping) {
      isSnapping = nextSnapping;
      options.onSnappingRender?.(nextSnapping);
    }
  };

  /** The two panes around the resizer, `null` until both are mounted */
  const getPanes = () => {
    const before = options.getBefore();
    const after = options.getAfter();
    const beforePane = before?.splitPane;
    const afterPane = after?.splitPane;

    if (!before || !after || !beforePane || !afterPane) {
      return null;
    }

    return { before, after, beforePane, afterPane };
  };

  const getMin = (pane: SplitPaneHandlers) =>
    getAxis() === 'width' ? pane.getMinWidth?.() : pane.getMinHeight?.();

  const getMax = (pane: SplitPaneHandlers) =>
    getAxis() === 'width' ? pane.getMaxWidth?.() : pane.getMaxHeight?.();

  /** A pane's size along the split axis */
  const getSize = (pane: HTMLDivElement) => pane.getBoundingClientRect()[getAxis()];

  /** A pane's size, with `size` along the split axis and the measured size across it */
  const toPaneSize = (pane: HTMLDivElement, size: number): SPLIT_PANE_SIZE => {
    const rect = pane.getBoundingClientRect();
    return getAxis() === 'width'
      ? { width: size, height: rect.height }
      : { width: rect.width, height: size };
  };

  const measurePane = (pane: HTMLDivElement) => toPaneSize(pane, getSize(pane));

  /**
   * Records each pane's collapse state after a move. A pane keeps the size it had before the move
   * (before the drag, for a pointer) as the size `expand()` restores, unless it was collapsed then.
   */
  const syncCollapsed = (
    pane: SplitPaneHandlers,
    collapsed: boolean,
    sizeBefore: number,
    collapsedSize = 0
  ) => {
    getPaneInternals(pane)?.setCollapsed(
      collapsed,
      sizeBefore > collapsedSize ? sizeBefore : undefined
    );
  };

  /** The two panes around the resizer with their limits, `null` until both are mounted */
  const readPair = () => {
    const axis = getAxis();
    const before = readPane(options.getBefore(), axis);
    const after = readPane(options.getAfter(), axis);
    return before && after ? { before, after } : null;
  };

  /** Hands the two panes their next sizes: reports them, then writes them to the DOM */
  const applySizes = (
    { before, after }: { before: PaneState; after: PaneState },
    next: { beforeSize: number; afterSize: number; collapsedSide?: 'before' | 'after' },
    mode: 'pointer' | 'keyboard'
  ) => {
    const axis = getAxis();
    const beforePaneSizes = toPaneSize(before.element, next.beforeSize);
    const afterPaneSizes = toPaneSize(after.element, next.afterSize);

    before.handle.onResizing?.(beforePaneSizes);
    after.handle.onResizing?.(afterPaneSizes);

    options.onResizing?.({
      beforePane: beforePaneSizes,
      afterPane: afterPaneSizes,
    });

    before.element.style[axis] = `${next.beforeSize}px`;
    after.element.style[axis] = `${next.afterSize}px`;

    const startSizes = mode === 'pointer' ? dragStartSizes : null;
    syncCollapsed(
      before.handle,
      next.collapsedSide === 'before' || endsCollapsed(before.collapse, next.beforeSize),
      startSizes?.before ?? before.size,
      before.collapse?.collapsedSize
    );
    syncCollapsed(
      after.handle,
      next.collapsedSide === 'after' || endsCollapsed(after.collapse, next.afterSize),
      startSizes?.after ?? after.size,
      after.collapse?.collapsedSize
    );
  };

  /**
   * Moves the resizer by `delta` pixels along the split axis, enforcing each pane's min/max, the
   * snap points and the collapse thresholds. Used by both pointer drag and the arrow keys.
   *
   * @param delta - The pixel offset to apply (positive = move right or down)
   * @param mode - `pointer` follows the pointer; `keyboard` jumps over a collapsible pane's dead
   * zone, to open it or to collapse it
   */
  const processSize = (delta: number, mode: 'pointer' | 'keyboard') => {
    const pair = readPair();
    if (!pair) {
      return;
    }

    const { before, after } = pair;
    const collapseInput = {
      beforeSize: before.size,
      afterSize: after.size,
      delta,
      before: before.collapse,
      after: after.collapse,
    };
    const nextDelta =
      mode === 'keyboard'
        ? getKeyboardDelta({ ...collapseInput, beforeMin: before.min, afterMin: after.min })
        : delta;
    const collapse = resolveCollapse({ ...collapseInput, delta: nextDelta });

    if (collapse) {
      reportSnap(null);
      applySizes(pair, { ...collapse, collapsedSide: collapse.side }, mode);
      return;
    }

    const next = calculateSnappedPaneSizes({
      beforeSize: before.size,
      afterSize: after.size,
      delta: nextDelta,
      minBeforeSize: before.min,
      maxBeforeSize: before.max,
      minAfterSize: after.min,
      maxAfterSize: after.max,
      snapPoints: options.snap.snapPoints,
      snapTolerance: options.snap.snapTolerance,
      snapFrom: options.snapFrom,
    });

    reportSnap(next.snappedPoint);
    applySizes(pair, next, mode);
  };

  /**
   * The sizes the pane before the resizer can reach without collapsing or opening a pane, its
   * current size included, as Mantine's Splitter reports them. A collapsed pane does not move.
   */
  const getReach = ({ before, after }: { before: PaneState; after: PaneState }) => {
    if (before.collapse?.collapsed || after.collapse?.collapsed) {
      return { min: before.size, max: before.size };
    }

    const range = getBeforeRange({
      totalSize: before.size + after.size,
      minBeforeSize: before.min,
      maxBeforeSize: before.max,
      minAfterSize: after.min,
      maxAfterSize: after.max,
    });

    return range.min > range.max
      ? { min: before.size, max: before.size }
      : { min: Math.min(range.min, before.size), max: Math.max(range.max, before.size) };
  };

  /** Home and End: moves the resizer as far as it goes, past any snap point */
  const moveToLimit = (limit: 'min' | 'max') => {
    const pair = readPair();
    if (!pair) {
      return;
    }

    const beforeSize = getReach(pair)[limit];
    if (beforeSize === pair.before.size) {
      return;
    }

    reportSnap(null);
    applySizes(
      pair,
      { beforeSize, afterSize: pair.before.size + pair.after.size - beforeSize },
      'keyboard'
    );
  };

  /**
   * Reports the panes' sizes, read back from the DOM, after a change made in one step (a
   * double-click, Enter, or a pane's `collapse()` / `expand()`): `onResizing` then `onResizeEnd`
   * on the resizer and on each pane.
   *
   * @param trackDrag - also store the panes' new ratios for container resizes, as a drag does
   */
  const reportSizes = (trackDrag: boolean) => {
    const panes = getPanes();
    if (!panes) {
      return;
    }

    const { before, after, beforePane, afterPane } = panes;
    const beforePaneSizes = measurePane(beforePane);
    const afterPaneSizes = measurePane(afterPane);

    options.onResizing?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });
    options.onResizeEnd?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });

    // After a reset, `notify*` skips the drag bookkeeping: the pane's `onResizeEnd` handle would
    // re-mark the pane as dragged (storing its ratio) and undo the reset on the next container
    // resize. A collapse or an expansion wants that bookkeeping, as a drag does.
    if (trackDrag) {
      before.onResizing?.(beforePaneSizes);
      after.onResizing?.(afterPaneSizes);
      before.onResizeEnd?.(beforePaneSizes);
      after.onResizeEnd?.(afterPaneSizes);
    } else {
      before.notifyResizing?.(beforePaneSizes);
      after.notifyResizing?.(afterPaneSizes);
      before.notifyResizeEnd?.(beforePaneSizes);
      after.notifyResizeEnd?.(afterPaneSizes);
    }

    options.engine.syncAria();
  };

  /**
   * Collapses, expands or toggles the pane on `side` of the resizer. A collapse hands the pane's
   * space to the other pane; an expansion takes back the size the pane had before collapsing (at
   * least its threshold and min), as far as the other pane's min allows. A `'rail'` moves a collapsed
   * pane to a new collapsed size, so the two panes keep their total.
   *
   * @returns `false` when nothing changed: the pane is not collapsible, already in that state (not
   * collapsed, for a rail), the other pane is collapsed, or it has no room to give
   */
  const runCollapse = (side: 'before' | 'after', action: SplitResizerAction): boolean => {
    const panes = getPanes();
    if (!panes) {
      return false;
    }

    const axis = getAxis();
    const target = side === 'before' ? panes.before : panes.after;
    const other = side === 'before' ? panes.after : panes.before;
    const targetPane = side === 'before' ? panes.beforePane : panes.afterPane;
    const otherPane = side === 'before' ? panes.afterPane : panes.beforePane;
    const settings = getPaneInternals(target)?.getCollapse(axis);

    if (!settings) {
      return false;
    }

    const rail = action === 'rail';
    // A rail move keeps the pane collapsed, at its new collapsed size
    const collapse = action === 'toggle' ? !settings.collapsed : action !== 'expand';
    const unchanged = rail ? !settings.collapsed : collapse === settings.collapsed;
    // A collapsed neighbour neither takes the space nor gives its rail away: the pane's other
    // resizer gets the turn
    if (unchanged || other.isCollapsed?.()) {
      return false;
    }

    const targetSize = getSize(targetPane);
    const otherSize = getSize(otherPane);
    let nextTargetSize: number;

    if (collapse) {
      nextTargetSize = Math.min(settings.collapsedSize, targetSize + otherSize);
    } else {
      const wanted = clamp(
        Math.max(settings.preCollapseSize ?? 0, getExpandSize(settings)),
        getMin(target),
        getMax(target)
      );
      const room = Math.max(0, otherSize - (getMin(other) ?? 0));
      const grow = Math.min(wanted - targetSize, room);

      if (grow <= 0) {
        return false;
      }

      nextTargetSize = targetSize + grow;
    }

    targetPane.style[axis] = `${nextTargetSize}px`;
    otherPane.style[axis] = `${targetSize + otherSize - nextTargetSize}px`;

    if (!rail) {
      syncCollapsed(target, collapse, targetSize, settings.collapsedSize);
      // The divider leaves any snap zone it was in
      reportSnap(null);
      reportSizes(true);
    }

    return true;
  };

  const resizerLink: SplitResizerLink = { run: runCollapse };

  /**
   * The pane Enter (any collapsible pane) or a double-click (one with `collapseOnDoubleClick`)
   * toggles, `null` when neither pane takes it
   */
  const pickToggleSide = (trigger: 'enter' | 'doubleClick') => {
    const panes = getPanes();
    if (!panes) {
      return null;
    }

    const candidate = (pane: SplitPaneHandlers, paneElement: HTMLDivElement) => {
      const settings = getPaneInternals(pane)?.getCollapse(getAxis());

      return {
        candidate: !!settings && (trigger === 'enter' || settings.onDoubleClick),
        collapsed: !!settings?.collapsed,
        size: getSize(paneElement),
      };
    };

    return pickCollapseSide(
      candidate(panes.before, panes.beforePane),
      candidate(panes.after, panes.afterPane)
    );
  };

  /** The pointer's distance from the resizer's centre along the split axis */
  const getPointerOffset = (point: { clientX: number; clientY: number }) => {
    const resizer = element!;
    const computedStyle = window.getComputedStyle(resizer);
    const rect = resizer.getBoundingClientRect();

    if (options.orientation === 'vertical') {
      return point.clientX - rect.left - parseFloat(computedStyle.getPropertyValue('width')) / 2;
    }

    return point.clientY - rect.top - parseFloat(computedStyle.getPropertyValue('height')) / 2;
  };

  /**
   * Processes pointer movement during a resize, computing the delta from the
   * point where the resizer was taken hold of and delegating to `processSize`.
   * Right to left, the pane before the resizer is on its right.
   * Exits gracefully if the adjacent panes are unavailable.
   *
   * @param event - The native mousemove or touchmove event
   */
  const handleMove = (event: MouseEvent | TouchEvent) => {
    if (!options.getBefore() || !options.getAfter()) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const offset = getPointerOffset(getPoint(event)) - grabOffset;
    processSize(options.engine.isReversed() ? -offset : offset, 'pointer');
  };

  /**
   * Ends the drag in progress, whatever started it: gives the document back its listeners, text
   * selection and cursor, and fires `onResizeEnd` on the resizer and both adjacent panes with their
   * final dimensions, unless they are gone.
   */
  const endDrag = () => {
    if (!dragging) {
      return;
    }

    dragging = false;
    dragStartSizes = null;

    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('mouseup', endDrag);
    document.removeEventListener('touchmove', handleMove);
    document.removeEventListener('touchend', endDrag);
    document.removeEventListener('touchcancel', endDrag);

    document.body.style.userSelect = 'initial';
    document.body.style.webkitUserSelect = 'initial';
    document.body.style.cursor = 'initial';

    const panes = getPanes();
    if (!panes) {
      return;
    }

    const beforePaneSizes = measurePane(panes.beforePane);
    const afterPaneSizes = measurePane(panes.afterPane);

    options.onResizeEnd?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });
    panes.before.onResizeEnd?.(beforePaneSizes);
    panes.after.onResizeEnd?.(afterPaneSizes);
    options.engine.syncAria();
  };

  /**
   * Initiates a resize operation. Disables text selection on the document,
   * attaches the appropriate move/end listeners, fires `onResizeStart` on
   * both the resizer and the adjacent panes, and overrides the body cursor.
   *
   * @param event - The originating mousedown or touchstart event
   */
  const handleStart = (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => {
    if (options.disabled) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const panes = getPanes();
    dragStartSizes = panes
      ? { before: getSize(panes.beforePane), after: getSize(panes.afterPane) }
      : null;
    const point = getPoint(event);
    const offset = point ? getPointerOffset(point) : 0;
    grabOffset = Number.isFinite(offset) ? offset : 0;

    document.body.style.userSelect = 'none';
    document.body.style.webkitUserSelect = 'none';

    dragging = true;

    if (event.type === 'mousedown') {
      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', endDrag);
    }

    if (event.type === 'touchstart') {
      document.addEventListener('touchmove', handleMove);
      document.addEventListener('touchend', endDrag);
      document.addEventListener('touchcancel', endDrag);
    }

    options.onResizeStart?.();
    options.getBefore()?.onResizeStart?.();
    options.getAfter()?.onResizeStart?.();

    document.body.style.cursor =
      (options.orientation === 'vertical' ? options.cursorVertical : options.cursorHorizontal) ??
      '';
  };

  /**
   * Handles keyboard-driven resizing. Arrow Left/Right resize in vertical
   * orientation, moving the resizer the way they point in both reading
   * directions, Arrow Up/Down in horizontal orientation. Holding Shift
   * uses the larger `shiftStep` increment. Home and End take the pane before
   * the resizer to its smallest and largest reachable size. Enter collapses or
   * expands an adjacent collapsible pane. Escape blurs the resizer.
   *
   * @param event - The React keyboard event
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (options.disabled || element !== document.activeElement) {
      return;
    }

    const code = event.nativeEvent.code;

    const arrowLeftRight = code === 'ArrowRight' || code === 'ArrowLeft';
    const arrowUpDown = code === 'ArrowUp' || code === 'ArrowDown';

    const delta = (event.shiftKey ? options.shiftStep : options.step) ?? 8;

    if (options.orientation === 'vertical' && arrowLeftRight) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = (code === 'ArrowRight') === options.engine.isReversed() ? -1 : 1;
      processSize(delta * deltaSign, 'keyboard');
      options.engine.syncAria();
      return;
    }

    if (options.orientation === 'horizontal' && arrowUpDown) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = code === 'ArrowDown' ? 1 : -1;
      processSize(delta * deltaSign, 'keyboard');
      options.engine.syncAria();
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      moveToLimit(event.key === 'Home' ? 'min' : 'max');
      options.engine.syncAria();
      return;
    }

    if (event.key === 'Enter') {
      // A held key toggles once, not on every auto-repeat
      if (event.repeat) {
        return;
      }

      const side = pickToggleSide('enter');

      if (side) {
        event.preventDefault();
        event.stopPropagation();
        runCollapse(side, 'toggle');
      }
      return;
    }

    if (code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      element?.blur();
    }
  };

  /**
   * Resets both adjacent panes to their initial sizes, or toggles a pane
   * set to `collapseOnDoubleClick`, then fires the `onDoubleClick` callback.
   * A disabled resizer only fires the callback.
   *
   * @param event - The originating double-click mouse event
   */
  const handleDoubleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (!options.disabled) {
      const side = pickToggleSide('doubleClick');

      if (side) {
        runCollapse(side, 'toggle');
      } else {
        options.getBefore()?.resetInitialSize?.(event);
        options.getAfter()?.resetInitialSize?.(event);

        // Report final sizes after reset
        reportSizes(false);
      }
    }

    options.onDoubleClick?.(event);
  };

  const syncAria = (panes: PaneState[]) => {
    const beforeHandle = options.getBefore();
    const index = panes.findIndex((pane) => pane.handle === beforeHandle);
    const before = panes[index];
    const after = panes[index + 1];

    if (!element || !before || !after || after.handle !== options.getAfter()) {
      return;
    }

    // The position of the separator: the size of the pane before it, over all the panes
    const total = panes.reduce((sum, pane) => sum + pane.size, 0);
    const toPercent = (size: number) => String(total > 0 ? Math.round((size / total) * 100) : 0);
    const reach = getReach({ before, after });

    element.setAttribute('aria-valuenow', toPercent(before.size));
    element.setAttribute('aria-valuemin', toPercent(reach.min));
    element.setAttribute('aria-valuemax', toPercent(reach.max));

    if (before.element.id) {
      element.setAttribute('aria-controls', before.element.id);
    } else {
      element.removeAttribute('aria-controls');
    }
  };

  return {
    setElement: (next) => {
      element = next;
    },

    commit: (next) => {
      options = next;
    },

    link: () => {
      const beforeInternals = getPaneInternals(options.getBefore());
      const afterInternals = getPaneInternals(options.getAfter());

      if (beforeInternals) {
        beforeInternals.resizers.after = resizerLink;
      }
      if (afterInternals) {
        afterInternals.resizers.before = resizerLink;
      }

      return () => {
        if (beforeInternals?.resizers.after === resizerLink) {
          beforeInternals.resizers.after = undefined;
        }
        if (afterInternals?.resizers.before === resizerLink) {
          afterInternals.resizers.before = undefined;
        }
      };
    },

    endDrag,

    syncAria,

    handlers: {
      onMouseDown: handleStart,
      onTouchStart: handleStart,
      onKeyDown: handleKeyDown,
      onDoubleClick: handleDoubleClick,
    },
  };
}
