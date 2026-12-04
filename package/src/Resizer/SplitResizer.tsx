import {
  BoxProps,
  createVarsResolver,
  Factory,
  factory,
  getGradient,
  getRadius,
  getSize,
  MantineColor,
  MantineGradient,
  MantineRadius,
  MantineSize,
  MantineSpacing,
  MantineTheme,
  parseThemeColor,
  StyleProp,
  StylesApiProps,
  UnstyledButton,
  useProps,
  useStyles,
  type MantineBreakpoint,
} from '@mantine/core';
import { clamp } from '@mantine/hooks';
import React, { CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useResponsiveValue } from '../hooks/use-responsive-value';
import { useSplitResizerOrientation } from '../hooks/use-split-resizer-orientation';
import {
  getPaneInternals,
  type SplitResizerAction,
  type SplitResizerLink,
} from '../Pane/pane-internals';
import type { SPLIT_PANE_SIZE, SplitPaneHandlers } from '../Pane/SplitPane';
import { useSplitContext } from '../Split.context';
import type { ResponsiveValue } from '../types';
import {
  getExpandSize,
  getKeyboardDelta,
  pickCollapseSide,
  resolveCollapse,
  endsCollapsed,
} from './collapse';
import {
  calculateSnappedPaneSizes,
  DEFAULT_SNAP_TOLERANCE,
  normalizeSnapPoints,
  type SnapPointValue,
  type SnapReference,
} from './snap';
import classes from './SplitResizer.module.css';

export type SplitResizerStylesNames = 'root';

export type SplitResizerVariant =
  | 'default'
  | 'filled'
  | 'outline'
  | 'transparent'
  | 'gradient'
  | 'dotted'
  | 'dashed';

export type SplitResizerCssVariables = {
  root:
    | '--split-resizer-size'
    | '--split-resizer-color'
    | '--split-resizer-hover-color'
    | '--split-resizer-radius'
    | '--split-resizer-opacity'
    | '--split-resizer-knob-size'
    | '--split-resizer-knob-opacity'
    | '--split-resizer-knob-radius'
    | '--split-resizer-knob-color'
    | '--split-resizer-knob-hover-color'
    | '--split-resizer-spacing'
    | '--split-resizer-cursor-vertical'
    | '--split-resizer-cursor-horizontal';
};

export type SplitResizerOrientationValue = 'horizontal' | 'vertical';

export type SplitResizerOrientation =
  | SplitResizerOrientationValue
  | Partial<Record<MantineBreakpoint | (string & {}), SplitResizerOrientationValue>>;

export interface SplitResizerContextProps {
  /** Split orientation, `'vertical'` by default */
  orientation?: SplitResizerOrientation;

  /** Resizer opacity */
  opacity?: StyleProp<React.CSSProperties['opacity']>;

  /** Resizer size. Accepts a static value or a responsive breakpoint map. */
  size?: ResponsiveValue<MantineSize | number | (string & {})>;

  /** Resizer radius */
  radius?: MantineRadius;

  /** Key of `theme.colors` or any valid CSS color value, by default value depends on color scheme */
  color?: MantineColor;

  /** Highlight color on hover */
  hoverColor?: MantineColor;

  /** Display knob on hover */
  withKnob?: boolean;

  /** Always display knob */
  knobAlwaysOn?: boolean;

  /** Knob size. Accepts a static value or a responsive breakpoint map. */
  knobSize?: ResponsiveValue<MantineSize | number | (string & {})>;

  /** Knob opacity */
  knobOpacity?: number | string;

  /** Knob radius */
  knobRadius?: MantineRadius;

  /** Knob color */
  knobColor?: MantineColor;

  /** Knob hover color */
  knobHoverColor?: MantineColor;

  /** Spacing between resizer and pane. Accepts a static value or a responsive breakpoint map. */
  spacing?: ResponsiveValue<MantineSpacing>;

  /** Keyboard step, default is 8 */
  step?: number;

  /** Keyboard step when shift is pressed, default is 64 */
  shiftStep?: number;

  /**
   * Snap pane size to the nearest listed value during active resizing.
   * Accepts numbers (pixels) and percentage strings (e.g. `'50%'`, relative to the combined size
   * of the two adjacent panes). Supports a Mantine breakpoint map for responsive snap sets.
   */
  snapPoints?: ResponsiveValue<SnapPointValue[]>;

  /** Maximum distance in pixels from a snap point before snapping is applied. Default `10`. */
  snapTolerance?: number;

  /**
   * Reference pane used to interpret `snapPoints`.
   * `'before'` (default): each value is the pixel size of the pane that precedes the resizer.
   * `'after'`: each value is the pixel size of the pane that follows the resizer.
   */
  snapFrom?: SnapReference;

  /** The CSS cursor property for vertical orientation */
  cursorVertical?: CSSProperties['cursor'];

  /** The CSS cursor property for horizontal orientation */
  cursorHorizontal?: CSSProperties['cursor'];

  /** Gradient configuration used when `variant="gradient"`, default value is `theme.defaultGradient` */
  gradient?: MantineGradient;

  /** Gradient configuration used when `variant="gradient"` and `hover` is set, default value is `theme.defaultGradient` */
  hoverGradient?: MantineGradient;

  /**
   * Locks the resizer: no dragging, keyboard resizing, double-click reset, snap or collapse, and
   * none of the resize events. It leaves the tab order and carries `aria-disabled` and
   * `data-disabled`. A pane's own `collapse()` / `expand()` still work. `false` by default
   */
  disabled?: boolean;
}

/** Dimensions of both adjacent panes reported during and after a resize operation */
export type SPLIT_PANE_RESIZE_SIZES = {
  /** Dimensions of the pane before (left or top of) the resizer */
  beforePane: {
    width: number;
    height: number;
  };
  /** Dimensions of the pane after (right or bottom of) the resizer */
  afterPane: {
    width: number;
    height: number;
  };
};

export interface SplitResizerBaseProps extends SplitResizerContextProps {
  /**
   * Custom content rendered inside the resizer button. Useful for adding
   * an icon or a label next to the default knob. Already supported at
   * runtime via the underlying `UnstyledButton`; this prop just makes it
   * visible to TypeScript.
   */
  children?: React.ReactNode;

  /** Event called when resizer is double-clicked */
  onDoubleClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;

  /** Event called when a resize operation begins (mouse down / touch start) */
  onResizeStart?: () => void;

  /**
   * Event called continuously while panes are being resized (mouse move / touch move).
   * Also fires once on a double-click reset with the post-reset pane sizes.
   */
  onResizing?: (sizes: SPLIT_PANE_RESIZE_SIZES) => void;

  /**
   * Event called when a resize operation ends. Fires after mouse up,
   * touch end, and also after a double-click reset with the post-reset
   * pane sizes.
   */
  onResizeEnd?: (sizes: SPLIT_PANE_RESIZE_SIZES) => void;

  /**
   * Event called when the active snap point changes during resizing.
   * Receives the resolved pixel value of the current snap point (expressed in the
   * `snapFrom` reference), or `null` when the resizer leaves any snap zone.
   * Fired once on enter and once on exit, not on every pointer tick.
   */
  onSnap?: (point: number | null) => void;
}

export interface SplitResizerProps
  extends BoxProps, SplitResizerBaseProps, StylesApiProps<SplitResizerFactory> {
  /**
   * The before (left | up) componentRef
   * @access private
   * */
  __beforeRef?: React.RefObject<(HTMLDivElement & SplitPaneHandlers) | null>;

  /**
   * The after (right | down) componentRef
   * @access private
   * */
  __afterRef?: React.RefObject<(HTMLDivElement & SplitPaneHandlers) | null>;
}

export type SplitResizerFactory = Factory<{
  props: SplitResizerProps;
  ref: HTMLButtonElement;
  stylesNames: SplitResizerStylesNames;
  vars: SplitResizerCssVariables;
  variant: SplitResizerVariant;
}>;

const varsResolver = createVarsResolver<SplitResizerFactory>(
  (
    theme,
    {
      size,
      opacity,
      radius,
      color,
      hoverColor,
      knobSize,
      knobOpacity,
      knobRadius,
      knobColor,
      knobHoverColor,
      withKnob,
      knobAlwaysOn,
      spacing,
      variant,
      cursorVertical,
      cursorHorizontal,
      gradient,
      hoverGradient,
    }
  ) => {
    const knobVariant = variant === 'dotted' || variant === 'dashed';

    const forceKnobOpacityValue =
      withKnob && knobAlwaysOn && !knobVariant ? (knobOpacity as string) : '0';

    const colors = variantColorResolver({
      color,
      hover: hoverColor,
      knob: knobColor,
      hoverKnob: knobHoverColor,
      theme,
      gradient,
      hoverGradient,
      variant: variant || 'filled',
    });

    return {
      root: {
        '--split-resizer-size': getSize(size, 'split-resizer-size'),
        '--split-resizer-color': colors.color,
        '--split-resizer-hover-color': colors.hover,
        '--split-resizer-radius': getRadius(radius),
        '--split-resizer-opacity': opacity !== undefined ? (opacity as string) : '1',
        '--split-resizer-knob-size': getSize(knobSize, 'split-resizer-knob-size'),
        '--split-resizer-knob-opacity': forceKnobOpacityValue,
        '--split-resizer-knob-hover-opacity': withKnob || knobVariant ? '1' : '0',
        '--split-resizer-knob-radius': getRadius(knobRadius),
        '--split-resizer-knob-color': colors.knob,
        '--split-resizer-knob-hover-color': colors.hoverKnob,
        '--split-resizer-spacing': getSize(spacing, 'split-resizer-spacing'),
        '--split-resizer-cursor-vertical': cursorVertical || 'col-resize',
        '--split-resizer-cursor-horizontal': cursorHorizontal || 'row-resize',
      },
    };
  }
);

interface SplitResizerVariantColorsResolverInput {
  color: MantineColor | undefined;
  hover: MantineColor | undefined;
  knob: MantineColor | undefined;
  hoverKnob: MantineColor | undefined;
  theme: MantineTheme;
  variant: string;
  gradient?: MantineGradient;
  hoverGradient?: MantineGradient;
}

interface SplitResizerVariantColorResolverResult {
  color?: string;
  hover?: string;
  knob?: string;
  hoverKnob?: string;
  border?: string;
}

type SplitResizerVariantColorsResolver = (
  input: SplitResizerVariantColorsResolverInput
) => SplitResizerVariantColorResolverResult;

const variantColorResolver: SplitResizerVariantColorsResolver = ({
  color,
  hover,
  knob,
  hoverKnob,
  theme,
  variant,
  gradient,
  hoverGradient,
}: SplitResizerVariantColorsResolverInput): SplitResizerVariantColorResolverResult => {
  const parsedColor = color ? parseThemeColor({ color, theme }).value : undefined;
  const parsedHover = hover ? parseThemeColor({ color: hover, theme }).value : undefined;
  const parsedKnob = knob ? parseThemeColor({ color: knob, theme }).value : undefined;
  const parsedHoverKnob = hoverKnob
    ? parseThemeColor({ color: hoverKnob, theme }).value
    : undefined;

  const colors = {
    color: parsedColor,
    hover: parsedHover,
    knob: parsedKnob,
    hoverKnob: parsedHoverKnob,
  };

  if (variant === 'gradient') {
    colors.color = getGradient(gradient, theme);
    colors.hover = getGradient(hoverGradient || gradient, theme);
  }

  return colors;
};

/** The point of a mouse event, or the first touch of a touch event */
function getPoint(event: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent) {
  return 'touches' in event ? event.touches[0] : event;
}

export const defaultProps: Partial<SplitResizerContextProps> = {
  orientation: 'vertical',
  opacity: 0.8,
  size: 'sm',
  radius: 'xs',
  withKnob: false,
  knobAlwaysOn: true,
  knobSize: 'sm',
  knobOpacity: 0.5,
  knobRadius: 'sm',
  knobColor: 'white',
  knobHoverColor: 'white',
  spacing: 'xs',
  step: 8,
  shiftStep: 64,
  snapPoints: [],
  snapTolerance: DEFAULT_SNAP_TOLERANCE,
  snapFrom: 'before',
  cursorVertical: 'col-resize',
  cursorHorizontal: 'row-resize',
  disabled: false,
};

export const SplitResizer = factory<SplitResizerFactory>((_props) => {
  const ctx = useSplitContext();
  // Omit context-only fields that should not leak to DOM via ...rest
  const { containerSize: _containerSize, ...ctxResizerProps } = ctx || {};
  const props = useProps('SplitResizer', { ...defaultProps, ...ctxResizerProps }, _props);

  const {
    orientation: propOrientation,
    opacity,
    size,
    radius,
    withKnob,
    knobAlwaysOn,
    knobSize,
    knobOpacity,
    knobRadius,
    knobColor,
    knobHoverColor,
    spacing,
    step,
    shiftStep,
    snapPoints,
    snapTolerance,
    snapFrom,
    cursorVertical,
    cursorHorizontal,
    color,
    hoverColor,
    variant,
    gradient,
    hoverGradient,
    disabled,

    onResizeStart,
    onResizing,
    onResizeEnd,
    onSnap,
    onDoubleClick,
    __beforeRef: beforeRef,
    __afterRef: afterRef,

    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    mod,
    ...rest
  } = props;

  const orientation = useSplitResizerOrientation(propOrientation ?? 'vertical');

  // Resolve responsive values to scalars for the current viewport,
  // falling back to default props if the responsive value is undefined
  const resolvedSize = useResponsiveValue(size) ?? defaultProps.size;
  const resolvedSpacing = useResponsiveValue(spacing) ?? defaultProps.spacing;
  const resolvedKnobSize = useResponsiveValue(knobSize) ?? defaultProps.knobSize;
  const resolvedSnapPoints = useResponsiveValue<SnapPointValue[]>(snapPoints, []);
  const normalizedSnap = useMemo(
    () => normalizeSnapPoints({ snapPoints: resolvedSnapPoints, snapTolerance }),
    [resolvedSnapPoints, snapTolerance]
  );
  const lastSnappedPointRef = useRef<number | null>(null);
  const isSnappingRef = useRef(false);
  const [isSnapping, setIsSnapping] = useState(false);

  const reportSnap = (snappedPoint: number | null) => {
    if (snappedPoint !== lastSnappedPointRef.current) {
      lastSnappedPointRef.current = snappedPoint;
      onSnap?.(snappedPoint);
    }
    const nextSnapping = snappedPoint !== null;
    if (nextSnapping !== isSnappingRef.current) {
      isSnappingRef.current = nextSnapping;
      setIsSnapping(nextSnapping);
    }
  };

  // Create resolved props for useStyles/varsResolver (needs scalar values)
  const resolvedProps = {
    ...props,
    size: resolvedSize,
    spacing: resolvedSpacing,
    knobSize: resolvedKnobSize,
  };

  const getStyles = useStyles<SplitResizerFactory>({
    name: 'SplitResizer',
    classes,
    props: resolvedProps as unknown as SplitResizerProps,
    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    varsResolver,
  });

  const containerRef = useRef<HTMLButtonElement>(null);

  const axis = orientation === 'vertical' ? 'width' : 'height';
  const crossAxis = axis === 'width' ? 'height' : 'width';

  // The sizes the panes had when the drag started: a pane the drag collapses expands back to it
  const dragStartSizesRef = useRef<{ before: number; after: number } | null>(null);
  // Where the pointer took hold of the resizer, from its centre: a drag is measured from that
  // point, so a press off the centre neither jumps the panes nor collapses a pane at its threshold
  const grabOffsetRef = useRef(0);

  // Ends the drag in progress, `null` when there is none: a resizer disabled mid-drag ends it
  const endDragRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (disabled) {
      endDragRef.current?.();
    }
  }, [disabled]);

  /** The two panes around the resizer, `null` until both are mounted */
  const getPanes = () => {
    const before = beforeRef?.current;
    const after = afterRef?.current;
    const beforePane = before?.splitPane;
    const afterPane = after?.splitPane;

    if (!before || !after || !beforePane || !afterPane) {
      return null;
    }

    return { before, after, beforePane, afterPane };
  };

  const getMin = (pane: SplitPaneHandlers) =>
    axis === 'width' ? pane.getMinWidth?.() : pane.getMinHeight?.();

  const getMax = (pane: SplitPaneHandlers) =>
    axis === 'width' ? pane.getMaxWidth?.() : pane.getMaxHeight?.();

  /** A pane's size along the split axis */
  const getSize = (pane: HTMLDivElement) => pane.getBoundingClientRect()[axis];

  /** A pane's size, with `size` along the split axis and the measured size across it */
  const toPaneSize = (pane: HTMLDivElement, size: number) =>
    ({ [axis]: size, [crossAxis]: pane.getBoundingClientRect()[crossAxis] }) as SPLIT_PANE_SIZE;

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

  /**
   * Moves the resizer by `delta` pixels along the split axis, enforcing each pane's min/max, the
   * snap points and the collapse thresholds. Used by both pointer drag and the arrow keys.
   *
   * @param delta - The pixel offset to apply (positive = move right or down)
   * @param mode - `pointer` follows the pointer; `keyboard` jumps over a collapsible pane's dead
   * zone, to open it or to collapse it
   */
  const processSize = (delta: number, mode: 'pointer' | 'keyboard') => {
    const panes = getPanes();
    if (!panes) {
      return;
    }

    const { before, after, beforePane, afterPane } = panes;
    const beforeSize = getSize(beforePane);
    const afterSize = getSize(afterPane);
    const beforeCollapse = getPaneInternals(before)?.getCollapse(axis);
    const afterCollapse = getPaneInternals(after)?.getCollapse(axis);

    const collapseInput = {
      beforeSize,
      afterSize,
      delta,
      before: beforeCollapse,
      after: afterCollapse,
    };
    const nextDelta =
      mode === 'keyboard'
        ? getKeyboardDelta({ ...collapseInput, beforeMin: getMin(before), afterMin: getMin(after) })
        : delta;
    const collapse = resolveCollapse({ ...collapseInput, delta: nextDelta });
    const nextSizes =
      collapse ??
      calculateSnappedPaneSizes({
        beforeSize,
        afterSize,
        delta: nextDelta,
        minBeforeSize: getMin(before),
        maxBeforeSize: getMax(before),
        minAfterSize: getMin(after),
        maxAfterSize: getMax(after),
        snapPoints: normalizedSnap.snapPoints,
        snapTolerance: normalizedSnap.snapTolerance,
        snapFrom,
      });

    reportSnap('snappedPoint' in nextSizes ? nextSizes.snappedPoint : null);

    const beforePaneSizes = toPaneSize(beforePane, nextSizes.beforeSize);
    const afterPaneSizes = toPaneSize(afterPane, nextSizes.afterSize);

    before.onResizing?.(beforePaneSizes);
    after.onResizing?.(afterPaneSizes);

    onResizing?.({
      beforePane: beforePaneSizes,
      afterPane: afterPaneSizes,
    });

    beforePane.style[axis] = `${nextSizes.beforeSize}px`;
    afterPane.style[axis] = `${nextSizes.afterSize}px`;

    const startSizes = mode === 'pointer' ? dragStartSizesRef.current : null;
    syncCollapsed(
      before,
      collapse?.side === 'before' || endsCollapsed(beforeCollapse, nextSizes.beforeSize),
      startSizes?.before ?? beforeSize,
      beforeCollapse?.collapsedSize
    );
    syncCollapsed(
      after,
      collapse?.side === 'after' || endsCollapsed(afterCollapse, nextSizes.afterSize),
      startSizes?.after ?? afterSize,
      afterCollapse?.collapsedSize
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

    onResizing?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });
    onResizeEnd?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });

    // After a reset, `notify*` skips the drag bookkeeping: the pane's `onResizeEnd` handle would
    // re-mark the pane as dragged (storing `dragRatioRef`) and undo the reset on the next
    // container resize. A collapse or an expansion wants that bookkeeping, as a drag does.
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

  // Panes reach this resizer through the link, for their `collapse()` / `expand()` handlers. It is
  // relinked after every commit, with that render's `runCollapse`: a pane can be replaced without
  // its ref object changing.
  useEffect(() => {
    const link: SplitResizerLink = { run: runCollapse };
    const beforeInternals = getPaneInternals(beforeRef?.current);
    const afterInternals = getPaneInternals(afterRef?.current);

    if (beforeInternals) {
      beforeInternals.resizers.after = link;
    }
    if (afterInternals) {
      afterInternals.resizers.before = link;
    }

    return () => {
      if (beforeInternals?.resizers.after === link) {
        beforeInternals.resizers.after = undefined;
      }
      if (afterInternals?.resizers.before === link) {
        afterInternals.resizers.before = undefined;
      }
    };
  });

  /**
   * The pane Enter (any collapsible pane) or a double-click (one with `collapseOnDoubleClick`)
   * toggles, `null` when neither pane takes it
   */
  const pickToggleSide = (trigger: 'enter' | 'doubleClick') => {
    const panes = getPanes();
    if (!panes) {
      return null;
    }

    const candidate = (pane: SplitPaneHandlers, element: HTMLDivElement) => {
      const settings = getPaneInternals(pane)?.getCollapse(axis);

      return {
        candidate: !!settings && (trigger === 'enter' || settings.onDoubleClick),
        collapsed: !!settings?.collapsed,
        size: getSize(element),
      };
    };

    return pickCollapseSide(
      candidate(panes.before, panes.beforePane),
      candidate(panes.after, panes.afterPane)
    );
  };

  /**
   * Initiates a resize operation. Disables text selection on the document,
   * attaches the appropriate move/end listeners, fires `onResizeStart` on
   * both the resizer and the adjacent panes, and overrides the body cursor.
   *
   * @param event - The originating mousedown or touchstart event
   */
  const handleStart = (
    event: React.MouseEvent<HTMLButtonElement> | React.TouchEvent<HTMLButtonElement>
  ) => {
    if (disabled) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const panes = getPanes();
    dragStartSizesRef.current = panes
      ? { before: getSize(panes.beforePane), after: getSize(panes.afterPane) }
      : null;
    const point = getPoint(event);
    const grabOffset = point ? getPointerOffset(point) : 0;
    grabOffsetRef.current = Number.isFinite(grabOffset) ? grabOffset : 0;

    document.body.style.userSelect = 'none';
    document.body.style.webkitUserSelect = 'none';

    if (event.type === 'mousedown') {
      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', handleMouseUp);
      endDragRef.current = handleMouseUp;
    }

    if (event.type === 'touchstart') {
      document.addEventListener('touchmove', handleMove);
      document.addEventListener('touchend', handleTouchEnd);
      endDragRef.current = handleTouchEnd;
    }

    onResizeStart?.();
    beforeRef?.current?.onResizeStart?.();
    afterRef?.current?.onResizeStart?.();

    document.body.style.cursor =
      (orientation === 'vertical' ? cursorVertical : cursorHorizontal) ?? '';
  };

  /** The pointer's distance from the resizer's centre along the split axis */
  const getPointerOffset = (point: { clientX: number; clientY: number }) => {
    const container = containerRef.current!;
    const computedStyle = window.getComputedStyle(container);
    const rect = container.getBoundingClientRect();

    if (orientation === 'vertical') {
      return point.clientX - rect.left - parseFloat(computedStyle.getPropertyValue('width')) / 2;
    }

    return point.clientY - rect.top - parseFloat(computedStyle.getPropertyValue('height')) / 2;
  };

  /**
   * Processes pointer movement during a resize, computing the delta from the
   * point where the resizer was taken hold of and delegating to `processSize`.
   * Exits gracefully if adjacent pane refs are unavailable.
   *
   * @param event - The native mousemove or touchmove event
   */
  const handleMove = (event: MouseEvent | TouchEvent) => {
    if (!beforeRef?.current || !afterRef?.current) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    return processSize(getPointerOffset(getPoint(event)) - grabOffsetRef.current, 'pointer');
  };

  /**
   * The end of a drag, shared by mouse and touch: resets the body cursor and fires `onResizeEnd`
   * on the resizer and both adjacent panes with their final dimensions.
   */
  const finishDrag = () => {
    document.body.style.cursor = 'initial';
    dragStartSizesRef.current = null;
    endDragRef.current = null;

    const panes = getPanes();
    if (!panes) {
      return;
    }

    const beforePaneSizes = measurePane(panes.beforePane);
    const afterPaneSizes = measurePane(panes.afterPane);

    onResizeEnd?.({ beforePane: beforePaneSizes, afterPane: afterPaneSizes });
    panes.before.onResizeEnd?.(beforePaneSizes);
    panes.after.onResizeEnd?.(afterPaneSizes);
  };

  /** Ends a mouse-initiated resize: re-enables text selection and removes the document listeners */
  const handleMouseUp = () => {
    if (!beforeRef?.current || !afterRef?.current) {
      return;
    }

    document.body.style.userSelect = 'initial';
    document.body.style.webkitUserSelect = 'initial';

    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('mouseup', handleMouseUp);

    finishDrag();
  };

  /** Ends a touch-initiated resize: removes the document listeners */
  const handleTouchEnd = () => {
    if (!beforeRef?.current || !afterRef?.current) {
      return;
    }

    document.removeEventListener('touchmove', handleMove);
    document.removeEventListener('touchend', handleTouchEnd);

    finishDrag();
  };

  /**
   * Handles keyboard-driven resizing. Arrow Left/Right resize in vertical
   * orientation, Arrow Up/Down in horizontal orientation. Holding Shift
   * uses the larger `shiftStep` increment. Enter collapses or expands an
   * adjacent collapsible pane. Escape blurs the resizer.
   *
   * @param event - The React keyboard event
   */
  const handleKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || containerRef.current !== document.activeElement) {
      return;
    }

    const code = event.nativeEvent.code;

    const arrowLeftRight = code === 'ArrowRight' || code === 'ArrowLeft';
    const arrowUpDown = code === 'ArrowUp' || code === 'ArrowDown';

    const delta = (event.shiftKey ? shiftStep : step) ?? 8;

    if (orientation === 'vertical' && arrowLeftRight) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = code === 'ArrowRight' ? 1 : -1;
      return processSize(delta * deltaSign, 'keyboard');
    }

    if (orientation === 'horizontal' && arrowUpDown) {
      event.preventDefault();
      event.stopPropagation();

      const deltaSign = code === 'ArrowDown' ? 1 : -1;
      return processSize(delta * deltaSign, 'keyboard');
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
      containerRef.current?.blur();
    }
  };

  /**
   * Resets both adjacent panes to their initial sizes, or toggles a pane
   * set to `collapseOnDoubleClick`, then fires the `onDoubleClick` callback.
   * A disabled resizer only fires the callback.
   *
   * @param e - The originating double-click mouse event
   */
  const handleDoubleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (!disabled) {
      const side = pickToggleSide('doubleClick');

      if (side) {
        runCollapse(side, 'toggle');
      } else {
        beforeRef?.current?.resetInitialSize?.(e);
        afterRef?.current?.resetInitialSize?.(e);

        // Report final sizes after reset
        reportSizes(false);
      }
    }

    onDoubleClick?.(e);
  };

  return (
    <UnstyledButton
      ref={containerRef}
      mod={{ orientation, snapping: isSnapping, disabled }}
      onMouseDown={handleStart}
      onKeyDown={handleKeyUp}
      onTouchStart={handleStart}
      onDoubleClick={handleDoubleClick}
      aria-label="Resize"
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      {...getStyles('root', { variant: variant || 'default' })}
      {...rest}
    />
  );
});

SplitResizer.classes = classes;
SplitResizer.displayName = 'SplitResizer';
