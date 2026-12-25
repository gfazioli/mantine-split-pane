import { useIsomorphicEffect } from '@mantine/hooks';
import React, { useEffect, useId, useRef, useState } from 'react';
import type { SplitRedistribute } from '../engine/move';
import {
  createPaneController,
  type PaneController,
  type PaneControllerOptions,
} from '../engine/pane-controller';
import {
  createResizerController,
  type ResizerController,
  type ResizerControllerOptions,
} from '../engine/resizer-controller';
import type { SplitHandlers } from '../engine/split-engine';
import { useControlledSizes, useSplitEngine } from '../engine/use-split-engine';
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

/** A pane's controller, and the settings its size was last applied with */
interface PaneEntry {
  controller: PaneController;
  applied?: string;
  element?: HTMLElement;
}

function same<T>(a: T[], b: T[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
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

  // One controller for each pane and resizer, by key; a resizer goes by the pane before it
  const [paneEntries] = useState(() => new Map<string, PaneEntry>());
  const [resizerControllers] = useState(() => new Map<string, ResizerController>());

  const getHandle = (index: number) => paneEntries.get(keysRef.current[index])?.controller.handle;

  const { engine, containerRef, containerSize, settleCount } = useSplitEngine({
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
    if (!same(measuredRef.current, next)) {
      measuredRef.current = next;
      setMeasured(next);
    }
  };

  const setKey = (
    setKeys: React.Dispatch<React.SetStateAction<string[]>>,
    key: string,
    present: boolean
  ) =>
    setKeys((current) =>
      present
        ? [...current.filter((other) => other !== key), key]
        : current.filter((other) => other !== key)
    );

  const getPaneOptions = (index: number): PaneControllerOptions => {
    const pane = panes[index];
    const key = keys[index];
    const along = (size: number | string | undefined) =>
      orientation === 'vertical'
        ? { width: size, height: undefined }
        : { width: undefined, height: size };
    const initial = along(pane.initialSize);
    const min = along(pane.min);
    const max = along(pane.max);

    return {
      orientation,
      grow: pane.grow,
      initialWidth: initial.width,
      initialHeight: initial.height,
      minWidth: min.width,
      minHeight: min.height,
      maxWidth: max.width,
      maxHeight: max.height,
      collapsible: pane.collapsible,
      collapseThreshold: pane.collapseThreshold,
      collapsedSize: pane.collapsedSize,
      collapseOnDoubleClick: pane.collapseOnDoubleClick,
      containerSize,
      getControlledSize: () => optionsRef.current.sizes?.[keysRef.current.indexOf(key)],
      onCollapseChange: (next) =>
        optionsRef.current.onCollapseChange?.(keysRef.current.indexOf(key), next),
      onCollapsedRender: (next) => {
        // A grow pane leaves the flex layout now, not at the next render: the sizes reported in
        // this same event are measured on the new one
        const element = paneEntries.get(key)?.controller.handle.splitPane;
        if (pane.grow && element) {
          element.style.flex = next ? 'none' : '1';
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
    ...Object.fromEntries(
      Object.entries(resizers?.[index] ?? {}).filter(([, value]) => value !== undefined)
    ),
  });

  const getResizerOptions = (index: number): ResizerControllerOptions => {
    const key = keys[index];
    const settings = getResizerSettings(index);
    const at = () => keysRef.current.indexOf(key);

    return {
      engine,
      orientation,
      disabled: settings.disabled,
      step: settings.step ?? 8,
      shiftStep: settings.shiftStep ?? 64,
      snap: normalizeSnapPoints(settings),
      snapFrom: settings.snapFrom,
      cursorVertical: 'col-resize',
      cursorHorizontal: 'row-resize',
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
    if (!paneEntries.has(key)) {
      paneEntries.set(key, { controller: createPaneController(getPaneOptions(index)) });
    }
    if (!resizerControllers.has(key)) {
      resizerControllers.set(key, createResizerController(getResizerOptions(index)));
    }
  });

  // Every commit: the same steps as the effects of `Split`, `Split.Pane` and `Split.Resizer`
  useIsomorphicEffect(() => {
    optionsRef.current = options;
    keysRef.current = keys;

    [...paneEntries.keys()]
      .filter((key) => !keys.includes(key))
      .forEach((key) => {
        resizerControllers.get(key)?.endDrag();
        paneEntries.delete(key);
        resizerControllers.delete(key);
      });

    const controllers = keys.slice(0, -1).map((key) => resizerControllers.get(key)!);
    keys.forEach((key, index) => {
      paneEntries.get(key)!.controller.commit(getPaneOptions(index));
      resizerControllers.get(key)!.commit(getResizerOptions(index));
    });

    const cleanups = controllers.flatMap((controller) => [
      engine.addResizer(controller),
      controller.link(),
    ]);

    keys.forEach((key, index) => {
      const entry = paneEntries.get(key)!;
      const { initialSize, min } = panes[index];
      const applied = JSON.stringify([orientation, initialSize, min]);
      const element = entry.controller.handle.splitPane;

      if (entry.applied !== applied || entry.element !== element) {
        entry.applied = applied;
        entry.element = element;
        entry.controller.applyInitialSizes();
      } else {
        entry.controller.followCollapsedSize();
      }
    });

    controllers.forEach((controller, index) => {
      if (getResizerSettings(index).disabled) {
        controller.endDrag();
      }
    });

    return () => cleanups.forEach((cleanup) => cleanup());
  });

  useControlledSizes(engine, controlledSizes, settleCount, keys.join('\n'));

  useIsomorphicEffect(() => {
    keysRef.current.forEach((key) =>
      paneEntries.get(key)?.controller.containerResized(containerSize)
    );
  }, [containerSize, paneEntries]);

  // Last, once every pane has its size
  useIsomorphicEffect(() => {
    engine.syncAria();
    refresh();
  });

  // A drag cannot outlive the split
  useEffect(
    () => () => resizerControllers.forEach((controller) => controller.endDrag()),
    [resizerControllers]
  );

  const getPaneProps: UseSplitReturnValue['getPaneProps'] = ({ index }) => {
    const key = keys[index];
    const collapsed = collapsedKeys.includes(key);
    const flex = panes[index].grow ? 1 : 'initial';

    return {
      ref: paneEntries.get(key)!.controller.setElement as React.RefCallback<HTMLElement>,
      id: `${baseId}pane-${key.replace(/\s+/g, '-')}`,
      // A collapsed pane keeps its collapsed size, even a grow pane
      style: { flex: collapsed ? 'none' : flex, overflow: 'hidden' },
      'data-orientation': orientation,
      'data-collapsed': collapsed || undefined,
    };
  };

  const getResizerProps: UseSplitReturnValue['getResizerProps'] = ({ index }) => {
    const key = keys[index];
    const controller = resizerControllers.get(key)!;
    const disabled = !!getResizerSettings(index).disabled;

    return {
      ref: controller.setElement,
      role: 'separator',
      tabIndex: disabled ? -1 : 0,
      style: disabled
        ? {}
        : { touchAction: 'none', cursor: orientation === 'vertical' ? 'col-resize' : 'row-resize' },
      ...controller.handlers,
      'aria-label': 'Resize',
      'aria-orientation': orientation,
      'aria-disabled': disabled || undefined,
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
