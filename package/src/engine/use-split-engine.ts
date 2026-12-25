import { useIsomorphicEffect, useMergedRef, useResizeObserver } from '@mantine/hooks';
import React, { useEffect, useReducer, useState } from 'react';
import type { ContainerSize } from './pane-controller';
import { createSplitEngine, type SplitEngineOptions } from './split-engine';

/**
 * The engine of a split and its container: what `Split` and `useSplit` have in common. The panes
 * and the resizers attach their controllers to the engine this returns, and `applyControlledSizes`
 * runs once the panes have committed their own settings.
 */
export function useSplitEngine(engineOptions: Omit<SplitEngineOptions, 'onSettle'>) {
  const [observerRef, containerRect] = useResizeObserver<HTMLElement>();
  const [containerSize, setContainerSize] = useState<ContainerSize>({ width: 0, height: 0 });
  const [, settle] = useReducer((count: number) => count + 1, 0);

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
  };
}
