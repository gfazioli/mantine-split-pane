import { px } from '@mantine/core';
import { clamp } from '@mantine/hooks';
import type React from 'react';
import {
  registerPaneInternals,
  type SplitPaneCollapseAction,
  type SplitPaneCollapseSettings,
  type SplitPaneInternals,
} from '../Pane/pane-internals';
import type { SPLIT_PANE_SIZE, SplitPaneHandlers } from '../Pane/SplitPane';
import type { SplitResizerOrientationValue } from '../Resizer/SplitResizer';
import { getSplitAxis, type SplitEngine } from './split-engine';

export type SplitAxis = 'width' | 'height';

/** A pane size: a number in pixels, or a string with a CSS unit */
export type PaneSize = number | string;

export interface ContainerSize {
  width: number;
  height: number;
}

/** A pane's settings, resolved for the current viewport */
export interface PaneControllerOptions {
  orientation: SplitResizerOrientationValue;
  grow?: boolean;
  initialWidth?: PaneSize;
  initialHeight?: PaneSize;
  minWidth?: PaneSize;
  minHeight?: PaneSize;
  maxWidth?: PaneSize;
  maxHeight?: PaneSize;
  collapsible?: boolean;
  collapseThreshold?: PaneSize;
  collapsedSize?: PaneSize;
  collapseOnDoubleClick?: boolean;

  /** The container's size, `undefined` or zeros until it is measured */
  containerSize?: ContainerSize;

  /** The split: it holds the controlled sizes, and hears about the changes a pane makes itself */
  engine: SplitEngine;

  onResizeStart?: () => void;
  onResizing?: (size: SPLIT_PANE_SIZE) => void;
  onResizeEnd?: (size: SPLIT_PANE_SIZE) => void;
  onResetInitialSize?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onCollapseChange?: (collapsed: boolean) => void;

  /** Keeps the rendered `data-collapsed` attribute in step with the collapse state */
  onCollapsedRender?: (collapsed: boolean) => void;
}

export interface PaneController {
  /** The pane's imperative handlers: one object for the controller's lifetime */
  handle: SplitPaneHandlers;

  /** The pane's DOM element; a ref callback */
  setElement: (element: HTMLDivElement | null) => void;

  /**
   * Hands the controller a render's settings. Call it once React commits them, so a render that is
   * thrown away (a suspended transition) never feeds a resizer its props.
   */
  commit: (options: PaneControllerOptions) => void;

  /**
   * Applies the initial sizes, or the controlled one: on mount, and when the orientation or a size
   * setting changes
   */
  applyInitialSizes: () => void;

  /** Moves a collapsed pane to its `collapsedSize` when that changes */
  followCollapsedSize: () => void;

  /** Recomputes percentage sizes and dragged ratios for a new container size */
  containerResized: () => void;
}

function isPercentageValue(size?: PaneSize): boolean {
  return typeof size === 'string' && size.includes('%');
}

/** The size of an element's content box, as a `ResizeObserver` reports it */
function getContentSize(element: HTMLElement | null | undefined, axis: SplitAxis) {
  if (!element) {
    return 0;
  }

  const style = window.getComputedStyle(element);
  const padding = (side: string) => parseFloat(style.getPropertyValue(`padding-${side}`)) || 0;
  return axis === 'width'
    ? element.clientWidth - padding('left') - padding('right')
    : element.clientHeight - padding('top') - padding('bottom');
}

function withPx(value: PaneSize) {
  return typeof value === 'number' ? `${value}px` : value;
}

/**
 * Owns one pane's sizes: it writes them to the element's style, so a drag never renders, and keeps
 * the collapse state and the ratio a drag left. `Split.Pane` and the headless hook both run on it.
 */
export function createPaneController(initialOptions: PaneControllerOptions): PaneController {
  let options = initialOptions;
  let element: HTMLDivElement | null = null;

  // The pane's share of the container after a drag: a container resize scales the pane from it.
  // `null` until the pane is dragged, and again once its size comes from elsewhere.
  let dragRatio: number | null = null;
  // The size the pane was last given from outside a drag: a container resize takes a percentage
  // again from the new size
  let declared: PaneSize | undefined;
  // `declared` is a percentage of a container that had no size: the pane is in a hidden parent
  let unresolved = false;
  // The previous container size, to detect changes
  let prevContainerSize: ContainerSize | null = null;
  let appliedOrientation = initialOptions.orientation;

  // The collapse state: a plain variable for the resizers, which read it in the middle of a drag.
  // `onCollapsedRender` mirrors it into the rendered `data-collapsed` attribute.
  let collapsed = false;
  let preCollapseSize: number | undefined;

  const getAxis = (): SplitAxis => getSplitAxis(options.orientation);

  /** `axis` picks the parent dimension a percentage is taken of; it defaults to the split's */
  const getSizeInPixel = (size?: PaneSize, axis: SplitAxis = getAxis()): number | undefined => {
    if (size === undefined || size === null) {
      return undefined;
    }

    // Handle percentage values (needs parent element measurement)
    if (typeof size === 'string' && size.includes('%')) {
      const parentElement = element?.parentElement;

      if (!parentElement) {
        return undefined;
      }

      return (parentElement.getBoundingClientRect()[axis] * parseFloat(size)) / 100;
    }

    // Delegate number, px, rem, em to Mantine's px() utility
    const result = px(size);
    return typeof result === 'number' && !Number.isNaN(result) ? result : undefined;
  };

  const getInitial = (axis: SplitAxis) =>
    axis === 'width' ? options.initialWidth : options.initialHeight;
  const getMin = (axis: SplitAxis) => (axis === 'width' ? options.minWidth : options.minHeight);
  const getMax = (axis: SplitAxis) => (axis === 'width' ? options.maxWidth : options.maxHeight);

  /** A size in pixels, kept within the pane's min and max */
  const clampToLimits = (size: number, axis: SplitAxis) =>
    clamp(size, getSizeInPixel(getMin(axis), axis), getSizeInPixel(getMax(axis), axis));

  /** The initial size along `axis`: `'auto'` across the split, the current size when none is set */
  const getInitialSize = (axis: SplitAxis): PaneSize | undefined => {
    if (axis !== getAxis()) {
      return 'auto';
    }

    const initial = getInitial(axis);
    const min = getMin(axis);

    if (!initial && !min) {
      return element?.getBoundingClientRect()[axis] ?? 0;
    }

    if (initial && min) {
      return Math.max(getSizeInPixel(initial) ?? 0, getSizeInPixel(min) ?? 0);
    }

    return getSizeInPixel(initial || min);
  };

  const getCollapsedPx = (axis: SplitAxis) =>
    Math.max(0, getSizeInPixel(options.collapsedSize, axis) ?? 0);

  const getCollapse = (axis: SplitAxis): SplitPaneCollapseSettings | undefined => {
    if (!options.collapsible) {
      return undefined;
    }

    const collapsedPx = getCollapsedPx(axis);

    return {
      collapsed,
      threshold:
        getSizeInPixel(options.collapseThreshold, axis) ??
        getSizeInPixel(getMin(axis), axis) ??
        collapsedPx,
      collapsedSize: collapsedPx,
      onDoubleClick: !!options.collapseOnDoubleClick,
      preCollapseSize,
    };
  };

  const setCollapsed = (next: boolean, sizeBefore?: number) => {
    if (next && sizeBefore !== undefined) {
      preCollapseSize = sizeBefore;
    }

    if (next === collapsed) {
      return;
    }

    collapsed = next;
    // The attribute takes a grow pane out of the flex layout: set it now, not at the next render,
    // so the sizes a resizer reports in this same event are measured on the new layout. The ratio
    // stored when the pane collapsed is its collapsed size: an expansion that stores none (the
    // arrow keys) must not leave it for the next container resize.
    if (next) {
      element?.setAttribute('data-collapsed', 'true');
    } else {
      element?.removeAttribute('data-collapsed');
      dragRatio = null;
    }
    options.onCollapsedRender?.(next);
    options.onCollapseChange?.(next);
  };

  const declare = (size: PaneSize | undefined) => {
    declared = size;
    unresolved =
      isPercentageValue(size) && !element?.parentElement?.getBoundingClientRect()[getAxis()];
  };

  /** The container's size; the observer has not reported it yet when a layout is restored on mount */
  const getContainerPx = (axis: SplitAxis) =>
    options.containerSize?.[axis] || getContentSize(element?.parentElement, axis);

  const writeSize = (size: PaneSize, ratio: number | null = null) => {
    const axis = getAxis();
    const share = ratio === null ? 0 : ratio * getContainerPx(axis);
    const target = share > 0 ? share : getSizeInPixel(size, axis);

    if (!element || target === undefined) {
      return;
    }

    const collapse = getCollapse(axis);
    const collapses = !!collapse && target <= collapse.collapsedSize;
    const current = element.getBoundingClientRect()[axis];

    declare(size);
    setCollapsed(collapses, collapses && current > collapse.collapsedSize ? current : undefined);
    dragRatio = ratio;
    element.style[axis] = `${collapses ? collapse.collapsedSize : clampToLimits(target, axis)}px`;
  };

  /**
   * Resets the pane to its initial size, recomputed from the current percentage if applicable, or
   * to the first controlled one when it has none of its own
   */
  const reset = () => {
    if (!element) {
      return;
    }

    const axis = getAxis();
    const initial = getInitial(axis);
    const first = options.engine.getFirstSize(handle);

    if (initial === undefined && first !== undefined) {
      writeSize(first);
      return;
    }

    setCollapsed(false);
    dragRatio = null;
    declare(initial);
    element.style[axis] = withPx(getInitialSize(axis) ?? 'auto');
  };

  /**
   * Resets the pane to its initial size. Triggered by double-clicking the adjacent resizer.
   *
   * @param event - The originating mouse event from the resizer double-click
   */
  const resetInitialSize = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (!element) {
      return;
    }

    reset();
    options.onResetInitialSize?.(event);
  };

  /** Stores the pane's share of the container, so it survives a container resize */
  const storeDragRatio = () => {
    const axis = getAxis();
    const containerPx = getContainerPx(axis);

    if (element && containerPx > 0) {
      dragRatio = element.getBoundingClientRect()[axis] / containerPx;
    }
  };

  const followsContainer = () => dragRatio !== null || isPercentageValue(declared);

  const keepRatio = () => {
    if (followsContainer()) {
      storeDragRatio();
    }
  };

  const getRatio = () => {
    const containerPx = getContainerPx(getAxis());
    return element && !collapsed && followsContainer() && containerPx > 0
      ? element.getBoundingClientRect()[getAxis()] / containerPx
      : null;
  };

  const settleSize = (size: number) => {
    if (element && !collapsed && !options.grow) {
      element.style[getAxis()] = `${size}px`;
    }
  };

  const applySize = (size: PaneSize, ratio: number | null = null) => {
    const axis = getAxis();

    // The size the pane already has, handed back in pixels after a change: a pane that follows the
    // container goes on following it
    if (
      element &&
      ratio === null &&
      typeof size === 'number' &&
      Number.isFinite(parseFloat(element.style[axis])) &&
      Math.abs(element.getBoundingClientRect()[axis] - size) < 0.5
    ) {
      keepRatio();
      return;
    }

    writeSize(size, ratio);
  };

  const capture = () => {
    const before = {
      width: element?.style.width ?? '',
      height: element?.style.height ?? '',
      collapsed,
      preCollapseSize,
      dragRatio,
      declared,
      unresolved,
    };

    return () => {
      if (!element) {
        return;
      }

      setCollapsed(before.collapsed);
      element.style.width = before.width;
      element.style.height = before.height;
      ({ preCollapseSize, dragRatio, declared, unresolved } = before);
    };
  };

  const internals: SplitPaneInternals = {
    getCollapse,
    setCollapsed,
    applySize,
    getRatio,
    settleSize,
    keepRatio,
    reset,
    capture,
    resizers: {},
  };

  // Prefer the resizer before the pane, whose other side is the previous pane, as Mantine's
  // Splitter does; the one after it when that cannot act (no resizer, or a collapsed neighbour)
  const runCollapse = (action: SplitPaneCollapseAction) => {
    if (!internals.resizers.before?.run('after', action)) {
      internals.resizers.after?.run('before', action);
    }
  };

  const handle: SplitPaneHandlers = {
    get splitPane() {
      return element ?? undefined;
    },
    resetInitialSize: (event) => options.engine.change(() => resetInitialSize(event)),
    getMinWidth: () => getSizeInPixel(options.minWidth, 'width'),
    getMinHeight: () => getSizeInPixel(options.minHeight, 'height'),
    getMaxWidth: () => getSizeInPixel(options.maxWidth, 'width'),
    getMaxHeight: () => getSizeInPixel(options.maxHeight, 'height'),
    getInitialWidth: () => options.initialWidth,
    getInitialHeight: () => options.initialHeight,
    onResizeStart: () => options.onResizeStart?.(),
    onResizing: (size) => options.onResizing?.(size),
    onResizeEnd: (size) => {
      storeDragRatio();
      options.onResizeEnd?.(size);
    },
    // Plain user-callback emitters used after a double-click reset: they forward to the consumer's
    // `onResizing` / `onResizeEnd` props without storing a ratio, so the reset that
    // `resetInitialSize` just performed is not undone by the next container resize.
    notifyResizing: (size) => options.onResizing?.(size),
    notifyResizeEnd: (size) => options.onResizeEnd?.(size),
    collapse: () => runCollapse('collapse'),
    expand: () => runCollapse('expand'),
    toggleCollapse: () => runCollapse('toggle'),
    isCollapsed: () => collapsed,
  };

  registerPaneInternals(handle, internals);

  // A collapsed pane stays collapsed (a layout stored from `onResizeEnd` writes its collapsed
  // size back into `initialWidth`, and a breakpoint can change a size right after a collapse on
  // mount), on the axis of the new orientation, where `expand()` opens it at its initial size.
  const applyInitialSizes = () => {
    dragRatio = null;

    const orientationChanged = appliedOrientation !== options.orientation;
    appliedOrientation = options.orientation;

    if (!element) {
      return;
    }

    const axis = getAxis();
    const controlled = options.engine.getControlledSize(handle);

    if (controlled) {
      element.style[axis === 'width' ? 'height' : 'width'] = 'auto';
      writeSize(controlled.size, controlled.ratio);
      return;
    }

    declare(getInitial(axis));
    const width = getInitialSize('width');
    const height = getInitialSize('height');

    element.style.width = withPx(width ?? 'auto');
    element.style.height = withPx(height ?? 'auto');

    if (collapsed) {
      const collapsedPx = getCollapsedPx(axis);
      if (orientationChanged) {
        const initialPx = axis === 'width' ? width : height;
        preCollapseSize =
          typeof initialPx === 'number' && initialPx > collapsedPx ? initialPx : undefined;
      }
      element.style[axis] = `${collapsedPx}px`;
    }
  };

  return {
    handle,

    setElement: (next) => {
      element = next;
    },

    commit: (next) => {
      options = next;
    },

    applyInitialSizes,

    // The neighbour that took the pane's space absorbs the difference, through the resizer
    // `collapse()` picks. An orientation change is left to `applyInitialSizes`, which runs after.
    followCollapsedSize: () => {
      if (!collapsed || !element || appliedOrientation !== options.orientation) {
        return;
      }

      const axis = getAxis();
      const size = `${getCollapsedPx(axis)}px`;
      if (element.style[axis] === size) {
        return;
      }

      const { resizers } = internals;
      if (!resizers.before?.run('after', 'rail') && !resizers.after?.run('before', 'rail')) {
        element.style[axis] = size;
      }
    },

    containerResized: () => {
      const size = options.containerSize;

      // Skip if the container hasn't actually been measured yet
      if (!element || !size || (size.width === 0 && size.height === 0)) {
        return;
      }

      const previous = prevContainerSize;

      // The initial measurement: `applyInitialSizes` has set the sizes, unless the container was
      // hidden and gave its percentages nothing to be taken of
      if (!previous) {
        prevContainerSize = { ...size };
        if (unresolved) {
          applyInitialSizes();
        }
        return;
      }

      // Skip if the container size hasn't meaningfully changed (threshold of 1px)
      const changed = {
        width: Math.abs(size.width - previous.width) > 1,
        height: Math.abs(size.height - previous.height) > 1,
      };

      if (!changed.width && !changed.height) {
        return;
      }

      prevContainerSize = { ...size };

      const axis = getAxis();
      if (!changed[axis]) {
        return;
      }

      // A collapsed pane keeps its collapsed size, recomputed for a percentage; a grow one too, as
      // it is out of the flex layout while collapsed
      if (collapsed) {
        element.style[axis] = `${getCollapsedPx(axis)}px`;
        return;
      }

      // Don't recalculate for grow panes — they flex automatically
      if (options.grow) {
        return;
      }

      if (dragRatio !== null) {
        // Preserve the drag ratio
        element.style[axis] = `${clampToLimits(dragRatio * size[axis], axis)}px`;
      } else if (isPercentageValue(declared)) {
        const next = getSizeInPixel(declared);
        if (next !== undefined) {
          element.style[axis] = `${clampToLimits(next, axis)}px`;
        }
      }
    },
  };
}
