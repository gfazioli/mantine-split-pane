import { useIsomorphicEffect, useMergedRef, useResizeObserver } from '@mantine/hooks';
import React, { useEffect, useReducer, useState } from 'react';
import type { ContainerSize } from './pane-controller';
import { createSplitEngine, type SplitEngine, type SplitEngineOptions } from './split-engine';

/**
 * The engine of a split and its container: what `Split` and `useSplit` have in common. The panes
 * and the resizers attach their controllers to the engine this returns.
 */
export function useSplitEngine(engineOptions: Omit<SplitEngineOptions, 'onSettle'>) {
  const [observerRef, containerRect] = useResizeObserver<HTMLElement>();
  const [containerSize, setContainerSize] = useState<ContainerSize>({ width: 0, height: 0 });
  const [settleCount, settle] = useReducer((count: number) => count + 1, 0);

  const options: SplitEngineOptions = { ...engineOptions, onSettle: settle };
  const [engine] = useState(() => createSplitEngine(options));

  useIsomorphicEffect(() => engine.commit(options));

  // Update containerSize when the ResizeObserver reports a change
  useEffect(() => {
    if (containerRect.width > 0 || containerRect.height > 0) {
      setContainerSize({ width: containerRect.width, height: containerRect.height });
    }
  }, [containerRect.width, containerRect.height]);

  return {
    engine,
    containerRef: useMergedRef(observerRef, engine.setContainer) as React.RefCallback<HTMLElement>,
    containerSize,
    settleCount,
  };
}

/**
 * Lays the panes out at the controlled `sizes` when they change, and after each change to them.
 * Runs once the panes have committed their own settings.
 *
 * @param panesKey - changes with the panes, which then need their sizes again
 */
export function useControlledSizes(
  engine: SplitEngine,
  sizes: SplitEngineOptions['sizes'],
  settleCount: number,
  panesKey: string | number
) {
  // The key, not the array: `sizes={[300, 500]}` is a new one on every render
  const sizesKey = sizes && JSON.stringify(sizes);

  useIsomorphicEffect(
    () => engine.applyControlledSizes(),
    [engine, sizesKey, settleCount, panesKey]
  );
}
