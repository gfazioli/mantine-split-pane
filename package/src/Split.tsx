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
import { useIsomorphicEffect, useMergedRef, useResizeObserver } from '@mantine/hooks';
import React, {
  cloneElement,
  isValidElement,
  useImperativeHandle,
  useMemo,
  useReducer,
  useState,
} from 'react';
import { SplitDynamic } from './Dynamic';
import type { SplitRedistribute } from './engine/move';
import {
  createSplitEngine,
  type SplitEngineOptions,
  type SplitHandlers,
} from './engine/split-engine';
import { useResponsiveValue } from './hooks/use-responsive-value';
import { useSplitResizerOrientation } from './hooks/use-split-resizer-orientation';
import { SplitPane, type SplitPaneHandlers } from './Pane/SplitPane';
import {
  defaultProps as splitPaneResizerDefaultProps,
  SplitResizer,
  type SplitResizerContextProps,
  type SplitResizerVariant,
} from './Resizer/SplitResizer';
import { SplitContextProvider } from './Split.context';
import classes from './Split.module.css';

export type SplitStylesNames = 'root';

/** Variant type for `Split`, mirrors `SplitResizerVariant` */
export type SplitVariant = SplitResizerVariant;

export type SplitCssVariables = {
  root: '--split-inline';
};

/**
 * Base props for the `Split` container. Extends `SplitResizerContextProps` so
 * that resizer configuration (variant, color, knob, etc.) set on `<Split>` is
 * automatically cascaded to all child `<Split.Resizer>` components via context.
 */
export interface SplitBaseProps extends SplitResizerContextProps {
  /** Render the split container as `inline-flex` instead of `flex` */
  inline?: boolean;

  /**
   * When `true`, `Split.Resizer` components are automatically inserted between
   * consecutive `Split.Pane` children, removing the need to add them manually.
   * Auto-inserted resizers inherit all resizer props from the parent `Split`.
   */
  autoResizers?: boolean;

  /**
   * How a resizer borrows space from the panes past its neighbour, with three panes or more.
   * `'none'` (default): only the two panes around it change size.
   * `'nearest'`: once its neighbour has nothing left to give, the space comes from the next pane.
   * `'equal'`: every pane the resizer moves towards gives an equal share.
   * A function returns the size of every pane in pixels; the snap points and the collapse
   * thresholds are then up to it. Dragging, the arrow keys, Home and End all follow it.
   */
  redistribute?: SplitRedistribute;

  /**
   * Controlled sizes along the split axis, one per pane in order: numbers in pixels or strings with
   * a CSS unit, within each pane's min and max. They stand in for `initialWidth` / `initialHeight`,
   * which a double-click still resets to. A resize that leaves them as they are is undone when it
   * ends, as in a controlled input.
   */
  sizes?: Array<number | string>;

  /**
   * Event called with the size of every pane in pixels when a change ends: a drag, a key, a
   * double-click, a collapse or an expansion, `setSizes()` or `resetAll()`. Not called when the
   * container resizes.
   */
  onSizesChange?: (sizes: number[]) => void;

  /** Event called with the size of every pane in pixels while a drag changes them */
  onSizesChanging?: (sizes: number[]) => void;

  /** Receives the imperative handlers of the whole split */
  splitRef?: React.Ref<SplitHandlers>;

  /** Split children — typically `Split.Pane` and `Split.Resizer` elements */
  children: React.ReactNode;
}

export interface SplitProps extends BoxProps, SplitBaseProps, StylesApiProps<SplitFactory> {}

export type SplitFactory = Factory<{
  props: SplitProps;
  defaultComponent: 'div';
  ref: HTMLDivElement;
  stylesNames: SplitStylesNames;
  vars: SplitCssVariables;
  variant: SplitVariant;
  staticComponents: {
    Pane: typeof SplitPane;
    Resizer: typeof SplitResizer;
    Dynamic: typeof SplitDynamic;
  };
}>;

const defaultProps: Partial<SplitProps> = {
  inline: false,
  autoResizers: false,
  redistribute: 'none',
  ...splitPaneResizerDefaultProps,
};

const varsResolver = createVarsResolver<SplitFactory>((_, { inline }) => ({
  root: {
    '--split-inline': inline ? 'inline-flex' : 'flex',
  },
}));

export const Split = factory<SplitFactory>((_props) => {
  const { ref, ...restProps } = _props as typeof _props & { ref?: React.Ref<HTMLDivElement> };
  const props = useProps('Split', defaultProps, restProps);
  const {
    inline,
    autoResizers,
    redistribute,
    sizes,
    onSizesChange,
    onSizesChanging,
    splitRef,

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

    classNames,
    style,
    styles,
    unstyled,
    vars,
    mod,
    children,
    className,
    ...others
  } = props;

  const orientation = useSplitResizerOrientation(propOrientation ?? 'vertical');

  // Resolve responsive resizer props to scalars before passing to context,
  // falling back to SplitResizer default props if the responsive value is undefined
  const resolvedSize = useResponsiveValue(size) ?? splitPaneResizerDefaultProps.size;
  const resolvedSpacing = useResponsiveValue(spacing) ?? splitPaneResizerDefaultProps.spacing;
  const resolvedKnobSize = useResponsiveValue(knobSize) ?? splitPaneResizerDefaultProps.knobSize;

  const [resizeObserverRef, containerRect] = useResizeObserver();
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Update containerSize when the ResizeObserver reports a change
  React.useEffect(() => {
    if (containerRect.width > 0 || containerRect.height > 0) {
      setContainerSize({ width: containerRect.width, height: containerRect.height });
    }
  }, [containerRect.width, containerRect.height]);

  const getStyles = useStyles<SplitFactory>({
    name: 'Split',
    props,
    classes,
    className,
    style,
    classNames,
    styles,
    unstyled,
    vars,
    varsResolver,
  });

  // Create refs based on children count using useMemo to avoid hook count mismatch
  const childrenCount = React.Children.count(children);
  const childRefs = useMemo(
    () =>
      Array.from({ length: childrenCount }, () =>
        React.createRef<HTMLDivElement & SplitPaneHandlers>()
      ),
    [childrenCount]
  );

  let clonedChildren: React.ReactNode[];
  // The panes among the children, in order
  const paneRefs: Array<React.RefObject<(HTMLDivElement & SplitPaneHandlers) | null>> = [];

  // Auto-insert resizers between panes
  if (autoResizers) {
    const elementsWithResizers: React.ReactNode[] = [];
    let resizerIndex = 0;
    let paneIndex = 0;

    // First pass: collect only panes and assign refs
    React.Children.forEach(children as React.ReactNode[], (child, index) => {
      if (isValidElement(child) && child.type === SplitPane) {
        const ref = childRefs[index];
        paneRefs.push(ref);

        elementsWithResizers.push(
          cloneElement(child as React.ReactElement<any>, {
            key: child.key ?? `pane-${paneIndex}`,
            __splitRef: ref,
          })
        );

        paneIndex++;
      }
    });

    // Second pass: insert resizers between panes
    const finalElements: React.ReactNode[] = [];
    elementsWithResizers.forEach((pane, index) => {
      finalElements.push(pane);

      // Add resizer after each pane except the last one
      if (index < elementsWithResizers.length - 1) {
        const beforeRef = paneRefs[index];
        const afterRef = paneRefs[index + 1];

        finalElements.push(
          <SplitResizer
            key={`auto-resizer-${resizerIndex++}`}
            __beforeRef={beforeRef}
            __afterRef={afterRef}
          />
        );
      }
    });

    clonedChildren = finalElements;
  } else {
    // Normal mode: manual resizers
    clonedChildren = (React.Children.map(children as React.ReactNode[], (child, index) => {
      if (isValidElement(child)) {
        if (child.type === SplitResizer) {
          const beforeRef = childRefs[index - 1];
          const afterRef = childRefs[index + 1];

          return cloneElement(child as React.ReactElement<any>, {
            __beforeRef: beforeRef,
            __afterRef: afterRef,
          });
        } else if (child.type === SplitPane) {
          paneRefs.push(childRefs[index]);
          // `__splitRef`, not `ref`: a `ref` here would replace the one the consumer set on the pane
          return cloneElement(child as React.ReactElement<any>, {
            __splitRef: childRefs[index],
          });
        }
        return child;
      }
      return child;
    }) ?? []) as React.ReactNode[];
  }

  const [settleCount, settle] = useReducer((count: number) => count + 1, 0);
  const engineOptions: SplitEngineOptions = {
    orientation,
    redistribute,
    getPanes: () => paneRefs.map((paneRef) => paneRef.current),
    sizes,
    onSizesChange,
    onSizesChanging,
    onSettle: settle,
  };
  const [engine] = useState(() => createSplitEngine(engineOptions));

  // Merge the external forwarded ref with the ResizeObserver ref and the engine's
  const mergedRef = useMergedRef(
    ref as React.Ref<HTMLDivElement>,
    resizeObserverRef,
    engine.setContainer
  );

  useIsomorphicEffect(() => engine.commit(engineOptions));

  // The key, not the array: `sizes={[300, 500]}` is a new one on every render
  const sizesKey = sizes && JSON.stringify(sizes);
  useIsomorphicEffect(
    () => engine.applyControlledSizes(),
    [engine, sizesKey, settleCount, childrenCount]
  );

  useImperativeHandle(splitRef, () => engine.handlers, [engine]);

  // After the panes' own effects, which set their sizes
  React.useEffect(() => engine.syncAria());

  return (
    <SplitContextProvider
      value={{
        engine,
        orientation,
        size: resolvedSize,
        opacity,
        radius,
        color,
        hoverColor,
        knobSize: resolvedKnobSize,
        knobOpacity,
        knobRadius,
        knobColor,
        knobHoverColor,
        variant: variant as SplitResizerVariant,
        withKnob,
        knobAlwaysOn,
        spacing: resolvedSpacing,
        step,
        shiftStep,
        snapPoints,
        snapTolerance,
        snapFrom,
        cursorVertical,
        cursorHorizontal,
        gradient,
        hoverGradient,
        disabled,
        containerSize,
      }}
    >
      <Box ref={mergedRef} mod={{ orientation }} {...getStyles('root')} {...others}>
        {clonedChildren}
      </Box>
    </SplitContextProvider>
  );
});

Split.classes = classes;
Split.displayName = 'Split';
Split.Pane = SplitPane;
Split.Resizer = SplitResizer;
Split.Dynamic = SplitDynamic;
