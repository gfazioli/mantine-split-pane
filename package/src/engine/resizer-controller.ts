import { clamp } from '@mantine/hooks';
import type React from 'react';
import {
  getPaneInternals,
  type SplitResizerAction,
  type SplitResizerLink,
} from '../Pane/pane-internals';
import type { SplitPaneHandlers } from '../Pane/SplitPane';
import { endsCollapsed, getExpandSize, pickCollapseSide } from '../Resizer/collapse';
import type { NormalizeSnapPointsResult, SnapReference } from '../Resizer/snap';
import type {
  SPLIT_PANE_RESIZE_SIZES,
  SplitResizerOrientationValue,
} from '../Resizer/SplitResizer';
import { getReach, resolveLimit, resolveMove, type SplitRedistribute } from './move';
import type { SplitAxis } from './pane-controller';
import { getSplitAxis, readPane, type PaneState, type SplitEngine } from './split-engine';

/** What a resizer does unless it is told otherwise, in `Split` and in `useSplit` */
export const RESIZER_DEFAULTS = {
  step: 8,
  shiftStep: 64,
  cursorVertical: 'col-resize',
  cursorHorizontal: 'row-resize',
} as const;

/** The attributes that make an element the separator of two panes; the controller adds its value */
export function getSeparatorProps(orientation: SplitResizerOrientationValue, disabled?: boolean) {
  return {
    role: 'separator',
    'aria-orientation': orientation,
    'aria-label': 'Resize',
    'aria-disabled': disabled || undefined,
  } as const;
}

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
    onDoubleClick: (event: React.MouseEvent<HTMLElement>) => void;
  };
}

/** The panes a move can touch, and the resizer's place among them */
interface Around {
  panes: PaneState[];
  /** The resizer sits between the panes `index` and `index + 1` */
  index: number;
  redistribute: SplitRedistribute;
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

  // The panes when the drag started: one the drag collapses expands back to its size then, and a
  // drag that redistributes space is measured from there
  const dragStart = new Map<SplitPaneHandlers, { size: number; collapsed: boolean }>();
  // The panes past the two around the resizer that the drag has moved
  const borrowedFrom = new Set<SplitPaneHandlers>();
  // Where the pointer took hold of the resizer, from its centre: a drag is measured from that
  // point, so a press off the centre neither jumps the panes nor collapses a pane at its threshold
  let grabOffset = 0;
  // Right to left, the pane before the resizer is on its right
  let reversed = false;
  let dragging = false;
  let touchId: number | undefined;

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
  const readPair = (): [PaneState, PaneState] | null => {
    const axis = getAxis();
    const before = readPane(options.getBefore(), axis);
    const after = readPane(options.getAfter(), axis);
    return before && after ? [before, after] : null;
  };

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

  /**
   * The panes a move can touch: the two around the resizer, or the whole split when it
   * redistributes space. `null` until the two are mounted.
   */
  const readAround = (): Around | null => {
    const redistribute = options.engine.getRedistribute();

    if (redistribute !== 'none') {
      const panes = options.engine.readPanes();
      const index = panes.findIndex((pane) => pane.handle === options.getBefore());

      if (index !== -1 && panes[index + 1]?.handle === options.getAfter()) {
        return { panes, index, redistribute };
      }
    }

    const pair = readPair();
    return pair && { panes: pair, index: 0, redistribute: 'none' };
  };

  /**
   * Hands the panes their next sizes: writes them to the DOM, then reports them. The two panes
   * around the resizer always hear about it, the others when their size changes.
   */
  const applySizes = (
    { panes, index }: Around,
    { sizes, collapsedIndex }: { sizes: number[]; collapsedIndex?: number },
    mode: 'pointer' | 'keyboard'
  ) => {
    const axis = getAxis();
    const moves = panes
      .map((pane, i) => ({
        pane,
        size: sizes[i],
        collapsed: i === collapsedIndex || endsCollapsed(pane.collapse, sizes[i]),
        adjacent: i === index || i === index + 1,
        reported: { ...pane.box, [axis]: sizes[i] },
      }))
      .filter(({ pane, size, adjacent }) => adjacent || Math.abs(size - pane.size) > 0.01);
    const [before, after] = moves.filter(({ adjacent }) => adjacent);

    moves.forEach(({ pane, size }) => {
      pane.element.style[axis] = `${size}px`;
    });

    moves.forEach(({ pane, adjacent, reported }) => {
      if (mode === 'pointer' && !adjacent && !borrowedFrom.has(pane.handle)) {
        borrowedFrom.add(pane.handle);
        pane.handle.onResizeStart?.();
      }
      pane.handle.onResizing?.(reported);
    });

    options.onResizing?.({ beforePane: before.reported, afterPane: after.reported });

    moves.forEach(({ pane, collapsed }) => {
      const startSize = mode === 'pointer' ? dragStart.get(pane.handle)?.size : undefined;
      syncCollapsed(pane.handle, collapsed, startSize ?? pane.size, pane.collapse?.collapsedSize);
      // The end of a drag stores the ratio of every pane it moved; a key ends here
      if (mode === 'keyboard') {
        getPaneInternals(pane.handle)?.keepRatio();
      }
    });

    if (mode === 'pointer') {
      options.engine.reportChanging();
    }
  };

  /**
   * A drag that redistributes space is worked out from the panes as they were when it started, so
   * the way back gives every pane its space again. A pane the drag itself has collapsed opens a few
   * pixels later than it closed, or it would flicker on pointer jitter.
   */
  const fromDragStart = ({ panes, index, redistribute }: Around, delta: number) => {
    const moved = panes
      .slice(0, index + 1)
      .reduce((sum, pane) => sum + pane.size - (dragStart.get(pane.handle)?.size ?? pane.size), 0);

    return {
      index,
      redistribute,
      delta: delta + moved,
      panes: panes.map((pane) => {
        const start = dragStart.get(pane.handle);
        const { collapse } = pane;

        return {
          ...pane,
          size: start?.size ?? pane.size,
          collapse: collapse && {
            ...collapse,
            collapsed: start?.collapsed ?? collapse.collapsed,
            threshold:
              collapse.collapsed && !start?.collapsed
                ? getExpandSize(collapse)
                : collapse.threshold,
          },
        };
      }),
    };
  };

  /**
   * Moves the resizer by `delta` pixels along the split axis, enforcing each pane's min/max, the
   * snap points and the collapse thresholds. Used by both pointer drag and the arrow keys.
   *
   * @param delta - The pixel offset to apply (positive = move towards the last pane)
   * @param mode - `pointer` follows the pointer; `keyboard` jumps over a collapsible pane's dead
   * zone, to open it or to collapse it
   */
  const processSize = (delta: number, mode: 'pointer' | 'keyboard') => {
    const around = readAround();
    if (!around) {
      return;
    }

    const next = resolveMove({
      ...(mode === 'pointer' && around.redistribute !== 'none'
        ? fromDragStart(around, delta)
        : { ...around, delta }),
      keyboard: mode === 'keyboard',
      snap: options.snap,
      snapFrom: options.snapFrom,
    });

    reportSnap(next.snappedPoint);
    applySizes(around, next, mode);
  };

  /** Home and End: moves the resizer as far as it goes, past any snap point */
  const moveToLimit = (limit: 'min' | 'max') => {
    const around = readAround();
    if (!around) {
      return;
    }

    const sizes = resolveLimit(around, limit);
    if (sizes.every((size, i) => size === around.panes[i].size)) {
      return;
    }

    reportSnap(null);
    applySizes(around, { sizes }, 'keyboard');
  };

  /**
   * Reports the panes' sizes, read back from the DOM, after a change made in one step (a
   * double-click, Enter, or a pane's `collapse()` / `expand()`): `onResizing` then `onResizeEnd`
   * on the resizer and on each pane.
   *
   * @param trackDrag - also store the panes' new ratios for container resizes, as a drag does
   */
  const reportSizes = (trackDrag: boolean) => {
    const pair = readPair();
    if (!pair) {
      return;
    }

    const [before, after] = pair;
    const sizes = { beforePane: before.box, afterPane: after.box };

    options.onResizing?.(sizes);
    options.onResizeEnd?.(sizes);

    // After a reset, `notify*` skips the drag bookkeeping: the pane's `onResizeEnd` handle would
    // re-mark the pane as dragged (storing its ratio) and undo the reset on the next container
    // resize. A collapse or an expansion wants that bookkeeping, as a drag does.
    if (trackDrag) {
      pair.forEach(({ handle, box }) => handle.onResizing?.(box));
      pair.forEach(({ handle, box }) => handle.onResizeEnd?.(box));
    } else {
      pair.forEach(({ handle, box }) => handle.notifyResizing?.(box));
      pair.forEach(({ handle, box }) => handle.notifyResizeEnd?.(box));
    }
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
    const pair = readPair();
    if (!pair) {
      return false;
    }

    const [target, other] = side === 'before' ? pair : [pair[1], pair[0]];
    const settings = target.collapse;

    if (!settings) {
      return false;
    }

    const rail = action === 'rail';
    // A rail move keeps the pane collapsed, at its new collapsed size
    const collapse = action === 'toggle' ? !settings.collapsed : action !== 'expand';
    const unchanged = rail ? !settings.collapsed : collapse === settings.collapsed;
    // A collapsed neighbour neither takes the space nor gives its rail away: the pane's other
    // resizer gets the turn
    if (unchanged || other.handle.isCollapsed?.()) {
      return false;
    }

    let nextSize: number;

    if (collapse) {
      nextSize = Math.min(settings.collapsedSize, target.size + other.size);
    } else {
      const wanted = clamp(
        Math.max(settings.preCollapseSize ?? 0, getExpandSize(settings)),
        target.min,
        target.max
      );
      const room = Math.max(0, other.size - (other.min ?? 0));
      const grow = Math.min(wanted - target.size, room);

      if (grow <= 0) {
        return false;
      }

      nextSize = target.size + grow;
    }

    const axis = getAxis();
    target.element.style[axis] = `${nextSize}px`;
    other.element.style[axis] = `${target.size + other.size - nextSize}px`;

    if (rail) {
      options.engine.syncAria();
    } else {
      syncCollapsed(target.handle, collapse, target.size, settings.collapsedSize);
      // The divider leaves any snap zone it was in
      reportSnap(null);
      reportSizes(true);
    }

    return true;
  };

  const resizerLink: SplitResizerLink = {
    run: (side, action) => {
      // A rail follows a new `collapsedSize`, it is not a change the user made
      if (action === 'rail') {
        return runCollapse(side, action);
      }

      let ran = false;
      options.engine.change(() => {
        ran = runCollapse(side, action);
      });
      return ran;
    },
  };

  /**
   * The pane Enter (any collapsible pane) or a double-click (one with `collapseOnDoubleClick`)
   * toggles, `null` when neither pane takes it
   */
  const pickToggleSide = (trigger: 'enter' | 'doubleClick') => {
    const pair = readPair();
    if (!pair) {
      return null;
    }

    const candidate = ({ collapse, size }: PaneState) => ({
      candidate: !!collapse && (trigger === 'enter' || collapse.onDoubleClick),
      collapsed: !!collapse?.collapsed,
      size,
    });

    return pickCollapseSide(candidate(pair[0]), candidate(pair[1]));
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

  /** The finger that drags the resizer, among those on the screen */
  const findTouch = (event: TouchEvent) =>
    Array.from(event.touches ?? []).find((touch) => touch.identifier === touchId);

  /** Another finger that leaves the screen does not end the drag */
  const handleTouchEnd = (event: TouchEvent) => {
    if (!findTouch(event)) {
      endDrag();
    }
  };

  /**
   * Processes pointer movement during a resize, computing the delta from the
   * point where the resizer was taken hold of and delegating to `processSize`.
   * Exits gracefully if the adjacent panes are unavailable.
   *
   * @param event - The native mousemove or touchmove event
   */
  const handleMove = (event: MouseEvent | TouchEvent) => {
    if (!options.getBefore() || !options.getAfter()) {
      return;
    }

    const point = 'touches' in event ? findTouch(event) : event;
    if (!point) {
      return;
    }

    // The resizer is gone, and the panes are still there
    if (!element) {
      endDrag();
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const offset = getPointerOffset(point) - grabOffset;
    processSize(reversed ? -offset : offset, 'pointer');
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
    dragStart.clear();

    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('mouseup', endDrag);
    document.removeEventListener('touchmove', handleMove);
    document.removeEventListener('touchend', handleTouchEnd);
    document.removeEventListener('touchcancel', handleTouchEnd);

    document.body.style.userSelect = 'initial';
    document.body.style.webkitUserSelect = 'initial';
    document.body.style.cursor = 'initial';

    const dragged = [options.getBefore(), options.getAfter(), ...borrowedFrom];
    options.engine.fillAfterDrag(dragged);

    const pair = readPair();
    if (!pair) {
      options.engine.endChange(true);
      return;
    }

    const [before, after] = pair;
    options.onResizeEnd?.({ beforePane: before.box, afterPane: after.box });
    dragged.forEach((handle) => {
      const pane = readPane(handle, getAxis());
      if (pane) {
        pane.handle.onResizeEnd?.(pane.box);
      }
    });
    options.engine.endChange();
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

    // Already dragging: a second mouse button, or a second finger
    if (dragging) {
      return;
    }

    dragStart.clear();
    borrowedFrom.clear();
    readAround()?.panes.forEach(({ handle, size }) =>
      dragStart.set(handle, { size, collapsed: !!handle.isCollapsed?.() })
    );
    // The finger on the resizer, not one that was already resting on the page
    const point = 'touches' in event ? (event.changedTouches?.[0] ?? event.touches[0]) : event;
    touchId = point && 'identifier' in point ? point.identifier : undefined;
    const offset = point ? getPointerOffset(point) : 0;
    grabOffset = Number.isFinite(offset) ? offset : 0;
    reversed = options.engine.isReversed();

    dragging = true;
    options.engine.beginChange();

    document.body.style.userSelect = 'none';
    document.body.style.webkitUserSelect = 'none';

    if (event.type === 'mousedown') {
      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', endDrag);
    }

    if (event.type === 'touchstart') {
      document.addEventListener('touchmove', handleMove);
      document.addEventListener('touchend', handleTouchEnd);
      document.addEventListener('touchcancel', handleTouchEnd);
    }

    options.onResizeStart?.();
    options.getBefore()?.onResizeStart?.();
    options.getAfter()?.onResizeStart?.();

    document.body.style.cursor =
      options.orientation === 'vertical'
        ? (options.cursorVertical ?? RESIZER_DEFAULTS.cursorVertical)
        : (options.cursorHorizontal ?? RESIZER_DEFAULTS.cursorHorizontal);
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

    const delta = event.shiftKey
      ? (options.shiftStep ?? RESIZER_DEFAULTS.shiftStep)
      : (options.step ?? RESIZER_DEFAULTS.step);

    if (options.orientation === 'vertical' && arrowLeftRight) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = (code === 'ArrowRight') === options.engine.isReversed() ? -1 : 1;
      options.engine.change(() => processSize(delta * deltaSign, 'keyboard'));
      return;
    }

    if (options.orientation === 'horizontal' && arrowUpDown) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = code === 'ArrowDown' ? 1 : -1;
      options.engine.change(() => processSize(delta * deltaSign, 'keyboard'));
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      options.engine.change(() => moveToLimit(event.key === 'Home' ? 'min' : 'max'));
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
        resizerLink.run(side, 'toggle');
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
   * Resets both adjacent panes to their initial sizes (every pane, when the split
   * redistributes space), or toggles a pane
   * set to `collapseOnDoubleClick`, then fires the `onDoubleClick` callback.
   * A disabled resizer only fires the callback.
   *
   * @param doubleClick - The originating double-click mouse event
   */
  const handleDoubleClick = (doubleClick: React.MouseEvent<HTMLElement>) => {
    // The handlers it reaches are typed for `Split.Resizer`, a button; the hook's can be any element
    const event = doubleClick as React.MouseEvent<HTMLButtonElement>;
    event.preventDefault();
    event.stopPropagation();

    if (!options.disabled) {
      const side = pickToggleSide('doubleClick');

      if (side) {
        resizerLink.run(side, 'toggle');
      } else {
        // The panes this resizer moves: with a strategy it may have taken space from any of them
        const handles = readAround()?.panes.map(({ handle }) => handle) ?? [
          options.getBefore(),
          options.getAfter(),
        ];

        options.engine.change(() => {
          options.engine.writePanes(() =>
            handles.forEach((handle) => handle?.resetInitialSize?.(event))
          );

          // Report final sizes after reset
          reportSizes(false);
          handles
            .filter((handle) => handle !== options.getBefore() && handle !== options.getAfter())
            .forEach((handle) => {
              const pane = readPane(handle, getAxis());
              if (pane) {
                pane.handle.notifyResizing?.(pane.box);
                pane.handle.notifyResizeEnd?.(pane.box);
              }
            });
        });
      }
    }

    options.onDoubleClick?.(event);
  };

  const syncAria = (panes: PaneState[]) => {
    const index = panes.findIndex((pane) => pane.handle === options.getBefore());
    const before = panes[index];

    if (!element || !before || panes[index + 1]?.handle !== options.getAfter()) {
      return;
    }

    // The position of the separator: the size of the pane before it, over all the panes
    const total = panes.reduce((sum, pane) => sum + pane.size, 0);
    const toPercent = (size: number) => String(total > 0 ? Math.round((size / total) * 100) : 0);
    const reach = getReach({ panes, index, redistribute: options.engine.getRedistribute() });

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
