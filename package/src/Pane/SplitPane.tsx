import {
  Box,
  BoxProps,
  createVarsResolver,
  Factory,
  factory,
  StylesApiProps,
  useProps,
  useStyles,
} from '@mantine/core';
import { useIsomorphicEffect } from '@mantine/hooks';
import React, { useEffect, useId, useImperativeHandle, useState } from 'react';
import {
  createPaneController,
  type PaneController,
  type PaneControllerOptions,
} from '../engine/pane-controller';
import { useResponsiveValue } from '../hooks/use-responsive-value';
import { SplitResizerVariant } from '../Resizer/SplitResizer';
import { useSplitContext } from '../Split.context';
import type { ResponsiveValue } from '../types';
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

  // What the resizer after the pane points at with `aria-controls`, unless the pane has its own id.
  // React's `useId`: Mantine's replaces its id after mounting.
  const id = useId();

  // The collapse state lives in the controller; this one renders `data-collapsed`
  const [collapsed, setCollapsed] = useState(false);

  const controllerOptions: PaneControllerOptions = {
    orientation: ctx.orientation === 'horizontal' ? 'horizontal' : 'vertical',
    grow,
    initialWidth,
    initialHeight,
    minWidth,
    minHeight,
    maxWidth,
    maxHeight,
    collapsible,
    collapseThreshold,
    collapsedSize,
    collapseOnDoubleClick,
    containerSize: ctx.containerSize,
    getControlledSize: () => ctx.engine.getControlledSize(controller.handle),
    onResizeStart,
    onResizing,
    onResizeEnd,
    onResetInitialSize,
    onCollapseChange,
    onCollapsedRender: setCollapsed,
  };
  const [controller]: [PaneController, unknown] = useState(() =>
    createPaneController(controllerOptions)
  );

  useIsomorphicEffect(() => controller.commit(controllerOptions));

  // Two receivers, attached separately: Split's ref changes when a sibling pane comes or goes,
  // and that must not detach and re-attach the consumer's. The handle is one object for the pane's
  // lifetime, so a callback ref that stores it in state (even an inline one) settles, as it would
  // with a DOM node.
  useImperativeHandle(ref as React.Ref<SplitPaneHandlers> | undefined, () => controller.handle, [
    controller,
  ]);
  useImperativeHandle(__splitRef, () => controller.handle, [controller]);

  // Apply the sizes on mount, and again when the orientation or a size setting changes (a new prop
  // value, a breakpoint)
  useEffect(
    () => controller.applyInitialSizes(),
    [controller, ctx.orientation, initialWidth, minWidth, initialHeight, minHeight]
  );

  // The resizers announce these sizes and limits; a breakpoint can change them without Split
  useEffect(
    () => ctx.engine.syncAria(),
    [
      ctx.engine,
      ctx.orientation,
      initialWidth,
      initialHeight,
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      collapsible,
      collapsedSize,
    ]
  );

  // A layout effect, so it runs before the resizers' passive relinking drops their links, and
  // before paint
  useIsomorphicEffect(
    () => controller.followCollapsedSize(),
    [controller, collapsed, collapsedSize, ctx.orientation]
  );

  useEffect(() => {
    if (ctx.containerSize) {
      controller.containerResized(ctx.containerSize);
    }
  }, [controller, ctx.containerSize]);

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

  return (
    <Box
      ref={controller.setElement}
      id={id}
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
