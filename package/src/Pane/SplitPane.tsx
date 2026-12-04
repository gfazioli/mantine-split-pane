import {
  Box,
  BoxProps,
  createVarsResolver,
  Factory,
  factory,
  px,
  StylesApiProps,
  useProps,
  useStyles,
} from '@mantine/core';
import { useIsomorphicEffect } from '@mantine/hooks';
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useResponsiveValue } from '../hooks/use-responsive-value';
import { SplitResizerVariant } from '../Resizer/SplitResizer';
import { useSplitContext } from '../Split.context';
import type { ResponsiveValue } from '../types';
import {
  getPaneInternals,
  registerPaneInternals,
  type SplitPaneCollapseAction,
  type SplitPaneCollapseSettings,
  type SplitPaneInternals,
} from './pane-internals';
import classes from './SplitPane.module.css';

export type SplitPaneStylesNames = 'root';

export type SplitPaneVariant = SplitResizerVariant;

export type SplitPaneCssVariables = {};

/**
 * Imperative handlers exposed via ref on `Split.Pane`.
 * Access them through `ref.current` after attaching a ref to a pane.
 */
export interface SplitPaneHandlers {
  /** Reset the pane to its initial size (triggered on resizer double-click) */
  resetInitialSize?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Returns the minimum width in pixels, or `undefined` if not set */
  getMinWidth?: () => number | undefined;
  /** Returns the minimum height in pixels, or `undefined` if not set */
  getMinHeight?: () => number | undefined;
  /** Returns the maximum width in pixels, or `undefined` if not set */
  getMaxWidth?: () => number | undefined;
  /** Returns the maximum height in pixels, or `undefined` if not set */
  getMaxHeight?: () => number | undefined;
  /** Returns the resolved `initialWidth` value for the current breakpoint */
  getInitialWidth?: () => number | string | undefined;
  /** Returns the resolved `initialHeight` value for the current breakpoint */
  getInitialHeight?: () => number | string | undefined;
  /** Notify the pane that a resize operation has started */
  onResizeStart?: () => void;
  /** Notify the pane with its current dimensions during resize */
  onResizing?: (size: SPLIT_PANE_SIZE) => void;
  /** Notify the pane with its final dimensions after resize */
  onResizeEnd?: (size: SPLIT_PANE_SIZE) => void;
  /**
   * Like `onResizing`, but skips the internal drag-state bookkeeping.
   * Used by the resizer when the pane size changes without a real drag
   * (e.g. after a double-click reset), so the user's `onResizing` prop
   * still fires while the pane's drag tracking stays cleared.
   */
  notifyResizing?: (size: SPLIT_PANE_SIZE) => void;
  /**
   * Like `onResizeEnd`, but skips the internal drag-state bookkeeping.
   * Used by the resizer after a double-click reset so the user's
   * `onResizeEnd` prop still fires without re-marking the pane as
   * dragged (which would otherwise cancel the reset on the next
   * container resize).
   */
  notifyResizeEnd?: (size: SPLIT_PANE_SIZE) => void;
  /**
   * Collapses a `collapsible` pane, as Enter on an adjacent resizer does: the neighbour across the
   * resizer before the pane takes the freed space (the one after it for the first pane)
   */
  collapse?: () => void;
  /** Expands a collapsed pane back to the size it had before collapsing */
  expand?: () => void;
  /** Collapses an expanded pane, expands a collapsed one */
  toggleCollapse?: () => void;
  /** Returns `true` while the pane is collapsed */
  isCollapsed?: () => boolean;
  /** Direct reference to the underlying pane DOM element */
  splitPane?: HTMLDivElement;
}

export type SPLIT_PANE_SIZE = {
  width: number;
  height: number;
};

export interface SplitPaneBaseProps {
  /** Grow pane to fill available space */
  grow?: boolean;

  /** Initial width of the pane. Accepts a static value or a responsive breakpoint map. */
  initialWidth?: ResponsiveValue<number | string>;

  /** Initial height of the pane. Accepts a static value or a responsive breakpoint map. */
  initialHeight?: ResponsiveValue<number | string>;

  /** The minimum width of the pane when orientation is vertical. Accepts a static value or a responsive breakpoint map. */
  minWidth?: ResponsiveValue<number | string>;

  /** The minimum height of the pane when orientation is horizontal. Accepts a static value or a responsive breakpoint map. */
  minHeight?: ResponsiveValue<number | string>;

  /** The maximum width of the pane when orientation is vertical. Accepts a static value or a responsive breakpoint map. */
  maxWidth?: ResponsiveValue<number | string>;

  /** The maximum height of the pane when orientation is horizontal. Accepts a static value or a responsive breakpoint map. */
  maxHeight?: ResponsiveValue<number | string>;

  /** Event called when pane size starts changing */
  onResizeStart?: () => void;

  /** Event called when pane size changes */
  onResizing?: (size: SPLIT_PANE_SIZE) => void;

  /** Event called when pane size changes */
  onResizeEnd?: (size: SPLIT_PANE_SIZE) => void;

  /** Event called to reset initial size */
  onResetInitialSize?: (e: React.MouseEvent<HTMLButtonElement>) => void;

  /**
   * Lets the pane collapse: when a resizer drags it below `collapseThreshold`, with Enter on an
   * adjacent resizer, with a double-click when `collapseOnDoubleClick` is set, or through the
   * `collapse()` handler. `false` by default
   */
  collapsible?: boolean;

  /**
   * Size below which a collapsible pane collapses while a resizer moves it, a number in pixels or a
   * string with a CSS unit. Defaults to `minWidth` / `minHeight` along the split axis, or to
   * `collapsedSize` when the pane has no minimum. Accepts a responsive breakpoint map.
   */
  collapseThreshold?: ResponsiveValue<number | string>;

  /**
   * Size of the collapsed pane, `0` by default; a larger value keeps a rail of the pane visible.
   * Accepts a responsive breakpoint map.
   */
  collapsedSize?: ResponsiveValue<number | string>;

  /**
   * A double-click on an adjacent resizer collapses or expands this pane instead of resetting the
   * panes to their initial sizes. Needs `collapsible`. `false` by default
   */
  collapseOnDoubleClick?: boolean;

  /** Event called when the pane collapses (`true`) or expands again (`false`) */
  onCollapseChange?: (collapsed: boolean) => void;
}

export interface SplitPaneProps
  extends BoxProps, SplitPaneBaseProps, StylesApiProps<SplitPaneFactory> {
  /** Split pane content */
  children: React.ReactNode;

  /** Receives the pane's imperative handlers; `splitPane` on them is the DOM element */
  ref?: React.Ref<SplitPaneHandlers>;

  /**
   * The ref `Split` uses to reach the pane from its resizers, kept apart from `ref` so the
   * consumer's ref is not replaced
   * @access private
   * */
  __splitRef?: React.Ref<SplitPaneHandlers>;
}

export type SplitPaneFactory = Factory<{
  props: SplitPaneProps;
  // The pane's ref receives its imperative handle, not the DOM element (that is `splitPane`)
  ref: SplitPaneHandlers;
  stylesNames: SplitPaneStylesNames;
  vars: SplitPaneCssVariables;
  variant: SplitPaneVariant;
}>;

const varsResolver = createVarsResolver<SplitPaneFactory>((_, { grow }) => {
  return {
    root: {
      '--split-pane-grow': grow ? 1 : 'initial',
    },
  };
});

const defaultProps: Partial<SplitPaneProps> = {
  grow: false,
};

function isPercentageValue(size?: number | string): boolean {
  return typeof size === 'string' && size.includes('%');
}

function withPx(value: number | string) {
  if (typeof value === 'number') {
    return `${value}px`;
  }

  if (typeof value === 'string' && value.includes('px')) {
    return value;
  }

  return value;
}

export const SplitPane = factory<SplitPaneFactory>((_props) => {
  const { ref, ...restProps } = _props as typeof _props & { ref?: React.Ref<unknown> };
  const props = useProps('Pane', defaultProps, restProps);

  const ctx = useSplitContext();

  const {
    children,
    grow,
    initialWidth: initialWidthProp,
    initialHeight: initialHeightProp,
    minWidth: minWidthProp,
    minHeight: minHeightProp,
    maxWidth: maxWidthProp,
    maxHeight: maxHeightProp,

    onResizeStart,
    onResizing,
    onResizeEnd,
    onResetInitialSize,
    collapsible,
    collapseThreshold: collapseThresholdProp,
    collapsedSize: collapsedSizeProp,
    collapseOnDoubleClick,
    onCollapseChange,
    __splitRef,

    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    mod,
    ...others
  } = props;

  // Resolve responsive values to scalars for the current viewport
  const initialWidth = useResponsiveValue<number | string>(initialWidthProp);
  const initialHeight = useResponsiveValue<number | string>(initialHeightProp);
  const minWidth = useResponsiveValue<number | string>(minWidthProp);
  const minHeight = useResponsiveValue<number | string>(minHeightProp);
  const maxWidth = useResponsiveValue<number | string>(maxWidthProp);
  const maxHeight = useResponsiveValue<number | string>(maxHeightProp);
  const collapseThreshold = useResponsiveValue<number | string>(collapseThresholdProp);
  const collapsedSize = useResponsiveValue<number | string>(collapsedSizeProp);

  const localRef = useRef<HTMLDivElement & SplitPaneHandlers>(null);

  // Track whether the pane has been manually dragged
  const hasBeenDraggedRef = useRef(false);
  // Store the ratio of the drag position relative to the container
  const dragRatioRef = useRef<number | null>(null);
  // Store the previous container size to detect changes
  const prevContainerSizeRef = useRef<{ width: number; height: number } | null>(null);

  // The collapse state: a ref for the resizers, which read it in the middle of a drag, and state
  // for the `data-collapsed` attribute
  const [collapsed, setCollapsedState] = useState(false);
  const collapsedRef = useRef(false);
  const preCollapseSizeRef = useRef<number | undefined>(undefined);

  const setCollapsed = (next: boolean, preCollapseSize?: number) => {
    if (next && preCollapseSize !== undefined) {
      preCollapseSizeRef.current = preCollapseSize;
    }

    if (next === collapsedRef.current) {
      return;
    }

    collapsedRef.current = next;
    if (!next) {
      // The ratio stored when the pane collapsed is its collapsed size: an expansion that stores
      // none (the arrow keys) must not leave it for the next container resize
      hasBeenDraggedRef.current = false;
      dragRatioRef.current = null;
    }
    // The attribute takes a grow pane out of the flex layout: set it now, not at the next render,
    // so the sizes a resizer reports in this same event are measured on the new layout
    if (next) {
      localRef.current?.setAttribute('data-collapsed', 'true');
    } else {
      localRef.current?.removeAttribute('data-collapsed');
    }
    setCollapsedState(next);
    onCollapseChange?.(next);
  };

  const getCollapsedPx = (axis: 'width' | 'height') =>
    Math.max(0, getSizeInPixel(collapsedSize, axis) ?? 0);

  const getCollapse = (axis: 'width' | 'height'): SplitPaneCollapseSettings | undefined => {
    if (!collapsible) {
      return undefined;
    }

    const collapsedPx = getCollapsedPx(axis);
    const minPx = getSizeInPixel(axis === 'width' ? minWidth : minHeight, axis);
    const threshold = getSizeInPixel(collapseThreshold, axis) ?? minPx ?? collapsedPx;

    return {
      collapsed: collapsedRef.current,
      threshold,
      collapsedSize: collapsedPx,
      onDoubleClick: !!collapseOnDoubleClick,
      preCollapseSize: preCollapseSizeRef.current,
    };
  };

  // This render's handlers. They reach the handle only once React commits them (below), so a
  // render that is thrown away (a suspended transition) never feeds a resizer its props.
  const handlers: SplitPaneHandlers & Pick<SplitPaneInternals, 'getCollapse' | 'setCollapsed'> = {
    resetInitialSize: (e: React.MouseEvent<HTMLButtonElement>) => resetInitialSize(e),
    getMinWidth: () => getSizeInPixel(minWidth, 'width'),
    getMinHeight: () => getSizeInPixel(minHeight, 'height'),
    getMaxWidth: () => getSizeInPixel(maxWidth, 'width'),
    getMaxHeight: () => getSizeInPixel(maxHeight, 'height'),
    getInitialWidth: () => initialWidth,
    getInitialHeight: () => initialHeight,
    onResizeStart: () => onResizeStart && onResizeStart(),
    onResizing: (size: SPLIT_PANE_SIZE) => onResizing && onResizing(size),
    onResizeEnd: (size: SPLIT_PANE_SIZE) => {
      // Store drag ratio when resize ends
      if (localRef.current && ctx.containerSize) {
        const rect = localRef.current.getBoundingClientRect();
        if (ctx.orientation === 'vertical' && ctx.containerSize.width > 0) {
          dragRatioRef.current = rect.width / ctx.containerSize.width;
          hasBeenDraggedRef.current = true;
        } else if (ctx.orientation === 'horizontal' && ctx.containerSize.height > 0) {
          dragRatioRef.current = rect.height / ctx.containerSize.height;
          hasBeenDraggedRef.current = true;
        }
      }
      onResizeEnd && onResizeEnd(size);
    },
    // Plain user-callback emitters used after a double-click reset: they
    // forward to the consumer's `onResizing` / `onResizeEnd` props without
    // touching `dragRatioRef` / `hasBeenDraggedRef`, so the reset that
    // `resetInitialSize` just performed is not immediately undone.
    notifyResizing: (size: SPLIT_PANE_SIZE) => onResizing && onResizing(size),
    notifyResizeEnd: (size: SPLIT_PANE_SIZE) => onResizeEnd && onResizeEnd(size),
    getCollapse,
    setCollapsed,
  };
  const handlersRef = useRef(handlers);
  useIsomorphicEffect(() => {
    handlersRef.current = handlers;
  });

  // One handle object for the pane's lifetime, whatever ref receives it and however often that
  // ref changes: a callback ref that stores it in state (even an inline one) gets the same object
  // back and settles, as it would with a DOM node.
  const [handle] = useState((): SplitPaneHandlers => {
    const internals: SplitPaneInternals = {
      getCollapse: (axis) => handlersRef.current.getCollapse(axis),
      setCollapsed: (next, preCollapseSize) =>
        handlersRef.current.setCollapsed(next, preCollapseSize),
      resizers: {},
    };

    // Prefer the resizer before the pane, whose other side is the previous pane, as Mantine's
    // Splitter does; the one after it when that cannot act (no resizer, or a collapsed neighbour)
    const runCollapse = (action: SplitPaneCollapseAction) => {
      if (!internals.resizers.before?.run('after', action)) {
        internals.resizers.after?.run('before', action);
      }
    };

    const paneHandle: SplitPaneHandlers = {
      get splitPane() {
        return localRef.current ?? undefined;
      },
      resetInitialSize: (e) => handlersRef.current.resetInitialSize?.(e),
      getMinWidth: () => handlersRef.current.getMinWidth?.(),
      getMinHeight: () => handlersRef.current.getMinHeight?.(),
      getMaxWidth: () => handlersRef.current.getMaxWidth?.(),
      getMaxHeight: () => handlersRef.current.getMaxHeight?.(),
      getInitialWidth: () => handlersRef.current.getInitialWidth?.(),
      getInitialHeight: () => handlersRef.current.getInitialHeight?.(),
      onResizeStart: () => handlersRef.current.onResizeStart?.(),
      onResizing: (size) => handlersRef.current.onResizing?.(size),
      onResizeEnd: (size) => handlersRef.current.onResizeEnd?.(size),
      notifyResizing: (size) => handlersRef.current.notifyResizing?.(size),
      notifyResizeEnd: (size) => handlersRef.current.notifyResizeEnd?.(size),
      collapse: () => runCollapse('collapse'),
      expand: () => runCollapse('expand'),
      toggleCollapse: () => runCollapse('toggle'),
      isCollapsed: () => collapsedRef.current,
    };

    registerPaneInternals(paneHandle, internals);
    return paneHandle;
  });

  // Two receivers, attached separately: Split's ref changes when a sibling pane comes or goes,
  // and that must not detach and re-attach the consumer's.
  useImperativeHandle(ref as React.Ref<SplitPaneHandlers> | undefined, () => handle, [handle]);
  useImperativeHandle(__splitRef, () => handle, [handle]);

  const initialWidthRef = useRef<number | string | null>(null);
  const initialHeightRef = useRef<number | string | null>(null);

  const getSizeInPixel = useCallback(
    // `axis` picks the parent dimension a percentage is taken of; it defaults to the split's
    (size?: number | string, axis?: 'width' | 'height'): number | undefined => {
      if (size === undefined || size === null) {
        return undefined;
      }

      // Handle percentage values (needs parent element measurement)
      if (typeof size === 'string' && size.includes('%')) {
        const value = parseFloat(size);
        const parentEl = localRef.current?.parentElement;

        if (!parentEl) {
          return undefined;
        }

        const dimension = axis ?? (ctx.orientation === 'vertical' ? 'width' : 'height');
        const parentSize = parentEl.getBoundingClientRect()[dimension];
        return (parentSize * value) / 100;
      }

      // Delegate number, px, rem, em to Mantine's px() utility
      const result = px(size);
      return typeof result === 'number' && !Number.isNaN(result) ? result : undefined;
    },
    [ctx.orientation]
  );

  const getInitialVerticalSize = useCallback(() => {
    if (ctx.orientation === 'vertical') {
      const currentWidth = localRef.current?.getBoundingClientRect().width ?? 0;

      if (!initialWidth && !minWidth) {
        return currentWidth;
      }

      if (initialWidth && !minWidth) {
        return getSizeInPixel(initialWidth);
      }

      if (!initialWidth && minWidth) {
        return getSizeInPixel(minWidth!);
      }

      if (initialWidth && minWidth) {
        return Math.max(getSizeInPixel(initialWidth) ?? 0, getSizeInPixel(minWidth!) ?? 0);
      }
    }
    return 'auto';
  }, [ctx.orientation, initialWidth, minWidth, getSizeInPixel]);

  const getInitialHorizontalSize = useCallback(() => {
    if (ctx.orientation === 'horizontal') {
      const currentHeight = localRef.current?.getBoundingClientRect().height ?? 0;

      if (!initialHeight && !minHeight) {
        return currentHeight;
      }

      if (initialHeight && !minHeight) {
        return getSizeInPixel(initialHeight);
      }

      if (!initialHeight && minHeight) {
        return getSizeInPixel(minHeight!);
      }

      if (initialHeight && minHeight) {
        return Math.max(getSizeInPixel(initialHeight) ?? 0, getSizeInPixel(minHeight!) ?? 0);
      }
    }
    return 'auto';
  }, [ctx.orientation, initialHeight, minHeight, getSizeInPixel]);

  // Capture the initial sizes and apply them to the DOM on mount
  useEffect(() => {
    initialWidthRef.current = getInitialVerticalSize() ?? null;
    initialHeightRef.current = getInitialHorizontalSize() ?? null;

    if (localRef.current) {
      localRef.current.style.width = withPx(getInitialVerticalSize() ?? 'auto');
      localRef.current.style.height = withPx(getInitialHorizontalSize() ?? 'auto');
    }
  }, [getInitialVerticalSize, getInitialHorizontalSize]);

  // Re-apply sizes when orientation or size-related props change. A collapsed pane stays collapsed
  // (a layout stored from `onResizeEnd` writes its collapsed size back into `initialWidth`, and a
  // breakpoint can change a size right after a collapse on mount), on the axis of the new
  // orientation, where `expand()` opens it at its initial size.
  const appliedOrientationRef = useRef(ctx.orientation);
  useEffect(() => {
    // Reset drag state when props change (user changed breakpoint or prop values)
    hasBeenDraggedRef.current = false;
    dragRatioRef.current = null;

    const newWidth = getInitialVerticalSize();
    const newHeight = getInitialHorizontalSize();

    initialWidthRef.current = newWidth ?? null;
    initialHeightRef.current = newHeight ?? null;

    const orientationChanged = appliedOrientationRef.current !== ctx.orientation;
    appliedOrientationRef.current = ctx.orientation;

    if (!localRef.current) {
      return;
    }

    localRef.current.style.width = withPx(newWidth ?? 'auto');
    localRef.current.style.height = withPx(newHeight ?? 'auto');

    if (collapsedRef.current) {
      const axis = ctx.orientation === 'vertical' ? 'width' : 'height';
      const collapsedPx = getCollapsedPx(axis);
      if (orientationChanged) {
        const initialPx = axis === 'width' ? newWidth : newHeight;
        preCollapseSizeRef.current =
          typeof initialPx === 'number' && initialPx > collapsedPx ? initialPx : undefined;
      }
      localRef.current.style[axis] = `${collapsedPx}px`;
    }
  }, [getInitialVerticalSize, getInitialHorizontalSize]);

  // A collapsed pane follows its collapsedSize when that changes (a new value, a breakpoint), and
  // the neighbour that took its space absorbs the difference, through the resizer `collapse()`
  // picks. A layout effect, so it runs before the resizers' passive relinking drops their links,
  // and before paint. An orientation change is left to the reset effect above, which runs after it.
  useIsomorphicEffect(() => {
    if (
      !collapsedRef.current ||
      !localRef.current ||
      appliedOrientationRef.current !== ctx.orientation
    ) {
      return;
    }

    const axis = ctx.orientation === 'vertical' ? 'width' : 'height';
    const size = `${getCollapsedPx(axis)}px`;
    if (localRef.current.style[axis] === size) {
      return;
    }

    const resizers = getPaneInternals(handle)?.resizers;
    if (!resizers?.before?.run('after', 'rail') && !resizers?.after?.run('before', 'rail')) {
      localRef.current.style[axis] = size;
    }
  }, [collapsed, collapsedSize, ctx.orientation]);

  // Container resize tracking: recalculate percentage-based sizes
  useEffect(() => {
    if (!ctx.containerSize || !localRef.current) {
      return;
    }

    const { width: containerWidth, height: containerHeight } = ctx.containerSize;

    // Skip if container hasn't actually been measured yet
    if (containerWidth === 0 && containerHeight === 0) {
      return;
    }

    // Skip the initial measurement (let the mount effect handle it)
    if (!prevContainerSizeRef.current) {
      prevContainerSizeRef.current = { width: containerWidth, height: containerHeight };
      return;
    }

    // Skip if container size hasn't meaningfully changed (threshold of 1px)
    const prevSize = prevContainerSizeRef.current;
    const widthChanged = Math.abs(containerWidth - prevSize.width) > 1;
    const heightChanged = Math.abs(containerHeight - prevSize.height) > 1;

    if (!widthChanged && !heightChanged) {
      return;
    }

    prevContainerSizeRef.current = { width: containerWidth, height: containerHeight };

    // A collapsed pane keeps its collapsed size, recomputed for a percentage; a grow one too, as
    // it is out of the flex layout while collapsed
    if (collapsedRef.current) {
      const axis = ctx.orientation === 'vertical' ? 'width' : 'height';
      if (axis === 'width' ? widthChanged : heightChanged) {
        localRef.current.style[axis] = `${getCollapsedPx(axis)}px`;
      }
      return;
    }

    // Don't recalculate for grow panes — they flex automatically
    if (grow) {
      return;
    }

    if (ctx.orientation === 'vertical' && widthChanged) {
      if (hasBeenDraggedRef.current && dragRatioRef.current !== null) {
        // Preserve the drag ratio on container resize, clamped to min/max constraints
        const minPx = getSizeInPixel(minWidth);
        const maxPx = getSizeInPixel(maxWidth);
        let newWidth = dragRatioRef.current * containerWidth;
        if (minPx !== undefined) {
          newWidth = Math.max(newWidth, minPx);
        }
        if (maxPx !== undefined) {
          newWidth = Math.min(newWidth, maxPx);
        }
        localRef.current.style.width = `${newWidth}px`;
      } else if (isPercentageValue(initialWidth)) {
        // Recalculate percentage-based size
        const newWidth = getSizeInPixel(initialWidth);
        if (newWidth !== undefined) {
          const minPx = getSizeInPixel(minWidth);
          const maxPx = getSizeInPixel(maxWidth);
          let finalWidth = newWidth;
          if (minPx !== undefined) {
            finalWidth = Math.max(finalWidth, minPx);
          }
          if (maxPx !== undefined) {
            finalWidth = Math.min(finalWidth, maxPx);
          }
          localRef.current.style.width = `${finalWidth}px`;
        }
      }
    }

    if (ctx.orientation === 'horizontal' && heightChanged) {
      if (hasBeenDraggedRef.current && dragRatioRef.current !== null) {
        // Preserve the drag ratio on container resize, clamped to min/max constraints
        const minPx = getSizeInPixel(minHeight);
        const maxPx = getSizeInPixel(maxHeight);
        let newHeight = dragRatioRef.current * containerHeight;
        if (minPx !== undefined) {
          newHeight = Math.max(newHeight, minPx);
        }
        if (maxPx !== undefined) {
          newHeight = Math.min(newHeight, maxPx);
        }
        localRef.current.style.height = `${newHeight}px`;
      } else if (isPercentageValue(initialHeight)) {
        // Recalculate percentage-based size
        const newHeight = getSizeInPixel(initialHeight);
        if (newHeight !== undefined) {
          const minPx = getSizeInPixel(minHeight);
          const maxPx = getSizeInPixel(maxHeight);
          let finalHeight = newHeight;
          if (minPx !== undefined) {
            finalHeight = Math.max(finalHeight, minPx);
          }
          if (maxPx !== undefined) {
            finalHeight = Math.min(finalHeight, maxPx);
          }
          localRef.current.style.height = `${finalHeight}px`;
        }
      }
    }
  }, [
    ctx.containerSize,
    ctx.orientation,
    grow,
    initialWidth,
    initialHeight,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    collapsedSize,
    getSizeInPixel,
  ]);

  const getStyles = useStyles<SplitPaneFactory>({
    name: 'SplitPane',
    classes,
    props,
    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    varsResolver,
  });

  /**
   * Resets the pane to its initial size, restoring the width or height
   * captured on mount. Triggered by double-clicking the adjacent resizer.
   *
   * @param e - The originating mouse event from the resizer double-click
   */
  const resetInitialSize = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (!localRef.current) {
      return;
    }

    // Clear drag state on reset
    hasBeenDraggedRef.current = false;
    dragRatioRef.current = null;
    setCollapsed(false);

    if (ctx.orientation === 'vertical') {
      // Recalculate from current percentage if applicable
      const newSize = getInitialVerticalSize();
      initialWidthRef.current = newSize ?? null;
      localRef.current.style.width = withPx(newSize ?? 'auto');
    }

    if (ctx.orientation === 'horizontal') {
      // Recalculate from current percentage if applicable
      const newSize = getInitialHorizontalSize();
      initialHeightRef.current = newSize ?? null;
      localRef.current.style.height = withPx(newSize ?? 'auto');
    }

    if (onResetInitialSize) {
      onResetInitialSize(e);
    }
  };

  return (
    <Box
      ref={localRef}
      mod={{ orientation: ctx.orientation, collapsed }}
      {...others}
      {...getStyles('root')}
    >
      {children}
    </Box>
  );
});

SplitPane.classes = classes;
SplitPane.displayName = 'SplitPane';
