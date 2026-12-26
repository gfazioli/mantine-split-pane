import { filterProps } from '@mantine/core';
import { shallowEqual, useIsomorphicEffect } from '@mantine/hooks';
import React, { useEffect, useId, useRef, useState } from 'react';
import type { SplitRedistribute } from '../engine/move';
import {
  createPaneController,
  type PaneController,
  type PaneControllerOptions,
} from '../engine/pane-controller';
import {
  createResizerController,
  getSeparatorProps,
  RESIZER_DEFAULTS,
  type ResizerController,
  type ResizerControllerOptions,
} from '../engine/resizer-controller';
import type { SplitHandlers } from '../engine/split-engine';
import { useSplitEngine } from '../engine/use-split-engine';
import { normalizeSnapPoints, type SnapPointValue, type SnapReference } from '../Resizer/snap';
import type { SplitResizerOrientationValue } from '../Resizer/SplitResizer';

export interface UseSplitPane {
  /**
   * Identifies the pane when panes come, go or change place, so each keeps its size. Its position
   * by default.
   */
  id?: string;

  /** Initial size along the split axis, a number in pixels or a string with a CSS unit */
  initialSize?: number | string;

  /** Minimum size along the split axis */
  min?: number | string;

  /** Maximum size along the split axis */
  max?: number | string;

  /** Takes the space the other panes leave */
  grow?: boolean;

  /** Lets the pane collapse, see `collapsible` on `Split.Pane` */
  collapsible?: boolean;

  /** Size below which the pane collapses, `min` by default */
  collapseThreshold?: number | string;

  /** Size of the collapsed pane, `0` by default */
  collapsedSize?: number | string;

  /** A double-click on an adjacent resizer collapses or expands the pane instead of resetting it */
  collapseOnDoubleClick?: boolean;
}

export interface UseSplitResizer {
  /** Locks the resizer */
  disabled?: boolean;

  /** Pixels an arrow key moves the resizer by, `8` by default */
  step?: number;

  /** Pixels an arrow key moves the resizer by with Shift, `64` by default */
  shiftStep?: number;

  /** Sizes the resizer snaps to, in pixels or as a percentage of the two panes around it */
  snapPoints?: SnapPointValue[];

  /** Maximum distance in pixels from a snap point, `10` by default */
  snapTolerance?: number;

  /** The pane `snapPoints` measure, `'before'` the resizer by default */
  snapFrom?: SnapReference;
}

export interface UseSplitOptions extends UseSplitResizer {
  /** The panes, in order */
  panes: UseSplitPane[];

  /** Settings of single resizers, over the ones above: `resizers[0]` follows the first pane */
  resizers?: Array<UseSplitResizer | undefined>;

  /** `'vertical'` (default) for panes side by side, `'horizontal'` for stacked ones */
  orientation?: SplitResizerOrientationValue;

  /** How a resizer borrows space from the panes past its neighbour, `'none'` by default */
  redistribute?: SplitRedistribute;

  /** Controlled sizes, one per pane, in pixels or with a CSS unit */
  sizes?: Array<number | string>;

  /** Called with the size of every pane in pixels when a change ends */
  onSizesChange?: (sizes: number[]) => void;

  /** Called with the size of every pane in pixels while a drag changes them */
  onSizesChanging?: (sizes: number[]) => void;

  /** Called when a drag starts */
  onResizeStart?: (resizerIndex: number) => void;

  /** Called when a resizer moves the panes: a drag, a key, a double-click, a collapse */
  onResizing?: (resizerIndex: number, sizes: number[]) => void;

  /** Called when a drag ends, and after a double-click or a collapse */
  onResizeEnd?: (resizerIndex: number, sizes: number[]) => void;

  /** Called when a pane collapses (`true`) or expands again (`false`) */
  onCollapseChange?: (paneIndex: number, collapsed: boolean) => void;

  /** Called when a resizer enters a snap point, and with `null` when it leaves it */
  onSnap?: (resizerIndex: number, point: number | null) => void;
}

/** Props for the element of a pane */
export interface UseSplitPaneProps {
  ref: React.RefCallback<HTMLElement>;
  id: string;
  style: React.CSSProperties;
  'data-orientation': SplitResizerOrientationValue;
  'data-collapsed': true | undefined;
}

/** Props for the element of a resizer, a `div` or a `button` */
export interface UseSplitResizerProps {
  ref: React.RefCallback<HTMLElement>;
  role: 'separator';
  tabIndex: number;
  style: React.CSSProperties;
  onMouseDown: (event: React.MouseEvent<HTMLElement>) => void;
  onTouchStart: (event: React.TouchEvent<HTMLElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  onDoubleClick: (event: React.MouseEvent<HTMLElement>) => void;
  'aria-label': string;
  'aria-orientation': SplitResizerOrientationValue;
  'aria-disabled': true | undefined;
  'data-orientation': SplitResizerOrientationValue;
  'data-snapping': true | undefined;
  'data-disabled': true | undefined;
}

export interface UseSplitReturnValue {
  /** Ref for the container: a flex container, a row when vertical and a column when horizontal */
  ref: React.RefCallback<HTMLElement>;

  /** Props for the element of the pane at `index` */
  getPaneProps: (input: { index: number }) => UseSplitPaneProps;

  /** Props for the element of the resizer after the pane at `index` */
  getResizerProps: (input: { index: number }) => UseSplitResizerProps;

  /**
   * The size of every pane in pixels, `0` until they are measured. A drag writes the sizes to the
   * panes without rendering: this follows when it ends. `onSizesChanging` follows the drag.
   */
  sizes: number[];

  /** Which panes are collapsed */
  collapsed: boolean[];

  /** Reads the sizes now, in the middle of a drag too */
  getSizes: SplitHandlers['getSizes'];

  /** Gives the panes new sizes, a number in pixels or a string with a CSS unit */
  setSizes: SplitHandlers['setSizes'];

  /** Resets every pane to its initial size */
  reset: SplitHandlers['resetAll'];

  /** Collapses the pane at `index` */
  collapse: SplitHandlers['collapse'];

  /** Expands the pane at `index` */
  expand: SplitHandlers['expand'];

  /** Collapses or expands the pane at `index` */
  toggleCollapse: SplitHandlers['toggleCollapse'];
}

/** A pane and the resizer after it, and the settings the pane's size was last applied with */
interface Entry {
  pane: PaneController;
  resizer: ResizerController;
  applied?: string;
  element?: HTMLElement;
}

/** A collapsed pane keeps its collapsed size, even a grow pane */
function getPaneFlex(pane: UseSplitPane, collapsed: boolean) {
  if (collapsed) {
    return 'none';
  }
  return pane.grow ? '1' : 'initial';
}

/**
 * The engine of `Split` without its markup: drag, keyboard, snap points, collapsible panes,
 * redistribution and the separator semantics on elements of your own.
 *
 * The hook writes the sizes to the panes' style, so a drag does not render.
 */
export function useSplit(options: UseSplitOptions): UseSplitReturnValue {
  const { panes, orientation = 'vertical', resizers, sizes: controlledSizes } = options;
  const baseId = useId();
  const optionsRef = useRef(options);
  const [measured, setMeasured] = useState<number[]>([]);
  const measuredRef = useRef(measured);
  const [collapsedKeys, setCollapsedKeys] = useState<string[]>([]);
  const [snappingKeys, setSnappingKeys] = useState<string[]>([]);

  const keys = panes.map((pane, index) => pane.id ?? String(index));
  const keysRef = useRef(keys);

  const [entries] = useState(() => new Map<string, Entry>());

  const getHandle = (index: number) => entries.get(keysRef.current[index])?.pane.handle;

  const { engine, containerRef, containerSize } = useSplitEngine({
    orientation,
    redistribute: options.redistribute,
    getPanes: () => keysRef.current.map((_, index) => getHandle(index)),
    sizes: controlledSizes,
    onSizesChange: options.onSizesChange,
    onSizesChanging: options.onSizesChanging,
    onChanged: () => refresh(),
  });

  /** Brings the returned `sizes` up to date, rendering only when they changed */
  const refresh = () => {
    const next = engine.handlers.getSizes();

    // Compared here: React may render once more even for a state that turns out to be the same
    if (!shallowEqual(measuredRef.current, next)) {
      measuredRef.current = next;
      setMeasured(next);
    }
  };

  const setKey = (
    setKeys: React.Dispatch<React.SetStateAction<string[]>>,
    key: string,
    present: boolean
  ) =>
    setKeys((current) => {
      if (current.includes(key) === present) {
        return current;
      }
      return present ? [...current, key] : current.filter((other) => other !== key);
    });

  const getPaneOptions = (index: number): PaneControllerOptions => {
    const pane = panes[index];
    const key = keys[index];
    return {
      orientation,
      grow: pane.grow,
      ...(orientation === 'vertical'
        ? { initialWidth: pane.initialSize, minWidth: pane.min, maxWidth: pane.max }
        : { initialHeight: pane.initialSize, minHeight: pane.min, maxHeight: pane.max }),
      collapsible: pane.collapsible,
      collapseThreshold: pane.collapseThreshold,
      collapsedSize: pane.collapsedSize,
      collapseOnDoubleClick: pane.collapseOnDoubleClick,
      containerSize,
      engine,
      onCollapseChange: (next) =>
        optionsRef.current.onCollapseChange?.(keysRef.current.indexOf(key), next),
      onCollapsedRender: (next) => {
        // The pane leaves the flex layout now, not at the next render: the sizes reported in this
        // same event are measured on the new one
        const element = entries.get(key)?.pane.handle.splitPane;
        if (element) {
          element.style.flex = getPaneFlex(pane, next);
        }
        setKey(setCollapsedKeys, key, next);
      },
    };
  };

  const getResizerSettings = (index: number): UseSplitResizer => ({
    disabled: options.disabled,
    step: options.step,
    shiftStep: options.shiftStep,
    snapPoints: options.snapPoints,
    snapTolerance: options.snapTolerance,
    snapFrom: options.snapFrom,
    ...(filterProps(resizers?.[index] ?? {}) as UseSplitResizer),
  });

  const getResizerOptions = (index: number): ResizerControllerOptions => {
    const key = keys[index];
    const settings = getResizerSettings(index);
    const at = () => keysRef.current.indexOf(key);

    return {
      engine,
      orientation,
      disabled: settings.disabled,
      step: settings.step,
      shiftStep: settings.shiftStep,
      snap: normalizeSnapPoints(settings),
      snapFrom: settings.snapFrom,
      getBefore: () => getHandle(at()),
      getAfter: () => getHandle(at() + 1),
      onResizeStart: () => optionsRef.current.onResizeStart?.(at()),
      onResizing: () => optionsRef.current.onResizing?.(at(), engine.handlers.getSizes()),
      onResizeEnd: () => optionsRef.current.onResizeEnd?.(at(), engine.handlers.getSizes()),
      onSnap: (point) => optionsRef.current.onSnap?.(at(), point),
      onSnappingRender: (next) => setKey(setSnappingKeys, key, next),
    };
  };

  // The controllers exist from the first render, for the refs the getters hand out
  keys.forEach((key, index) => {
    if (!entries.has(key)) {
      entries.set(key, {
        pane: createPaneController(getPaneOptions(index)),
        resizer: createResizerController(getResizerOptions(index)),
      });
    }
  });

  // Every commit: the same steps as the effects of `Split`, `Split.Pane` and `Split.Resizer`
  useIsomorphicEffect(() => {
    optionsRef.current = options;
    keysRef.current = keys;

    entries.forEach(({ resizer }, key) => {
      if (!keys.includes(key)) {
        resizer.endDrag();
        entries.delete(key);
        setKey(setCollapsedKeys, key, false);
        setKey(setSnappingKeys, key, false);
      }
    });

    const current = keys.map((key) => entries.get(key)!);
    current.forEach(({ pane, resizer }, index) => {
      pane.commit(getPaneOptions(index));
      resizer.commit(getResizerOptions(index));
    });

    const controllers = current.slice(0, -1).map(({ resizer }) => resizer);
    const cleanups = controllers.flatMap((controller) => [
      engine.addResizer(controller),
      controller.link(),
    ]);

    current.forEach((entry, index) => {
      const { initialSize, min } = panes[index];
      const applied = JSON.stringify([orientation, initialSize, min]);
      const element = entry.pane.handle.splitPane;

      if (entry.applied !== applied || entry.element !== element) {
        entry.applied = applied;
        entry.element = element;
        entry.pane.applyInitialSizes();
      } else {
        entry.pane.followCollapsedSize();
      }
      entry.pane.containerResized();
    });

    controllers.forEach((controller, index) => {
      if (getResizerSettings(index).disabled) {
        controller.endDrag();
      }
    });

    return () => cleanups.forEach((cleanup) => cleanup());
  });

  useIsomorphicEffect(() => engine.applyControlledSizes());

  // Last, once every pane has its size. A render in the middle of a change waits for its end.
  useIsomorphicEffect(() => {
    if (!engine.isChanging()) {
      engine.syncAria();
      refresh();
    }
  });

  // A drag cannot outlive the split
  useEffect(() => () => entries.forEach(({ resizer }) => resizer.endDrag()), [entries]);

  const getPaneProps: UseSplitReturnValue['getPaneProps'] = ({ index }) => {
    const key = keys[index];
    const collapsed = collapsedKeys.includes(key);

    return {
      ref: entries.get(key)!.pane.setElement as React.RefCallback<HTMLElement>,
      // By position: a pane's own `id` is any string, and an id attribute is not
      id: `${baseId}pane-${index}`,
      style: { flex: getPaneFlex(panes[index], collapsed), overflow: 'hidden' },
      'data-orientation': orientation,
      'data-collapsed': collapsed || undefined,
    };
  };

  const getResizerProps: UseSplitReturnValue['getResizerProps'] = ({ index }) => {
    const key = keys[index];
    const { setElement, handlers } = entries.get(key)!.resizer;
    const disabled = !!getResizerSettings(index).disabled;

    return {
      ref: setElement,
      ...getSeparatorProps(orientation, disabled),
      tabIndex: disabled ? -1 : 0,
      style: {
        // The panes give way, never the resizer: controlled percentages are shares of what it leaves
        flexShrink: 0,
        ...(!disabled && {
          touchAction: 'none',
          cursor:
            orientation === 'vertical'
              ? RESIZER_DEFAULTS.cursorVertical
              : RESIZER_DEFAULTS.cursorHorizontal,
        }),
      },
      ...handlers,
      'data-orientation': orientation,
      'data-snapping': snappingKeys.includes(key) || undefined,
      'data-disabled': disabled || undefined,
    };
  };

  const { getSizes, setSizes, resetAll, collapse, expand, toggleCollapse } = engine.handlers;

  return {
    ref: containerRef,
    getPaneProps,
    getResizerProps,
    sizes: keys.map((_, index) => measured[index] ?? 0),
    collapsed: keys.map((key) => collapsedKeys.includes(key)),
    getSizes,
    setSizes,
    reset: resetAll,
    collapse,
    expand,
    toggleCollapse,
  };
}
