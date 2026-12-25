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
import { useIsomorphicEffect } from '@mantine/hooks';
import React, { CSSProperties, useEffect, useMemo, useState } from 'react';
import {
  createResizerController,
  type ResizerControllerOptions,
} from '../engine/resizer-controller';
import { useResponsiveValue } from '../hooks/use-responsive-value';
import { useSplitResizerOrientation } from '../hooks/use-split-resizer-orientation';
import type { SplitPaneHandlers } from '../Pane/SplitPane';
import { useSplitContext } from '../Split.context';
import type { ResponsiveValue } from '../types';
import {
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
   * Both follow the reading direction: in RTL, the pane that precedes the resizer is on its right.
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
  /** Dimensions of the pane before the resizer (left or top of it, right of it in RTL) */
  beforePane: {
    width: number;
    height: number;
  };
  /** Dimensions of the pane after the resizer (right or bottom of it, left of it in RTL) */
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
  const { containerSize: _containerSize, engine, ...ctxResizerProps } = ctx;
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
  const [isSnapping, setIsSnapping] = useState(false);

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

  const controllerOptions: ResizerControllerOptions = {
    engine,
    orientation,
    disabled,
    step,
    shiftStep,
    snap: normalizedSnap,
    snapFrom,
    cursorVertical,
    cursorHorizontal,
    getBefore: () => beforeRef?.current,
    getAfter: () => afterRef?.current,
    onResizeStart,
    onResizing,
    onResizeEnd,
    onSnap,
    onDoubleClick,
    onSnappingRender: setIsSnapping,
  };
  const [controller] = useState(() => createResizerController(controllerOptions));

  useIsomorphicEffect(() => controller.commit(controllerOptions));

  // Panes reach this resizer through the link, for their `collapse()` / `expand()` handlers. It is
  // relinked after every commit: a pane can be replaced without its ref object changing.
  useEffect(() => controller.link());

  // A layout effect, so Split's own effects find every resizer
  useIsomorphicEffect(() => engine.addResizer(controller), [engine, controller]);

  // A resizer disabled mid-drag ends the drag
  useEffect(() => {
    if (disabled) {
      controller.endDrag();
    }
  }, [controller, disabled]);

  // So does one that unmounts, or its listeners would stay on the document
  useEffect(() => () => controller.endDrag(), [controller]);

  return (
    <UnstyledButton
      ref={controller.setElement}
      mod={{ orientation, snapping: isSnapping, disabled }}
      {...controller.handlers}
      role="separator"
      aria-orientation={orientation}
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
