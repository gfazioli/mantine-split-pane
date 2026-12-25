import { render } from '@mantine-tests/core';
import { DirectionProvider, useDirection } from '@mantine/core';
import { act, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import type { SplitHandlers } from './engine/split-engine';
import type { SplitPaneHandlers } from './Pane/SplitPane';
import { Split } from './Split';

type TestSplitProps = Omit<React.ComponentProps<typeof Split>, 'children'>;
type TestResizerProps = Omit<
  React.ComponentProps<typeof Split.Resizer>,
  '__beforeRef' | '__afterRef'
>;

function getNumericStyleSize(value: string, fallback: number) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function mockPaneRect(element: HTMLElement, fallbackWidth: number, fallbackHeight: number) {
  return jest.spyOn(element, 'getBoundingClientRect').mockImplementation(() => {
    const width = getNumericStyleSize(element.style.width, fallbackWidth);
    const height = getNumericStyleSize(element.style.height, fallbackHeight);

    return {
      x: 0,
      y: 0,
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

function mockResizerRect(
  element: HTMLElement,
  getPosition: () => number,
  width: number,
  height: number
) {
  return jest.spyOn(element, 'getBoundingClientRect').mockImplementation(() => {
    const left = getPosition();

    return {
      x: left,
      y: left,
      width,
      height,
      top: left,
      left,
      right: left + width,
      bottom: left + height,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

function setupVerticalSplit(splitProps: TestSplitProps = {}, resizerProps: TestResizerProps = {}) {
  render(
    <Split {...splitProps}>
      <Split.Pane initialWidth={300}>Pane 1</Split.Pane>
      {!splitProps.autoResizers && <Split.Resizer {...resizerProps} />}
      <Split.Pane initialWidth={700}>Pane 2</Split.Pane>
    </Split>
  );

  const resizer = screen.getByLabelText('Resize');
  const pane1 = resizer.previousElementSibling as HTMLDivElement;
  const pane2 = resizer.nextElementSibling as HTMLDivElement;

  pane1.style.width = '300px';
  pane1.style.height = '200px';
  pane2.style.width = '700px';
  pane2.style.height = '200px';
  resizer.style.width = '10px';
  resizer.style.height = '200px';

  mockPaneRect(pane1, 300, 200);
  mockPaneRect(pane2, 700, 200);
  mockResizerRect(resizer, () => getNumericStyleSize(pane1.style.width, 300), 10, 200);

  return { pane1, pane2, resizer };
}

type TestPaneProps = Omit<React.ComponentProps<typeof Split.Pane>, 'children'>;

interface SetupSplitOptions {
  orientation?: 'vertical' | 'horizontal';
  splitProps?: TestSplitProps;
  resizerProps?: TestResizerProps;
  beforeProps?: TestPaneProps;
  afterProps?: TestPaneProps;
}

/**
 * Two panes of 300 and 700 pixels along the split axis, 200 across it, around a 10 pixel resizer.
 * `dragTo(size)` moves the pointer to where the pane before the resizer would be `size` pixels.
 */
function setupSplit({
  orientation = 'vertical',
  splitProps = {},
  resizerProps = {},
  beforeProps = {},
  afterProps = {},
}: SetupSplitOptions = {}) {
  const vertical = orientation === 'vertical';
  const initial = (size: number) => (vertical ? { initialWidth: size } : { initialHeight: size });

  render(
    <Split orientation={orientation} {...splitProps}>
      <Split.Pane {...initial(300)} {...beforeProps}>
        Pane 1
      </Split.Pane>
      <Split.Resizer {...resizerProps} />
      <Split.Pane {...initial(700)} {...afterProps}>
        Pane 2
      </Split.Pane>
    </Split>
  );

  return wireSplit(vertical);
}

/** A parent that collapses its first pane from an effect on mount */
function CollapsedOnMount({
  paneRef,
  initialWidth,
}: {
  paneRef: React.RefObject<SplitPaneHandlers | null>;
  initialWidth?: React.ComponentProps<typeof Split.Pane>['initialWidth'];
}) {
  React.useEffect(() => {
    paneRef.current!.collapse!();
  }, []);

  return (
    <Split>
      <Split.Pane ref={paneRef} initialWidth={initialWidth} collapsible>
        Pane 1
      </Split.Pane>
      <Split.Resizer />
      <Split.Pane grow>Pane 2</Split.Pane>
    </Split>
  );
}

/** Presses the resizer at its centre, where the tests' drags are measured from */
function press(resizer: HTMLElement) {
  const rect = resizer.getBoundingClientRect();
  fireEvent.mouseDown(resizer, {
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  });
}

/**
 * Replaces, for one test, the ResizeObserver that measures the `Split` container: `resize(width)`
 * reports the container at that width, 200 high. Install it before rendering; `restore()` after.
 */
function mockContainerResize() {
  const observers: ResizeObserverCallback[] = [];
  const OriginalResizeObserver = window.ResizeObserver;
  window.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      observers.push(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 0;
  });

  return {
    resize: (width: number) => {
      const contentRect = {
        x: 0,
        y: 0,
        width,
        height: 200,
        top: 0,
        left: 0,
        bottom: 200,
        right: width,
      };
      act(() =>
        observers.forEach((callback) =>
          callback([{ contentRect } as ResizeObserverEntry], {} as ResizeObserver)
        )
      );
    },
    restore: () => {
      window.ResizeObserver = OriginalResizeObserver;
      raf.mockRestore();
    },
  };
}

/** Lays out the rendered split as 300 | 10 | 700 along the axis, 200 across it */
function wireSplit(vertical: boolean) {
  const axis = vertical ? 'width' : 'height';
  const cross = vertical ? 'height' : 'width';
  const resizer = screen.getByLabelText('Resize');
  const pane1 = resizer.previousElementSibling as HTMLDivElement;
  const pane2 = resizer.nextElementSibling as HTMLDivElement;

  pane1.style[axis] = '300px';
  pane1.style[cross] = '200px';
  pane2.style[axis] = '700px';
  pane2.style[cross] = '200px';
  resizer.style[axis] = '10px';
  resizer.style[cross] = '200px';

  mockPaneRect(pane1, vertical ? 300 : 200, vertical ? 200 : 300);
  mockPaneRect(pane2, vertical ? 700 : 200, vertical ? 200 : 700);
  mockResizerRect(
    resizer,
    () => getNumericStyleSize(pane1.style[axis], 300),
    vertical ? 10 : 200,
    vertical ? 200 : 10
  );

  const dragTo = (size: number) =>
    fireEvent.mouseMove(document, vertical ? { clientX: size + 5 } : { clientY: size + 5 });
  const sizes = () => [pane1.style[axis], pane2.style[axis]];

  return { pane1, pane2, resizer, dragTo, sizes };
}

/**
 * A vertical split whose collapsible first pane (threshold 100) and resizer change props after
 * mounting, through setters
 */
function setupStatefulSplit() {
  const paneRef = React.createRef<SplitPaneHandlers>();
  const onResizeEnd = jest.fn();
  const setters = {
    setCollapsedSize: (_value: number) => {},
    setDisabled: (_value: boolean) => {},
    setOrientation: (_value: 'vertical' | 'horizontal') => {},
  };

  // Re-renders from its own state: the rerender of the test helper remounts the tree
  function Harness() {
    const [collapsedSize, setCollapsedSize] = React.useState(48);
    const [disabled, setDisabled] = React.useState(false);
    const [orientation, setOrientation] = React.useState<'vertical' | 'horizontal'>('vertical');
    setters.setCollapsedSize = setCollapsedSize;
    setters.setDisabled = setDisabled;
    setters.setOrientation = setOrientation;

    return (
      <Split orientation={orientation}>
        <Split.Pane
          ref={paneRef}
          initialWidth={300}
          collapsible
          collapseThreshold={100}
          collapsedSize={collapsedSize}
        >
          Pane 1
        </Split.Pane>
        <Split.Resizer disabled={disabled} onResizeEnd={onResizeEnd} />
        <Split.Pane initialWidth={700}>Pane 2</Split.Pane>
      </Split>
    );
  }

  render(<Harness />);

  return {
    ...wireSplit(true),
    paneRef,
    onResizeEnd,
    setCollapsedSize: (value: number) => act(() => setters.setCollapsedSize(value)),
    setDisabled: (value: boolean) => act(() => setters.setDisabled(value)),
    setOrientation: (value: 'vertical' | 'horizontal') => act(() => setters.setOrientation(value)),
  };
}

/**
 * Three panes of 200 pixels around 10 pixel resizers, 200 across. `drag(i, delta)` presses the
 * resizer `i` at its centre and returns `to(delta)`, which moves the pointer that far from there.
 */
function setupThreePanes(
  splitProps: TestSplitProps = {},
  paneProps: [TestPaneProps?, TestPaneProps?, TestPaneProps?] = []
) {
  render(
    <Split autoResizers {...splitProps}>
      {[0, 1, 2].map((i) => (
        <Split.Pane key={i} initialWidth={200} minWidth={100} {...paneProps[i]}>
          Pane {i + 1}
        </Split.Pane>
      ))}
    </Split>
  );

  return wireThreePanes();
}

function wireThreePanes() {
  const resizers = screen.getAllByLabelText('Resize');
  const panes = [
    resizers[0].previousElementSibling,
    resizers[1].previousElementSibling,
    resizers[1].nextElementSibling,
  ] as HTMLDivElement[];
  const width = (i: number) => getNumericStyleSize(panes[i].style.width, 200);

  panes.forEach((pane) => mockPaneRect(pane, 200, 200));
  resizers.forEach((resizer, i) => {
    resizer.style.width = '10px';
    mockResizerRect(resizer, () => (i === 0 ? width(0) : width(0) + 10 + width(1)), 10, 200);
  });

  return {
    panes,
    resizers,
    sizes: () => panes.map((_, i) => width(i)),
    drag: (i: number) => {
      const rect = resizers[i].getBoundingClientRect();
      const start = rect.left + rect.width / 2;
      fireEvent.mouseDown(resizers[i], { clientX: start, clientY: 0 });
      return (delta: number) => fireEvent.mouseMove(document, { clientX: start + delta });
    },
    key: (i: number, code: string) => {
      resizers[i].focus();
      fireEvent.keyDown(resizers[i], { key: code, code });
    },
  };
}

function setupHorizontalSplit(
  splitProps: TestSplitProps = {},
  resizerProps: TestResizerProps = {}
) {
  render(
    <Split orientation="horizontal" {...splitProps}>
      <Split.Pane initialHeight={300}>Pane 1</Split.Pane>
      {!splitProps.autoResizers && <Split.Resizer {...resizerProps} />}
      <Split.Pane initialHeight={700}>Pane 2</Split.Pane>
    </Split>
  );

  const resizer = screen.getByLabelText('Resize');
  const pane1 = resizer.previousElementSibling as HTMLDivElement;
  const pane2 = resizer.nextElementSibling as HTMLDivElement;

  pane1.style.width = '200px';
  pane1.style.height = '300px';
  pane2.style.width = '200px';
  pane2.style.height = '700px';
  resizer.style.width = '200px';
  resizer.style.height = '10px';

  mockPaneRect(pane1, 200, 300);
  mockPaneRect(pane2, 200, 700);
  mockResizerRect(resizer, () => getNumericStyleSize(pane1.style.height, 300), 200, 10);

  return { pane1, pane2, resizer };
}

describe('Split', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders without crashing', () => {
    const { container } = render(
      <Split>
        <Split.Pane>Pane 1</Split.Pane>
        <Split.Resizer />
        <Split.Pane>Pane 2</Split.Pane>
      </Split>
    );
    expect(container).toBeTruthy();
  });

  it('fires onResizing and onResizeEnd after a double-click reset with the post-reset pane sizes', () => {
    const onResizing = jest.fn();
    const onResizeEnd = jest.fn();
    const { pane1, pane2, resizer } = setupVerticalSplit({}, { onResizing, onResizeEnd });

    // Drag the resizer to move away from the initial pane widths
    press(resizer);
    fireEvent.mouseMove(document, { clientX: 500 });
    fireEvent.mouseUp(document);

    onResizing.mockClear();
    onResizeEnd.mockClear();

    fireEvent.doubleClick(resizer);

    expect(pane1.style.width).toBe('300px');
    expect(pane2.style.width).toBe('700px');

    expect(onResizing).toHaveBeenCalledTimes(1);
    expect(onResizing.mock.calls[0][0]).toMatchObject({
      beforePane: { width: 300 },
      afterPane: { width: 700 },
    });

    expect(onResizeEnd).toHaveBeenCalledTimes(1);
    expect(onResizeEnd.mock.calls[0][0]).toMatchObject({
      beforePane: { width: 300 },
      afterPane: { width: 700 },
    });
  });

  it('forwards onResizing and onResizeEnd to each Split.Pane after a double-click reset', () => {
    const beforeOnResizing = jest.fn();
    const beforeOnResizeEnd = jest.fn();
    const afterOnResizing = jest.fn();
    const afterOnResizeEnd = jest.fn();

    render(
      <Split>
        <Split.Pane
          initialWidth={300}
          onResizing={beforeOnResizing}
          onResizeEnd={beforeOnResizeEnd}
        >
          Pane 1
        </Split.Pane>
        <Split.Resizer />
        <Split.Pane initialWidth={700} onResizing={afterOnResizing} onResizeEnd={afterOnResizeEnd}>
          Pane 2
        </Split.Pane>
      </Split>
    );

    const resizer = screen.getByLabelText('Resize');
    const pane1 = resizer.previousElementSibling as HTMLDivElement;
    const pane2 = resizer.nextElementSibling as HTMLDivElement;

    pane1.style.width = '300px';
    pane1.style.height = '200px';
    pane2.style.width = '700px';
    pane2.style.height = '200px';
    resizer.style.width = '10px';
    resizer.style.height = '200px';

    mockPaneRect(pane1, 300, 200);
    mockPaneRect(pane2, 700, 200);
    mockResizerRect(resizer, () => getNumericStyleSize(pane1.style.width, 300), 10, 200);

    fireEvent.doubleClick(resizer);

    expect(beforeOnResizing).toHaveBeenCalledTimes(1);
    expect(beforeOnResizing.mock.calls[0][0]).toMatchObject({ width: 300 });

    expect(afterOnResizing).toHaveBeenCalledTimes(1);
    expect(afterOnResizing.mock.calls[0][0]).toMatchObject({ width: 700 });

    expect(beforeOnResizeEnd).toHaveBeenCalledTimes(1);
    expect(beforeOnResizeEnd.mock.calls[0][0]).toMatchObject({ width: 300 });

    expect(afterOnResizeEnd).toHaveBeenCalledTimes(1);
    expect(afterOnResizeEnd.mock.calls[0][0]).toMatchObject({ width: 700 });
  });

  it('renders custom children passed to Split.Resizer', () => {
    render(
      <Split>
        <Split.Pane>Pane 1</Split.Pane>
        <Split.Resizer>
          <span data-testid="resizer-child">grip</span>
        </Split.Resizer>
        <Split.Pane>Pane 2</Split.Pane>
      </Split>
    );

    expect(screen.getByTestId('resizer-child')).toBeInTheDocument();
  });

  it('snaps vertical drag movements to configured points', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit(
      { snapPoints: [200, 400, 600], snapTolerance: 10 },
      {}
    );

    press(resizer);
    fireEvent.mouseMove(document, { clientX: 405 });
    fireEvent.mouseUp(document);

    expect(pane1.style.width).toBe('400px');
    expect(pane2.style.width).toBe('600px');
  });

  it('snaps horizontal drag movements to configured points', () => {
    const { pane1, pane2, resizer } = setupHorizontalSplit(
      { snapPoints: [200, 400, 600], snapTolerance: 10 },
      {}
    );

    press(resizer);
    fireEvent.mouseMove(document, { clientY: 405 });
    fireEvent.mouseUp(document);

    expect(pane1.style.height).toBe('400px');
    expect(pane2.style.height).toBe('600px');
  });

  it('applies snap points during keyboard resizing', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit({
      snapPoints: [200, 400, 600],
      snapTolerance: 10,
      step: 95,
    });

    resizer.focus();
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(pane1.style.width).toBe('400px');
    expect(pane2.style.width).toBe('600px');
  });

  it('passes split-level snap props to auto-generated resizers', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit({
      autoResizers: true,
      snapPoints: [200, 400, 600],
      snapTolerance: 10,
      step: 95,
    });

    resizer.focus();
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(pane1.style.width).toBe('400px');
    expect(pane2.style.width).toBe('600px');
  });

  it('allows a resizer to override split-level snap points', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit(
      {
        snapPoints: [200, 400, 600],
        snapTolerance: 10,
        step: 195,
      },
      {
        snapPoints: [500],
      }
    );

    resizer.focus();
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(pane1.style.width).toBe('500px');
    expect(pane2.style.width).toBe('500px');
  });

  it('resolves percentage snap points against the combined pane size', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit({
      snapPoints: ['50%'],
      snapTolerance: 10,
      step: 95,
    });

    resizer.focus();
    // total = 1000, 50% = 500. Starting at 300, step 95 brings us to 395; next press to 490 -> snap to 500.
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(pane1.style.width).toBe('500px');
    expect(pane2.style.width).toBe('500px');
  });

  it('snaps relative to the after pane when snapFrom="after"', () => {
    const { pane1, pane2, resizer } = setupVerticalSplit({
      // pane2 target size 400 -> pane1 must become 600
      snapPoints: [400],
      snapFrom: 'after',
      snapTolerance: 15,
      step: 295,
    });

    resizer.focus();
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(pane1.style.width).toBe('600px');
    expect(pane2.style.width).toBe('400px');
  });

  it('fires onSnap when entering and leaving a snap zone', () => {
    const onSnap = jest.fn();
    const { resizer } = setupVerticalSplit(
      { snapPoints: [400], snapTolerance: 10, step: 95 },
      { onSnap }
    );

    resizer.focus();
    // 300 -> 395 (snap to 400)
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
    // 400 -> 495 (out of snap)
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

    expect(onSnap).toHaveBeenNthCalledWith(1, 400);
    expect(onSnap).toHaveBeenNthCalledWith(2, null);
  });

  it('exposes data-snapping on the resizer while in a snap zone', () => {
    const { resizer } = setupVerticalSplit({
      snapPoints: [400],
      snapTolerance: 10,
      step: 95,
    });

    expect(resizer).not.toHaveAttribute('data-snapping');

    resizer.focus();
    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(resizer).toHaveAttribute('data-snapping');

    fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(resizer).not.toHaveAttribute('data-snapping');
  });

  describe('the end of a drag', () => {
    const touchStart = (resizer: HTMLElement) =>
      fireEvent.touchStart(resizer, { touches: [{ clientX: 305, clientY: 0 }] });

    it.each(['touchend', 'touchcancel'])('gives text selection back on %s', (type) => {
      const onResizeEnd = jest.fn();
      const { resizer, sizes } = setupSplit({ resizerProps: { onResizeEnd } });

      touchStart(resizer);
      expect(document.body.style.userSelect).toBe('none');
      fireEvent.touchMove(document, { touches: [{ clientX: 355, clientY: 0 }] });
      expect(sizes()).toEqual(['350px', '650px']);

      fireEvent(document, new Event(type));
      expect(document.body.style.userSelect).toBe('initial');
      expect(onResizeEnd).toHaveBeenCalledTimes(1);

      fireEvent.touchMove(document, { touches: [{ clientX: 405, clientY: 0 }] });
      expect(sizes()).toEqual(['350px', '650px']);
    });

    it('waits for the finger on the resizer, whatever the others do', () => {
      const { resizer, sizes } = setupSplit();
      const resting = { identifier: 1, clientX: 900, clientY: 0 };
      const finger = (clientX: number) => ({ identifier: 2, clientX, clientY: 0 });
      fireEvent.touchStart(resizer, {
        touches: [resting, finger(305)],
        changedTouches: [finger(305)],
      });
      fireEvent.touchMove(document, { touches: [resting, finger(355)] });
      expect(sizes()).toEqual(['350px', '650px']);

      fireEvent.touchEnd(document, { touches: [finger(355)], changedTouches: [resting] });
      fireEvent.touchMove(document, { touches: [finger(405)] });
      expect(sizes()).toEqual(['400px', '600px']);

      fireEvent.touchEnd(document, { touches: [], changedTouches: [finger(405)] });
      fireEvent.touchMove(document, { touches: [finger(455)] });
      expect(sizes()).toEqual(['400px', '600px']);
    });

    it('comes when the split unmounts, without calling back', () => {
      const onResizeEnd = jest.fn();
      const onResizing = jest.fn();
      const setters = { hide: () => {} };

      function Harness() {
        const [shown, setShown] = React.useState(true);
        setters.hide = () => setShown(false);
        return shown ? (
          <Split>
            <Split.Pane initialWidth={300}>Pane 1</Split.Pane>
            <Split.Resizer onResizeEnd={onResizeEnd} onResizing={onResizing} />
            <Split.Pane initialWidth={700}>Pane 2</Split.Pane>
          </Split>
        ) : null;
      }

      render(<Harness />);
      const { resizer } = wireSplit(true);
      const removeListener = jest.spyOn(document, 'removeEventListener');

      press(resizer);
      act(() => setters.hide());

      expect(document.body.style.userSelect).toBe('initial');
      expect(removeListener).toHaveBeenCalledWith('mousemove', expect.any(Function));
      expect(onResizing).not.toHaveBeenCalled();
      expect(onResizeEnd).not.toHaveBeenCalled();
      removeListener.mockRestore();
    });
  });

  describe('a ref on Split.Pane (#95)', () => {
    it('receives the pane handlers with manual resizers, as an object ref and as a callback ref', () => {
      const objectRef = React.createRef<SplitPaneHandlers>();
      const callbackRef = jest.fn();

      render(
        <Split>
          <Split.Pane ref={objectRef}>Pane 1</Split.Pane>
          <Split.Resizer />
          <Split.Pane ref={callbackRef}>Pane 2</Split.Pane>
        </Split>
      );

      const resizer = screen.getByLabelText('Resize');
      expect(objectRef.current?.splitPane).toBe(resizer.previousElementSibling);
      expect(typeof objectRef.current?.resetInitialSize).toBe('function');

      const handles = callbackRef.mock.calls.map(([handle]) => handle).filter(Boolean);
      expect(handles.length).toBeGreaterThan(0);
      expect(handles[handles.length - 1].splitPane).toBe(resizer.nextElementSibling);
    });

    it('receives the pane handlers with autoResizers', () => {
      const objectRef = React.createRef<SplitPaneHandlers>();

      render(
        <Split autoResizers>
          <Split.Pane>Pane 1</Split.Pane>
          <Split.Pane ref={objectRef}>Pane 2</Split.Pane>
        </Split>
      );

      const resizer = screen.getByLabelText('Resize');
      expect(objectRef.current?.splitPane).toBe(resizer.nextElementSibling);
      expect(typeof objectRef.current?.getMinWidth).toBe('function');
    });

    it('releases a callback ref on unmount', () => {
      const callbackRef = jest.fn();

      const { unmount } = render(
        <Split>
          {/* inline, so the handle's type comes from the pane's ref prop */}
          <Split.Pane ref={(handle) => callbackRef(handle?.splitPane ?? null)}>Pane 1</Split.Pane>
          <Split.Resizer />
          <Split.Pane>Pane 2</Split.Pane>
        </Split>
      );

      unmount();
      expect(callbackRef).toHaveBeenLastCalledWith(null);
    });

    it('keeps one handle across renders, so a state setter can be the ref', () => {
      let latest: SplitPaneHandlers | null = null;
      let setMin: (value: number) => void = () => {};
      const seen = new Set<SplitPaneHandlers>();

      // Re-renders from its own state: the rerender of the test helper remounts the tree
      function Harness() {
        const [pane, setPane] = React.useState<SplitPaneHandlers | null>(null);
        const [minWidth, setMinWidth] = React.useState(100);
        setMin = setMinWidth;
        latest = pane;
        if (pane) {
          seen.add(pane);
        }
        return (
          <Split>
            <Split.Pane ref={setPane} minWidth={minWidth}>
              Pane 1
            </Split.Pane>
            <Split.Resizer />
            <Split.Pane>Pane 2</Split.Pane>
          </Split>
        );
      }

      render(<Harness />);
      expect(latest).not.toBeNull();
      expect(latest!.getMinWidth?.()).toBe(100);

      act(() => setMin(150));
      expect(seen.size).toBe(1);
      expect(latest!.getMinWidth?.()).toBe(150);
    });

    it('settles an inline callback ref that stores the handle, and keeps it when a pane is added', () => {
      let latest: SplitPaneHandlers | null = null;
      let addPane: () => void = () => {};
      const seen = new Set<SplitPaneHandlers>();

      function Harness() {
        const [pane, setPane] = React.useState<SplitPaneHandlers | null>(null);
        const [extra, setExtra] = React.useState(false);
        addPane = () => setExtra(true);
        latest = pane;
        if (pane) {
          seen.add(pane);
        }
        return (
          <Split>
            {[
              <Split.Pane key="one" ref={(handle) => setPane(handle)}>
                Pane 1
              </Split.Pane>,

              <Split.Resizer key="r1" />,

              <Split.Pane key="two">Pane 2</Split.Pane>,

              // An array, not `extra && …`: React.Children.count must change for Split to rebuild its refs

              ...(extra
                ? [<Split.Resizer key="r2" />, <Split.Pane key="three">Pane 3</Split.Pane>]
                : []),
            ]}
          </Split>
        );
      }

      render(<Harness />);
      expect(latest).not.toBeNull();

      act(() => addPane());
      expect(screen.getAllByLabelText('Resize')).toHaveLength(2);
      expect(seen.size).toBe(1);
      expect(latest!.splitPane).toBe(screen.getAllByLabelText('Resize')[0].previousElementSibling);
    });

    it('does not detach a consumer callback ref when a sibling pane is added', () => {
      const callbackRef = jest.fn();
      let addPane: () => void = () => {};

      function Harness() {
        const [extra, setExtra] = React.useState(false);
        addPane = () => setExtra(true);
        return (
          <Split>
            {[
              <Split.Pane key="one" ref={callbackRef}>
                Pane 1
              </Split.Pane>,

              <Split.Resizer key="r1" />,

              <Split.Pane key="two">Pane 2</Split.Pane>,

              // An array, not `extra && …`: React.Children.count must change for Split to rebuild its refs

              ...(extra
                ? [<Split.Resizer key="r2" />, <Split.Pane key="three">Pane 3</Split.Pane>]
                : []),
            ]}
          </Split>
        );
      }

      render(<Harness />);
      const callsBefore = callbackRef.mock.calls.length;
      act(() => addPane());
      expect(callbackRef.mock.calls.length).toBe(callsBefore);
    });

    it('takes a percentage limit of the dimension its getter names', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      render(
        <Split orientation="horizontal">
          <Split.Pane ref={paneRef} minWidth="25%" minHeight="25%">
            Pane 1
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane>Pane 2</Split.Pane>
        </Split>
      );
      const container = paneRef.current!.splitPane!.parentElement as HTMLElement;
      jest.spyOn(container, 'getBoundingClientRect').mockImplementation(
        () =>
          ({
            width: 800,
            height: 400,
            top: 0,
            left: 0,
            right: 800,
            bottom: 400,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          }) as DOMRect
      );
      expect(paneRef.current!.getMinWidth?.()).toBe(200);
      expect(paneRef.current!.getMinHeight?.()).toBe(100);
    });

    it('keeps the resizer working when the panes carry refs of their own', () => {
      const firstRef = React.createRef<SplitPaneHandlers>();
      const secondRef = React.createRef<SplitPaneHandlers>();

      render(
        <Split step={10}>
          <Split.Pane ref={firstRef} initialWidth={300}>
            Pane 1
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane ref={secondRef} initialWidth={700}>
            Pane 2
          </Split.Pane>
        </Split>
      );

      const resizer = screen.getByLabelText('Resize');
      const pane1 = resizer.previousElementSibling as HTMLDivElement;
      const pane2 = resizer.nextElementSibling as HTMLDivElement;
      pane1.style.width = '300px';
      pane2.style.width = '700px';
      mockPaneRect(pane1, 300, 200);
      mockPaneRect(pane2, 700, 200);

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

      expect(pane1.style.width).toBe('310px');
      expect(pane2.style.width).toBe('690px');
      expect(firstRef.current?.splitPane).toBe(pane1);
      expect(secondRef.current?.splitPane).toBe(pane2);
    });
  });

  describe('a disabled resizer (#93)', () => {
    it.each(['vertical', 'horizontal'] as const)(
      'ignores a mouse drag and fires no resize event (%s)',
      (orientation) => {
        const onResizeStart = jest.fn();
        const onResizing = jest.fn();
        const onResizeEnd = jest.fn();
        const { resizer, dragTo, sizes } = setupSplit({
          orientation,
          resizerProps: { disabled: true, onResizeStart, onResizing, onResizeEnd },
        });

        press(resizer);
        dragTo(500);
        fireEvent.mouseUp(document);

        expect(sizes()).toEqual(['300px', '700px']);
        expect(onResizeStart).not.toHaveBeenCalled();
        expect(onResizing).not.toHaveBeenCalled();
        expect(onResizeEnd).not.toHaveBeenCalled();
        expect(document.body.style.cursor).not.toBe(
          orientation === 'vertical' ? 'col-resize' : 'row-resize'
        );
      }
    );

    it('ignores a touch drag', () => {
      const onResizeStart = jest.fn();
      const { resizer, sizes } = setupSplit({ resizerProps: { disabled: true, onResizeStart } });

      fireEvent.touchStart(resizer, { touches: [{ clientX: 305 }] });
      fireEvent.touchMove(document, { touches: [{ clientX: 505 }] });
      fireEvent.touchEnd(document);

      expect(sizes()).toEqual(['300px', '700px']);
      expect(onResizeStart).not.toHaveBeenCalled();
    });

    it.each([
      ['vertical', 'ArrowRight'],
      ['horizontal', 'ArrowDown'],
    ] as const)('ignores the arrow keys (%s)', (orientation, key) => {
      const onResizing = jest.fn();
      const { resizer, sizes } = setupSplit({
        orientation,
        resizerProps: { disabled: true, onResizing },
      });

      resizer.focus();
      fireEvent.keyDown(resizer, { key, code: key });
      fireEvent.keyDown(resizer, { key, code: key, shiftKey: true });

      expect(sizes()).toEqual(['300px', '700px']);
      expect(onResizing).not.toHaveBeenCalled();
    });

    it('does not reset on a double-click, but still calls onDoubleClick', () => {
      const onDoubleClick = jest.fn();
      const onResizing = jest.fn();
      const onResizeEnd = jest.fn();
      const { pane1, pane2, resizer, sizes } = setupSplit({
        resizerProps: { disabled: true, onDoubleClick, onResizing, onResizeEnd },
      });
      pane1.style.width = '500px';
      pane2.style.width = '500px';

      fireEvent.doubleClick(resizer);

      expect(sizes()).toEqual(['500px', '500px']);
      expect(onDoubleClick).toHaveBeenCalledTimes(1);
      expect(onResizing).not.toHaveBeenCalled();
      expect(onResizeEnd).not.toHaveBeenCalled();
    });

    it('ends a drag in progress when the resizer becomes disabled', () => {
      const { resizer, dragTo, sizes, setDisabled, onResizeEnd } = setupStatefulSplit();

      press(resizer);
      dragTo(250);
      expect(sizes()).toEqual(['250px', '750px']);

      setDisabled(true);
      expect(onResizeEnd).toHaveBeenCalledTimes(1);
      expect(document.body.style.cursor).toBe('initial');

      dragTo(400);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['250px', '750px']);
      expect(onResizeEnd).toHaveBeenCalledTimes(1);
    });

    it('never snaps', () => {
      const onSnap = jest.fn();
      const { resizer, dragTo } = setupSplit({
        splitProps: { snapPoints: [400], step: 95 },
        resizerProps: { disabled: true, onSnap },
      });

      press(resizer);
      dragTo(402);
      fireEvent.mouseUp(document);
      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });

      expect(onSnap).not.toHaveBeenCalled();
      expect(resizer).not.toHaveAttribute('data-snapping');
    });

    it('carries aria-disabled and data-disabled, and leaves the tab order', () => {
      const { resizer } = setupSplit({ resizerProps: { disabled: true } });

      expect(resizer).toHaveAttribute('aria-disabled', 'true');
      expect(resizer).toHaveAttribute('data-disabled');
      expect(resizer).toHaveAttribute('tabindex', '-1');
      // No native disabled attribute: it would swallow the events of a tooltip or a custom handler
      expect(resizer).not.toHaveAttribute('disabled');
    });

    it('has none of the disabled attributes by default', () => {
      const { resizer } = setupSplit();

      expect(resizer).not.toHaveAttribute('aria-disabled');
      expect(resizer).not.toHaveAttribute('data-disabled');
      expect(resizer).not.toHaveAttribute('tabindex');
    });

    it('cascades from Split to every resizer, autoResizers included', () => {
      const { resizer, dragTo, sizes } = setupSplit({
        splitProps: { autoResizers: true, disabled: true },
      });

      press(resizer);
      dragTo(500);
      fireEvent.mouseUp(document);

      expect(resizer).toHaveAttribute('data-disabled');
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('lets a resizer opt back in under a disabled Split', () => {
      const { resizer, dragTo, sizes } = setupSplit({
        splitProps: { disabled: true },
        resizerProps: { disabled: false },
      });

      press(resizer);
      dragTo(500);
      fireEvent.mouseUp(document);

      expect(resizer).not.toHaveAttribute('data-disabled');
      expect(sizes()).toEqual(['500px', '500px']);
    });

    it('takes disabled from the resizerProps of Split.Dynamic', () => {
      render(
        <Split>
          {Split.Dynamic({
            panes: [
              { id: 'a', content: 'Pane 1', resizerProps: { disabled: true } },
              { id: 'b', content: 'Pane 2', resizerProps: { disabled: false } },
              { id: 'c', content: 'Pane 3' },
            ],
          })}
        </Split>
      );

      const [first, second] = screen.getAllByLabelText('Resize');
      expect(first).toHaveAttribute('data-disabled');
      expect(second).not.toHaveAttribute('data-disabled');
    });
  });

  describe('the separator semantics (#56)', () => {
    const values = (resizer: HTMLElement) =>
      ['aria-valuemin', 'aria-valuenow', 'aria-valuemax'].map((name) => resizer.getAttribute(name));
    const key = (resizer: HTMLElement, code: string, init: object = {}) => {
      resizer.focus();
      fireEvent.keyDown(resizer, { key: code, code, ...init });
    };

    it.each(['vertical', 'horizontal'] as const)(
      'is a separator with the orientation of a %s split',
      (orientation) => {
        setupSplit({ orientation });
        expect(screen.getByRole('separator', { name: 'Resize' })).toHaveAttribute(
          'aria-orientation',
          orientation
        );
      }
    );

    it('points at the pane before it, by its own id when it has one', () => {
      const { resizer, pane1 } = setupSplit();
      expect(pane1.id).not.toBe('');
      expect(resizer).toHaveAttribute('aria-controls', pane1.id);
    });

    it('keeps an id set on the pane', () => {
      const { resizer, pane1 } = setupSplit({ beforeProps: { id: 'files' } as TestPaneProps });
      expect(pane1.id).toBe('files');
      expect(resizer).toHaveAttribute('aria-controls', 'files');
    });

    it('gives its position as a share of the panes, with the reachable range', () => {
      const { resizer, dragTo } = setupSplit({
        beforeProps: { minWidth: 100 },
        afterProps: { minWidth: 200, maxWidth: 850 },
      });

      press(resizer);
      dragTo(400);
      fireEvent.mouseUp(document);

      // The pane before stops at 150, where the one after reaches its max, not at its own min
      expect(values(resizer)).toEqual(['15', '40', '80']);
    });

    it('follows the arrow keys', () => {
      const { resizer } = setupSplit({ splitProps: { step: 50 } });
      key(resizer, 'ArrowRight');
      expect(values(resizer)).toEqual(['0', '35', '100']);
    });

    it('stands still in its range next to a collapsed pane', () => {
      const { resizer } = setupSplit({ beforeProps: { collapsible: true, collapsedSize: 50 } });
      key(resizer, 'Enter');
      expect(values(resizer)).toEqual(['5', '5', '5']);
    });

    it('goes to the reachable limits with Home and End, past the snap points', () => {
      const { resizer, sizes } = setupSplit({
        splitProps: { snapPoints: [105, 690] },
        beforeProps: { minWidth: 100 },
        afterProps: { minWidth: 300 },
      });

      key(resizer, 'Home');
      expect(sizes()).toEqual(['100px', '900px']);
      key(resizer, 'End');
      expect(sizes()).toEqual(['700px', '300px']);
    });

    it('goes to the limits in horizontal orientation, and on the numeric keypad', () => {
      const { resizer, sizes } = setupSplit({
        orientation: 'horizontal',
        beforeProps: { minHeight: 100 },
      });
      key(resizer, 'Home', { code: 'Numpad7' });
      expect(sizes()).toEqual(['100px', '900px']);
    });

    it('never collapses or opens a pane with Home and End', () => {
      const onCollapseChange = jest.fn();
      const { resizer, sizes } = setupSplit({
        beforeProps: { collapsible: true, collapseThreshold: 150, minWidth: 100, onCollapseChange },
      });

      key(resizer, 'Home');
      // The threshold: below it the pane would collapse
      expect(sizes()).toEqual(['150px', '850px']);
      expect(onCollapseChange).not.toHaveBeenCalled();

      key(resizer, 'Enter');
      expect(sizes()).toEqual(['0px', '1000px']);
      key(resizer, 'End');
      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('never collapses a pane with no minimum with Home', () => {
      const onCollapseChange = jest.fn();
      const { resizer, sizes } = setupSplit({
        beforeProps: { collapsible: true, collapseThreshold: 80, onCollapseChange },
      });
      key(resizer, 'Home');
      expect(sizes()).toEqual(['80px', '920px']);
      expect(onCollapseChange).not.toHaveBeenCalled();
    });

    it('leaves a snap point with an arrow key, however short the step', () => {
      const { resizer, sizes } = setupSplit({
        splitProps: { snapPoints: [300], snapTolerance: 10 },
      });
      key(resizer, 'ArrowRight');
      expect(sizes()).toEqual(['308px', '692px']);
      key(resizer, 'ArrowLeft');
      expect(sizes()).toEqual(['300px', '700px']);
      key(resizer, 'ArrowLeft');
      expect(sizes()).toEqual(['292px', '708px']);
    });

    it('ignores Home and End when disabled', () => {
      const { resizer, sizes } = setupSplit({ resizerProps: { disabled: true } });
      key(resizer, 'Home');
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('describes every resizer of a split with autoResizers and Split.Dynamic', () => {
      render(
        <>
          <Split autoResizers>
            <Split.Pane>1</Split.Pane>
            <Split.Pane>2</Split.Pane>
            <Split.Pane>3</Split.Pane>
          </Split>
          <Split>
            {Split.Dynamic({
              panes: [
                { id: 'a', content: 'a' },
                { id: 'b', content: 'b' },
              ],
            })}
          </Split>
        </>
      );

      const separators = screen.getAllByRole('separator');
      expect(separators).toHaveLength(3);
      separators.forEach((separator) => {
        expect(separator).toHaveAttribute('aria-valuenow');
        expect(separator).toHaveAttribute('aria-controls', separator.previousElementSibling!.id);
      });
    });
  });

  describe('right-to-left layouts (#57)', () => {
    // jsdom does not compute `direction` from the `dir` attribute: the nearest one sets it, as in HTML
    let computedStyle: jest.SpyInstance;
    beforeEach(() => {
      const original = window.getComputedStyle.bind(window);
      computedStyle = jest.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
        const style = original(element);
        const direction = element.closest('[dir]')?.getAttribute('dir') ?? 'ltr';
        return new Proxy(style, {
          get: (target, name) => {
            const value = name === 'direction' ? direction : Reflect.get(target, name, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      });
    });
    afterEach(() => {
      computedStyle.mockRestore();
      document.documentElement.removeAttribute('dir');
    });

    function setupRtl(
      splitProps: TestSplitProps = {},
      wrap: (split: React.ReactElement) => React.ReactElement = (split) => (
        <div dir="rtl">{split}</div>
      )
    ) {
      render(
        wrap(
          <Split {...splitProps}>
            <Split.Pane initialWidth={300} initialHeight={300}>
              Pane 1
            </Split.Pane>
            <Split.Resizer />
            <Split.Pane initialWidth={700} initialHeight={700}>
              Pane 2
            </Split.Pane>
          </Split>
        )
      );
      return wireSplit(splitProps.orientation !== 'horizontal');
    }

    const press = (resizer: HTMLElement, code: string) => {
      resizer.focus();
      fireEvent.keyDown(resizer, { key: code, code });
    };

    it('grows the leading pane when the resizer moves towards the end of the line, on the left', () => {
      const { resizer, sizes } = setupRtl();
      fireEvent.mouseDown(resizer, { clientX: 305, clientY: 0 });
      fireEvent.mouseMove(document, { clientX: 255, clientY: 0 });
      expect(sizes()).toEqual(['350px', '650px']);
    });

    it('moves the resizer the way the arrow keys point', () => {
      const { resizer, sizes } = setupRtl({ step: 50 });
      press(resizer, 'ArrowLeft');
      expect(sizes()).toEqual(['350px', '650px']);
      press(resizer, 'ArrowRight');
      press(resizer, 'ArrowRight');
      expect(sizes()).toEqual(['250px', '750px']);
    });

    it('keeps Home, End and snapFrom on the reading order', () => {
      const { resizer, sizes } = setupRtl({ step: 95, snapPoints: [400], snapFrom: 'before' });
      press(resizer, 'ArrowLeft');
      expect(sizes()).toEqual(['400px', '600px']);
      press(resizer, 'Home');
      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('leaves a horizontal split alone', () => {
      const { resizer, sizes } = setupRtl({ orientation: 'horizontal', step: 50 });
      press(resizer, 'ArrowDown');
      expect(sizes()).toEqual(['350px', '650px']);
    });

    it('follows the direction Mantine sets on the document', async () => {
      const setter = { setDirection: (_dir: 'ltr' | 'rtl') => {} };
      function Direction({ children }: { children?: React.ReactNode }) {
        setter.setDirection = useDirection().setDirection;
        return <>{children}</>;
      }

      const { resizer, sizes } = setupRtl({ step: 50 }, (split) => (
        <DirectionProvider>
          <Direction>{split}</Direction>
        </DirectionProvider>
      ));

      press(resizer, 'ArrowRight');
      expect(sizes()).toEqual(['350px', '650px']);
      // Async: the provider hears about its own change of the document from a mutation observer
      await act(async () => setter.setDirection('rtl'));
      press(resizer, 'ArrowRight');
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('follows a left-to-right island in a right-to-left page', () => {
      document.documentElement.setAttribute('dir', 'rtl');
      const { resizer, sizes } = setupRtl({ step: 50 }, (split) => <div dir="ltr">{split}</div>);
      press(resizer, 'ArrowRight');
      expect(sizes()).toEqual(['350px', '650px']);
    });
  });

  describe('space redistribution (#59)', () => {
    it('stops at the neighbour by default', () => {
      const { drag, sizes } = setupThreePanes();
      drag(0)(150);
      expect(sizes()).toEqual([300, 100, 200]);
    });

    it('resets every pane on a double-click, the one that gave space too', () => {
      const onSizesChange = jest.fn();
      const events = { onResizing: jest.fn(), onResizeEnd: jest.fn() };
      const { drag, resizers, sizes } = setupThreePanes(
        { redistribute: 'nearest', onSizesChange },
        [{}, {}, events]
      );
      drag(0)(150);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([350, 100, 150]);
      events.onResizeEnd.mockClear();

      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([200, 200, 200]);
      expect(onSizesChange).toHaveBeenLastCalledWith([200, 200, 200]);
      expect(events.onResizeEnd.mock.calls).toEqual([[{ width: 200, height: 200 }]]);
    });

    it('resets only the two panes around the resizer without a strategy', () => {
      const { drag, resizers, sizes } = setupThreePanes();
      drag(1)(50);
      fireEvent.mouseUp(document);
      drag(0)(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([250, 200, 150]);
      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([200, 200, 150]);
    });

    it('borrows from the pane past the neighbour with nearest, and gives it back on the way', () => {
      const { drag, sizes } = setupThreePanes({ redistribute: 'nearest' });
      const to = drag(0);
      to(80);
      expect(sizes()).toEqual([280, 120, 200]);
      to(150);
      expect(sizes()).toEqual([350, 100, 150]);
      to(80);
      expect(sizes()).toEqual([280, 120, 200]);
      to(-50);
      expect(sizes()).toEqual([150, 250, 200]);
      to(0);
      expect(sizes()).toEqual([200, 200, 200]);
    });

    it('takes equal shares with equal, towards the first pane too', () => {
      const { drag, sizes } = setupThreePanes({ redistribute: 'equal' });
      drag(1)(-60);
      expect(sizes()).toEqual([170, 170, 260]);
    });

    it('follows the arrow keys, Home and End, and gives the resizer that range', () => {
      const { key, sizes, resizers } = setupThreePanes({ redistribute: 'nearest', step: 150 });
      key(0, 'ArrowRight');
      expect(sizes()).toEqual([350, 100, 150]);
      expect(resizers[0]).toHaveAttribute('aria-valuemax', '67');
      key(0, 'End');
      expect(sizes()).toEqual([400, 100, 100]);
      key(0, 'Home');
      expect(sizes()).toEqual([100, 400, 100]);
    });

    it('reports the resize to a farther pane once the drag reaches it', () => {
      const events = { onResizeStart: jest.fn(), onResizing: jest.fn(), onResizeEnd: jest.fn() };
      const { drag } = setupThreePanes({ redistribute: 'nearest' }, [{}, {}, events]);

      const to = drag(0);
      to(80);
      expect(events.onResizeStart).not.toHaveBeenCalled();
      to(150);
      to(160);
      fireEvent.mouseUp(document);

      expect(events.onResizeStart).toHaveBeenCalledTimes(1);
      expect(events.onResizing).toHaveBeenLastCalledWith({ width: 140, height: 200 });
      expect(events.onResizeEnd).toHaveBeenCalledTimes(1);
      expect(events.onResizeEnd).toHaveBeenCalledWith({ width: 140, height: 200 });
    });

    it('collapses the neighbour, then borrows from the next pane, and undoes both on the way back', () => {
      const onCollapseChange = jest.fn();
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { drag, sizes } = setupThreePanes({ redistribute: 'nearest' }, [
        {},
        { collapsible: true, onCollapseChange, ref: paneRef },
        {},
      ]);

      const to = drag(0);
      to(120);
      expect(sizes()).toEqual([400, 0, 200]);
      to(230);
      expect(sizes()).toEqual([430, 0, 170]);
      to(50);
      expect(sizes()).toEqual([250, 150, 200]);
      expect(onCollapseChange.mock.calls).toEqual([[true], [false]]);

      to(120);
      fireEvent.mouseUp(document);
      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual([200, 200, 200]);
    });

    it('does not flicker a pane that collapsed at its edge', () => {
      const onCollapseChange = jest.fn();
      const { drag, sizes } = setupThreePanes({ redistribute: 'nearest' }, [
        {},
        { collapsible: true, minWidth: 0, onCollapseChange },
        {},
      ]);
      const to = drag(0);
      to(200);
      to(199);
      to(198);
      expect(sizes()).toEqual([400, 0, 200]);
      expect(onCollapseChange).toHaveBeenCalledTimes(1);
      to(190);
      expect(sizes()).toEqual([390, 10, 200]);
    });

    it('hands a custom function the drag from its start', () => {
      const redistribute = jest.fn(({ sizes, delta }) => [
        sizes[0] + delta,
        sizes[1],
        sizes[2] - delta,
      ]);
      const { drag, sizes } = setupThreePanes({ redistribute });
      const to = drag(0);
      to(30);
      to(60);
      expect(sizes()).toEqual([260, 200, 140]);
      expect(redistribute).toHaveBeenLastCalledWith(
        expect.objectContaining({ sizes: [200, 200, 200], resizerIndex: 0, delta: 60 })
      );
    });

    it('snaps while it borrows', () => {
      const { drag, sizes } = setupThreePanes({ redistribute: 'nearest', snapPoints: [350] });
      drag(0)(144);
      expect(sizes()).toEqual([350, 100, 150]);
    });

    it('works with the panes of Split.Dynamic', () => {
      render(
        <Split redistribute="nearest">
          {Split.Dynamic({
            panes: ['a', 'b', 'c'].map((id) => ({
              id,
              content: id,
              initialWidth: 200,
              minWidth: 100,
            })),
          })}
        </Split>
      );
      const { drag, sizes } = wireThreePanes();
      drag(0)(150);
      expect(sizes()).toEqual([350, 100, 150]);
    });
  });

  describe('controlled sizes and splitRef (#58)', () => {
    type Sizes = Array<number | string>;

    /**
     * Three controlled panes in a 620 pixel container. `accept` turns the reported sizes into the
     * next state; without it the parent refuses every change.
     */
    function setupControlled({
      initial = [200, 200, 200] as Sizes,
      accept,
      live = false,
      splitProps = {},
      paneProps = {},
    }: {
      initial?: Sizes;
      accept?: (sizes: number[]) => Sizes;
      live?: boolean;
      splitProps?: TestSplitProps;
      paneProps?: TestPaneProps;
    } = {}) {
      const onSizesChange = jest.fn();
      const onSizesChanging = jest.fn();
      const splitRef = React.createRef<SplitHandlers>();
      const setters = { setSizes: (_sizes: Sizes) => {} };

      function Harness() {
        const [sizes, setSizes] = React.useState(initial);
        setters.setSizes = setSizes;

        return (
          <Split
            autoResizers
            sizes={sizes}
            onSizesChange={(next) => {
              onSizesChange(next);
              accept && setSizes(accept(next));
            }}
            onSizesChanging={(next) => {
              onSizesChanging(next);
              live && setSizes(next);
            }}
            splitRef={splitRef}
            {...splitProps}
          >
            {[0, 1, 2].map((i) => (
              <Split.Pane key={i} initialWidth={200} {...paneProps}>
                Pane {i + 1}
              </Split.Pane>
            ))}
          </Split>
        );
      }

      render(<Harness />);
      const three = wireThreePanes();
      jest
        .spyOn(three.panes[0].parentElement!, 'getBoundingClientRect')
        .mockReturnValue({ width: 620, height: 200 } as DOMRect);

      return {
        ...three,
        onSizesChange,
        onSizesChanging,
        splitRef,
        setSizes: (sizes: Sizes) => act(() => setters.setSizes(sizes)),
      };
    }

    it('lays the panes out at the sizes, in any unit, instead of the initial ones', () => {
      const { sizes, setSizes } = setupControlled({ initial: [100, 300, 200] });
      expect(sizes()).toEqual([100, 300, 200]);
      // Of the 600 pixels the two resizers leave
      setSizes(['50%', '10rem', '150px']);
      expect(sizes()).toEqual([300, 160, 150]);
    });

    it('keeps the sizes within the limits of each pane', () => {
      const { sizes, setSizes } = setupControlled({ paneProps: { minWidth: 100, maxWidth: 350 } });
      setSizes([20, 500, 200]);
      expect(sizes()).toEqual([100, 350, 200]);
    });

    it('reports a drag once at its end, and stays where the parent agrees', () => {
      const { drag, sizes, onSizesChange } = setupControlled({ accept: (next) => next });
      const to = drag(0);
      to(20);
      to(50);
      expect(onSizesChange).not.toHaveBeenCalled();
      fireEvent.mouseUp(document);
      expect(onSizesChange.mock.calls).toEqual([[[250, 150, 200]]]);
      expect(sizes()).toEqual([250, 150, 200]);
    });

    it('goes back when the parent keeps its sizes', () => {
      const onCollapseChange = jest.fn();
      const { drag, key, sizes, onSizesChange } = setupControlled({
        paneProps: { collapsible: true, collapseThreshold: 50, onCollapseChange },
      });

      drag(0)(50);
      expect(sizes()).toEqual([250, 150, 200]);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([200, 200, 200]);

      key(0, 'ArrowRight');
      expect(sizes()).toEqual([200, 200, 200]);

      key(0, 'Enter');
      expect(sizes()).toEqual([200, 200, 200]);
      expect(onCollapseChange.mock.calls).toEqual([[true], [false]]);
      expect(onSizesChange.mock.calls).toEqual([
        [[250, 150, 200]],
        [[208, 192, 200]],
        [[0, 400, 200]],
      ]);
    });

    it('settles on what the parent makes of a change', () => {
      const snapTo50 = (sizes: number[]) => sizes.map((size) => Math.round(size / 50) * 50);
      const { drag, sizes } = setupControlled({ accept: snapTo50 });
      drag(0)(40);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([250, 150, 200]);
    });

    it('says nothing for a press that moves nothing', () => {
      const { drag, onSizesChange } = setupControlled({ accept: (next) => next });
      drag(0);
      fireEvent.mouseUp(document);
      expect(onSizesChange).not.toHaveBeenCalled();
    });

    it('reports every move of a drag to onSizesChanging, and only the moves', () => {
      const { drag, key, sizes, onSizesChanging } = setupControlled({
        accept: (next) => next,
        live: true,
      });
      const to = drag(0);
      to(20);
      to(20);
      to(50);
      expect(sizes()).toEqual([250, 150, 200]);
      fireEvent.mouseUp(document);
      expect(onSizesChanging.mock.calls).toEqual([[[220, 180, 200]], [[250, 150, 200]]]);
      expect(sizes()).toEqual([250, 150, 200]);

      key(0, 'ArrowRight');
      expect(onSizesChanging).toHaveBeenCalledTimes(2);
    });

    it('leaves a drag in progress alone, and applies the parent sizes at its end', () => {
      const { drag, sizes, setSizes } = setupControlled();
      drag(0)(50);
      setSizes([100, 100, 400]);
      expect(sizes()).toEqual([250, 150, 200]);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([100, 100, 400]);
    });

    it('resets to the initial sizes on a double-click, and reports them', () => {
      const { resizers, sizes, onSizesChange } = setupControlled({
        initial: [100, 300, 200],
        accept: (next) => next,
      });
      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([200, 200, 200]);
      expect(onSizesChange.mock.calls).toEqual([[[200, 200, 200]]]);
    });

    it('collapses a pane at its collapsed size, and opens it again', () => {
      const onCollapseChange = jest.fn();
      const { panes, sizes, setSizes } = setupControlled({
        paneProps: { collapsible: true, minWidth: 100, collapsedSize: 20, onCollapseChange },
      });
      setSizes([0, 400, 200]);
      expect(sizes()).toEqual([20, 400, 200]);
      expect(panes[0]).toHaveAttribute('data-collapsed');
      setSizes([200, 200, 200]);
      expect(panes[0]).not.toHaveAttribute('data-collapsed');
      expect(onCollapseChange.mock.calls).toEqual([[true], [false]]);
    });

    it('scales a dragged layout with the container, and a percentage by itself', () => {
      const container = mockContainerResize();
      try {
        const { drag, sizes, setSizes, panes } = setupControlled({ accept: (next) => next });
        container.resize(620);
        drag(0)(100);
        fireEvent.mouseUp(document);
        expect(sizes()).toEqual([300, 100, 200]);
        container.resize(1220);
        expect(sizes()).toEqual([600, 200, 200]);

        const root = panes[0].parentElement!;
        (root.getBoundingClientRect as jest.Mock).mockReturnValue({ width: 1220, height: 200 });
        setSizes(['25%', 200, 200]);
        expect(sizes()).toEqual([300, 200, 200]);
        (root.getBoundingClientRect as jest.Mock).mockReturnValue({ width: 620, height: 200 });
        container.resize(620);
        expect(sizes()[0]).toBe(150);
      } finally {
        container.restore();
      }
    });

    it('goes on following the container in percentages after a change, pane by pane', () => {
      const container = mockContainerResize();
      try {
        const { drag, key, sizes, setSizes, panes } = setupControlled({
          accept: (next) => next,
          paneProps: { initialWidth: undefined },
        });
        const root = panes[0].parentElement!.getBoundingClientRect as jest.Mock;
        const resize = (width: number) => {
          root.mockReturnValue({ width, height: 200 });
          container.resize(width);
        };
        resize(620);
        setSizes(['25%', '50%', '25%']);
        expect(sizes()).toEqual([150, 300, 150]);

        // The third pane is not part of the drag
        drag(0)(30);
        fireEvent.mouseUp(document);
        expect(sizes()).toEqual([180, 270, 150]);
        resize(1220);
        expect(sizes()).toEqual([360, 540, 300]);

        // And a key counts as a drag does: the next resize starts from where it left the panes
        key(0, 'ArrowRight');
        expect(sizes()).toEqual([368, 532, 300]);
        resize(620);
        expect(sizes()).toEqual([184, 266, 150]);
      } finally {
        container.restore();
      }
    });

    it('leaves the size of a pane to the page when its unit cannot be measured', () => {
      render(
        <Split autoResizers>
          <Split.Pane initialWidth="20vw">1</Split.Pane>
          <Split.Pane>2</Split.Pane>
        </Split>
      );
      expect(screen.getByLabelText('Resize').previousElementSibling).toHaveStyle({ width: 'auto' });
    });

    describe('a split that mounts hidden', () => {
      function setupHidden(splitProps: TestSplitProps, paneProps: TestPaneProps = {}) {
        const container = mockContainerResize();
        let width = 0;
        const rect = jest
          .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
          .mockImplementation(function measure(this: HTMLElement) {
            return { width: Number.parseFloat(this.style.width) || width, height: 200 } as DOMRect;
          });
        const splitRef = React.createRef<SplitHandlers>();
        render(
          <Split autoResizers splitRef={splitRef} {...splitProps}>
            {[0, 1, 2].map((i) => (
              <Split.Pane key={i} data-testid={`pane-${i}`} {...paneProps}>
                {i}
              </Split.Pane>
            ))}
          </Split>
        );
        screen.getAllByLabelText('Resize').forEach((resizer) => {
          resizer.style.width = '10px';
        });
        return {
          splitRef,
          size: () => screen.getByTestId('pane-1').style.width,
          show: () => {
            width = 620;
            container.resize(620);
          },
          restore: () => {
            container.restore();
            rect.mockRestore();
          },
        };
      }

      it('takes its percentages when it appears', () => {
        const { size, show, restore } = setupHidden({}, { initialWidth: '25%', minWidth: 20 });
        try {
          expect(size()).toBe('20px');
          show();
          expect(size()).toBe('155px');
        } finally {
          restore();
        }
      });

      it('takes its controlled percentages, and never says a pane collapsed', () => {
        const onCollapseChange = jest.fn();
        const { size, show, restore } = setupHidden(
          { sizes: ['25%', '50%', '25%'] },
          { collapsible: true, onCollapseChange }
        );
        try {
          show();
          expect(size()).toBe('300px');
          expect(onCollapseChange).not.toHaveBeenCalled();
        } finally {
          restore();
        }
      });

      it('takes the percentages it was given meanwhile, not the initial ones', () => {
        const { size, show, splitRef, restore } = setupHidden({}, { initialWidth: '25%' });
        try {
          act(() => splitRef.current!.setSizes(['20%', '60%', '20%']));
          show();
          expect(size()).toBe('372px');
        } finally {
          restore();
        }
      });
    });

    describe('a layout that comes back', () => {
      let container: ReturnType<typeof mockContainerResize>;
      beforeEach(() => {
        container = mockContainerResize();
      });
      afterEach(() => container.restore());

      /** Three panes at 25%, 50% and 25% of 600 pixels, that refuse a change until told otherwise */
      function setupPercent(paneProps: TestPaneProps = {}, initial = ['25%', '50%', '25%']) {
        const split = setupControlled({
          initial,
          paneProps: { initialWidth: undefined, ...paneProps },
        });
        const root = split.panes[0].parentElement!.getBoundingClientRect as jest.Mock;
        const resize = (width: number) => {
          root.mockReturnValue({ width, height: 200 });
          container.resize(width);
        };
        resize(620);
        const last = () => split.onSizesChange.mock.lastCall![0] as number[];
        const dragBy = (index: number, delta: number) => {
          split.drag(index)(delta);
          fireEvent.mouseUp(document);
          return last();
        };
        return { ...split, resize, dragBy, last };
      }

      it('follows the container when the parent accepts it later', () => {
        const { dragBy, setSizes, sizes, resize } = setupPercent();
        const next = dragBy(0, 30);
        expect(sizes()).toEqual([150, 300, 150]);
        setSizes(next);
        expect(sizes()).toEqual([180, 270, 150]);
        resize(1220);
        expect(sizes()).toEqual([360, 540, 300]);
      });

      it.each([
        ['as they are', (size: number) => size],
        ['rounded', Math.round],
        ['cut to whole pixels', Math.floor],
      ])('fits the container of now when an undo brings its pixels back %s', (_, store) => {
        const percent = ['25.3%', '50%', '24.7%'];
        const { dragBy, setSizes, sizes, resize } = setupPercent({}, percent);
        const first = dragBy(0, 30);
        expect(first[0]).toBeCloseTo(181.8);
        setSizes(first.map(store));
        setSizes(dragBy(1, 60));
        resize(1220);
        setSizes(first.map(store));
        const [before, middle, after] = sizes();
        expect(before).toBeCloseTo(363.6);
        expect(middle).toBeCloseTo(540);
        expect(after).toBeCloseTo(296.4);
      });

      it('leaves alone a layout that is only near one it reported', () => {
        const { dragBy, setSizes, sizes, resize } = setupPercent();
        setSizes(dragBy(0, 30));
        setSizes([182, 268, 150]);
        expect(sizes()).toEqual([182, 268, 150]);
        resize(1220);
        expect(sizes()[0]).toBe(182);
      });

      it('remembers a drag across a hundred arrow keys', () => {
        const { dragBy, key, last, setSizes, sizes, resize } = setupPercent();
        const first = dragBy(0, 30);
        setSizes(first);
        for (let i = 0; i < 60; i += 1) {
          key(0, 'ArrowRight');
          setSizes(last());
          key(0, 'ArrowLeft');
          setSizes(last());
        }
        resize(1220);
        setSizes(first);
        expect(sizes()).toEqual([360, 540, 300]);
      });

      it('never clamps again what it reported', () => {
        const { splitRef, sizes, last, setSizes } = setupPercent({
          maxWidth: 320,
          collapsible: true,
        });
        act(() => splitRef.current!.collapse(1));
        expect(sizes()).toEqual([150, 300, 150]);
        setSizes(last());
        expect(sizes()).toEqual([450, 0, 150]);
        act(() => splitRef.current!.expand(1));
        setSizes(last());
        expect(sizes()).toEqual([150, 300, 150]);
      });

      it('opens a pane at the size it had when the parent collapsed it, or answered late', () => {
        const { splitRef, sizes, last, setSizes } = setupPercent({
          collapsible: true,
          collapsedSize: 24,
        });
        for (let i = 0; i < 3; i += 1) {
          act(() => splitRef.current!.toggleCollapse(2));
          setSizes(last());
          expect(sizes()).toEqual([150, 426, 24]);
          act(() => splitRef.current!.toggleCollapse(2));
          setSizes(last());
          expect(sizes()).toEqual([150, 300, 150]);
        }
        setSizes([150, 426, 24]);
        act(() => splitRef.current!.expand(2));
        expect(last()).toEqual([150, 300, 150]);
      });

      it('takes shares of the space, and stands still when they come back', () => {
        const { resizers, dragBy, setSizes, sizes, last } = setupPercent();
        const toShares = (next: number[]) => next.map((size) => `${(100 * size) / 600}%`);
        setSizes(toShares(dragBy(0, 30)));
        expect(sizes()).toEqual([180, 270, 150]);
        for (let i = 0; i < 4; i += 1) {
          fireEvent.doubleClick(resizers[0]);
          setSizes(toShares(last()));
          expect(sizes()).toEqual([150, 300, 150]);
        }
      });

      it('keeps a rail collapsed when it comes back as a share', () => {
        const onCollapseChange = jest.fn();
        const { splitRef, sizes, last, setSizes } = setupPercent({
          collapsible: true,
          collapsedSize: 48,
          minWidth: 100,
          onCollapseChange,
        });
        act(() => splitRef.current!.collapse(0));
        setSizes(last().map((size) => `${(100 * size) / 600}%`));
        expect(sizes()).toEqual([48, 402, 150]);
        expect(onCollapseChange).toHaveBeenLastCalledWith(true);
      });

      it('keeps pixels of the parent as they are', () => {
        const { dragBy, setSizes, sizes, resize } = setupPercent();
        setSizes(dragBy(0, 30));
        setSizes(['25%', 345, 120]);
        resize(1220);
        expect(sizes()).toEqual([300, 345, 120]);
      });

      it('follows the container when a limit changes, as at a breakpoint', () => {
        let setMin!: (min: number) => void;
        function Harness() {
          const [sizes, setSizes] = React.useState<Sizes>(['30%', '70%']);
          const [min, set] = React.useState(100);
          setMin = (next) => act(() => set(next));
          return (
            <Split sizes={sizes} onSizesChange={setSizes}>
              <Split.Pane minWidth={min}>1</Split.Pane>
              <Split.Resizer />
              <Split.Pane>2</Split.Pane>
            </Split>
          );
        }
        render(<Harness />);
        const { pane1, resizer, sizes, dragTo } = wireSplit(true);
        const root = pane1.parentElement!;
        const resize = (width: number) => {
          root.getBoundingClientRect = () => ({ width, height: 200 }) as DOMRect;
          container.resize(width);
        };
        resize(1000);
        press(resizer);
        dragTo(400);
        fireEvent.mouseUp(document);
        // Of the 990 pixels the resizer leaves
        expect(sizes()).toEqual(['400px', '590px']);
        setMin(200);
        expect(sizes()).toEqual(['400px', '590px']);
        resize(1990);
        expect(sizes()).toEqual(['800px', '1180px']);
        setMin(850);
        expect(sizes()).toEqual(['850px', '1180px']);
      });
    });

    it('resets to the first sizes of as many panes, once a pane is added', () => {
      let add!: () => void;
      function Harness() {
        const [sizes, setSizes] = React.useState<Sizes>([300, 300]);
        add = () => act(() => setSizes([200, 200, 200]));
        return (
          <Split autoResizers sizes={sizes} onSizesChange={setSizes}>
            {sizes.map((_, i) => (
              <Split.Pane key={i}>{i}</Split.Pane>
            ))}
          </Split>
        );
      }
      render(<Harness />);
      add();
      const { drag, resizers, sizes } = wireThreePanes();
      drag(0)(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([250, 150, 200]);
      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([200, 200, 200]);
    });

    it('resets a pane to a first size at which it is collapsed', () => {
      const { drag, resizers, panes, sizes } = setupControlled({
        initial: [48, 352, 200],
        accept: (next) => next,
        paneProps: { initialWidth: undefined, collapsible: true, collapsedSize: 48 },
      });
      drag(0)(100);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([148, 252, 200]);
      expect(panes[0]).not.toHaveAttribute('data-collapsed');
      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([48, 352, 200]);
      expect(panes[0]).toHaveAttribute('data-collapsed');
    });

    it('resets a pane without an initial size to the first controlled one', () => {
      const { drag, resizers, sizes } = setupControlled({
        initial: [150, 300, 150],
        accept: (next) => next,
        paneProps: { initialWidth: undefined, minWidth: 80 },
      });
      drag(0)(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([200, 250, 150]);
      fireEvent.doubleClick(resizers[0]);
      expect(sizes()).toEqual([150, 300, 150]);
    });

    it('goes back to the parent sizes after two refused changes in a row', () => {
      const { sizes, splitRef, onSizesChange } = setupControlled({ initial: [300, 200, 100] });
      act(() => {
        splitRef.current!.setSizes([200, 300, 100]);
        splitRef.current!.setSizes([100, 400, 100]);
      });
      expect(onSizesChange).toHaveBeenCalledTimes(2);
      expect(sizes()).toEqual([300, 200, 100]);
    });

    it('tells the parent about a reset from the ref of a pane', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const onSizesChange = jest.fn();
      render(
        <Split sizes={[300, 700]} onSizesChange={onSizesChange}>
          <Split.Pane ref={paneRef} initialWidth={200}>
            1
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane>2</Split.Pane>
        </Split>
      );
      const { sizes } = wireSplit(true);

      act(() =>
        paneRef.current!.resetInitialSize!({
          preventDefault: jest.fn(),
          stopPropagation: jest.fn(),
        } as unknown as React.MouseEvent<HTMLButtonElement>)
      );
      expect(onSizesChange.mock.calls).toEqual([[[200, 700]]]);
      // Refused: the parent keeps its sizes
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it.each([
      ['manual resizers', false],
      ['autoResizers', true],
    ])('gives each pane the size of its new place when keyed panes swap, with %s', (_, auto) => {
      let swap!: () => void;
      function Harness() {
        const [order, setOrder] = React.useState(['a', 'b']);
        swap = () => act(() => setOrder(['b', 'a']));
        return (
          <Split autoResizers={auto} sizes={[200, 600]}>
            {order.flatMap((name, index) => [
              ...(index > 0 && !auto ? [<Split.Resizer key="resizer" />] : []),
              <Split.Pane key={name} data-testid={name}>
                {name}
              </Split.Pane>,
            ])}
          </Split>
        );
      }
      render(<Harness />);
      const pane = screen.getByTestId('a');
      const width = (name: string) => screen.getByTestId(name).style.width;
      expect([width('a'), width('b')]).toEqual(['200px', '600px']);
      swap();
      expect(screen.getByTestId('a')).toBe(pane);
      expect([width('b'), width('a')]).toEqual(['200px', '600px']);
    });

    describe('splitRef', () => {
      function setupRef(paneProps: TestPaneProps = {}, splitProps: TestSplitProps = {}) {
        const splitRef = React.createRef<SplitHandlers>();
        const onSizesChange = jest.fn();
        const three = setupThreePanes({ splitRef, onSizesChange, ...splitProps }, [
          paneProps,
          paneProps,
          paneProps,
        ]);
        return { ...three, splitRef, onSizesChange };
      }

      it('reads and sets the sizes of an uncontrolled split, and tells its panes', () => {
        const events = { onResizing: jest.fn(), onResizeEnd: jest.fn() };
        const { splitRef, sizes, onSizesChange } = setupRef(events);

        act(() => splitRef.current!.setSizes([150, undefined, '250px']));
        expect(sizes()).toEqual([150, 200, 250]);
        expect(splitRef.current!.getSizes()).toEqual([150, 200, 250]);
        expect(onSizesChange.mock.calls).toEqual([[[150, 200, 250]]]);
        expect(events.onResizeEnd.mock.calls).toEqual([
          [{ width: 150, height: 200 }],
          [{ width: 250, height: 200 }],
        ]);
      });

      it('scales a layout restored on mount with the container', () => {
        const container = mockContainerResize();
        const content = jest
          .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
          .mockReturnValue(620);
        const rect = jest
          .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
          .mockImplementation(function measure(this: HTMLElement) {
            return { width: Number.parseFloat(this.style.width) || 620, height: 200 } as DOMRect;
          });
        try {
          const Restored = () => {
            const splitRef = React.useRef<SplitHandlers>(null);
            React.useEffect(() => splitRef.current!.setSizes([465, 155]), []);
            return (
              <Split splitRef={splitRef}>
                <Split.Pane data-testid="a" initialWidth="30%">
                  a
                </Split.Pane>
                <Split.Resizer />
                <Split.Pane data-testid="b" initialWidth="70%">
                  b
                </Split.Pane>
              </Split>
            );
          };
          render(<Restored />);
          const width = (name: string) => screen.getByTestId(name).style.width;
          expect([width('a'), width('b')]).toEqual(['465px', '155px']);
          container.resize(620);
          container.resize(1240);
          expect([width('a'), width('b')]).toEqual(['930px', '310px']);
        } finally {
          container.restore();
          content.mockRestore();
          rect.mockRestore();
        }
      });

      it('never renders the split or its panes while the pointer moves', () => {
        const onSizesChange = jest.fn();
        const onRender = jest.fn();
        render(
          <React.Profiler id="split" onRender={onRender}>
            <Split autoResizers redistribute="nearest" onSizesChange={onSizesChange}>
              {[0, 1, 2].map((i) => (
                <Split.Pane key={i} initialWidth={200} minWidth={100}>
                  {i}
                </Split.Pane>
              ))}
            </Split>
          </React.Profiler>
        );
        const { drag, sizes } = wireThreePanes();
        const before = onRender.mock.calls.length;
        const to = drag(0);
        for (let delta = 1; delta <= 50; delta += 1) {
          to(delta);
        }
        expect(sizes()).toEqual([250, 150, 200]);
        expect(onRender).toHaveBeenCalledTimes(before);
        fireEvent.mouseUp(document);
        expect(onSizesChange.mock.calls).toEqual([[[250, 150, 200]]]);
        expect(onRender).toHaveBeenCalledTimes(before);
      });

      it('resets every pane', () => {
        const { splitRef, sizes, onSizesChange } = setupRef();
        act(() => splitRef.current!.setSizes([300, 100, 200]));
        act(() => splitRef.current!.resetAll());
        expect(sizes()).toEqual([200, 200, 200]);
        expect(onSizesChange).toHaveBeenLastCalledWith([200, 200, 200]);
      });

      it('collapses and expands a pane by index', () => {
        const { splitRef, sizes, onSizesChange } = setupRef({ collapsible: true });
        act(() => splitRef.current!.collapse(0));
        expect(sizes()).toEqual([0, 400, 200]);
        act(() => splitRef.current!.toggleCollapse(0));
        expect(sizes()).toEqual([200, 200, 200]);
        act(() => splitRef.current!.collapse(2));
        act(() => splitRef.current!.expand(2));
        act(() => splitRef.current!.expand(9));
        expect(sizes()).toEqual([200, 200, 200]);
        expect(onSizesChange).toHaveBeenCalledTimes(4);
      });

      it('asks the parent of a controlled split', () => {
        const refused = setupControlled();
        act(() => refused.splitRef.current!.setSizes([300, 100, 200]));
        expect(refused.onSizesChange).toHaveBeenCalledWith([300, 100, 200]);
        expect(refused.sizes()).toEqual([200, 200, 200]);
      });

      it('counts a pane collapsed from a drag event as part of that drag', () => {
        const paneRef = React.createRef<SplitPaneHandlers>();
        const onSizesChange = jest.fn();
        let closed = false;
        const { drag } = setupThreePanes({ onSizesChange }, [
          {
            onResizing: () => {
              if (!closed) {
                closed = true;
                paneRef.current!.collapse!();
              }
            },
          },
          {},
          { collapsible: true, ref: paneRef },
        ]);
        drag(0)(10);
        expect(onSizesChange).not.toHaveBeenCalled();
        fireEvent.mouseUp(document);
        expect(onSizesChange).toHaveBeenCalledTimes(1);
      });
    });

    it('does not report a drag cut short by unmounting', () => {
      const onSizesChange = jest.fn();
      const setters = { hide: () => {} };
      function Harness() {
        const [shown, setShown] = React.useState(true);
        setters.hide = () => setShown(false);
        return shown ? (
          <Split autoResizers onSizesChange={onSizesChange}>
            <Split.Pane initialWidth={300}>Pane 1</Split.Pane>
            <Split.Pane initialWidth={700}>Pane 2</Split.Pane>
          </Split>
        ) : null;
      }
      render(<Harness />);
      const { resizer, dragTo } = wireSplit(true);
      press(resizer);
      dragTo(400);
      act(() => setters.hide());
      expect(onSizesChange).not.toHaveBeenCalled();
    });
  });

  describe('collapsible panes (#55)', () => {
    it('collapses the pane before the resizer below collapseThreshold, and opens it again past it', () => {
      const onCollapseChange = jest.fn();
      const { pane1, resizer, dragTo, sizes } = setupSplit({
        beforeProps: { collapsible: true, collapseThreshold: 100, onCollapseChange },
      });

      press(resizer);
      dragTo(150);
      expect(sizes()).toEqual(['150px', '850px']);
      expect(onCollapseChange).not.toHaveBeenCalled();

      dragTo(50);
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(pane1).toHaveAttribute('data-collapsed');
      expect(onCollapseChange).toHaveBeenLastCalledWith(true);

      // Still below the threshold: the pane stays collapsed and the event does not repeat
      dragTo(80);
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(onCollapseChange).toHaveBeenCalledTimes(1);

      dragTo(150);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['150px', '850px']);
      expect(pane1).not.toHaveAttribute('data-collapsed');
      expect(onCollapseChange).toHaveBeenLastCalledWith(false);
      expect(onCollapseChange).toHaveBeenCalledTimes(2);
    });

    it('collapses the pane after the resizer', () => {
      const onCollapseChange = jest.fn();
      const { pane2, resizer, dragTo, sizes } = setupSplit({
        afterProps: { collapsible: true, collapseThreshold: 100, onCollapseChange },
      });

      press(resizer);
      dragTo(950);
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['1000px', '0px']);
      expect(pane2).toHaveAttribute('data-collapsed');
      expect(onCollapseChange).toHaveBeenCalledWith(true);
    });

    it('collapses in horizontal orientation', () => {
      const { pane1, resizer, dragTo, sizes } = setupSplit({
        orientation: 'horizontal',
        beforeProps: { collapsible: true, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(40);
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['0px', '1000px']);
      expect(pane1).toHaveAttribute('data-collapsed');
    });

    it('stops at minWidth, then bypasses it to collapse below the threshold', () => {
      const { resizer, dragTo, sizes } = setupSplit({
        beforeProps: { collapsible: true, minWidth: 200, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(150);
      expect(sizes()).toEqual(['200px', '800px']);

      dragTo(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('defaults the threshold to the minimum along the split axis', () => {
      const { resizer, dragTo, sizes } = setupSplit({
        beforeProps: { collapsible: true, minWidth: 200, minHeight: 50 },
      });

      press(resizer);
      dragTo(190);
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('collapses to collapsedSize', () => {
      const { resizer, dragTo, sizes } = setupSplit({
        beforeProps: { collapsible: true, collapseThreshold: 100, collapsedSize: 48 },
      });

      press(resizer);
      dragTo(60);
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['48px', '952px']);
    });

    it('never collapses a pane that is not collapsible', () => {
      const { pane1, resizer, dragTo, sizes } = setupSplit({
        beforeProps: { minWidth: 200, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(20);
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['200px', '800px']);
      expect(pane1).not.toHaveAttribute('data-collapsed');
    });

    it('snaps above the threshold and collapses below it', () => {
      const onSnap = jest.fn();
      const { resizer, dragTo, sizes } = setupSplit({
        splitProps: { snapPoints: [200], snapTolerance: 10 },
        resizerProps: { onSnap },
        beforeProps: { collapsible: true, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(205);
      expect(sizes()).toEqual(['200px', '800px']);
      expect(onSnap).toHaveBeenLastCalledWith(200);

      dragTo(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(onSnap).toHaveBeenLastCalledWith(null);
    });

    it('collapses with the arrow keys, and a key that grows the pane opens it at its threshold', () => {
      const onCollapseChange = jest.fn();
      const { resizer, sizes } = setupSplit({
        splitProps: { step: 64 },
        beforeProps: { collapsible: true, minWidth: 200, onCollapseChange },
      });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(sizes()).toEqual(['236px', '764px']);

      fireEvent.keyDown(resizer, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(onCollapseChange).toHaveBeenLastCalledWith(true);

      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(sizes()).toEqual(['200px', '800px']);
      expect(onCollapseChange).toHaveBeenLastCalledWith(false);
    });

    it('stops the arrow keys at the minimum, then collapses on the next key below a lower threshold', () => {
      const { resizer, sizes } = setupSplit({
        splitProps: { step: 64 },
        beforeProps: { collapsible: true, minWidth: 200, collapseThreshold: 100 },
      });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(sizes()).toEqual(['236px', '764px']);

      fireEvent.keyDown(resizer, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(sizes()).toEqual(['200px', '800px']);

      fireEvent.keyDown(resizer, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('collapses the pane after the resizer from its minimum with the arrow keys', () => {
      const { resizer, sizes } = setupSplit({
        splitProps: { step: 64 },
        afterProps: { collapsible: true, minWidth: 650, collapseThreshold: 300 },
      });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(sizes()).toEqual(['350px', '650px']);

      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(sizes()).toEqual(['1000px', '0px']);
    });

    it('collapses a pane that a snap point closes during a drag', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const onCollapseChange = jest.fn();
      const { resizer, dragTo, sizes } = setupSplit({
        splitProps: { snapPoints: [0], snapTolerance: 10 },
        beforeProps: { ref: paneRef, collapsible: true, onCollapseChange },
      });

      press(resizer);
      dragTo(8);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(onCollapseChange).toHaveBeenLastCalledWith(true);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('keeps a pane collapsed when a snap point holds it closed', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { resizer, sizes } = setupSplit({
        splitProps: { snapPoints: [0], snapTolerance: 10 },
        beforeProps: { ref: paneRef, collapsible: true },
      });

      act(() => paneRef.current!.collapse!());
      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(paneRef.current!.isCollapsed!()).toBe(true);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('keeps a pane collapsed across an orientation change, on the new axis', () => {
      const { pane1, paneRef, setOrientation } = setupStatefulSplit();

      act(() => paneRef.current!.collapse!());
      expect(pane1.style.width).toBe('48px');

      setOrientation('horizontal');
      expect(paneRef.current!.isCollapsed!()).toBe(true);
      expect(pane1).toHaveAttribute('data-collapsed');
      expect(pane1.style.height).toBe('48px');
      expect(pane1.style.width).toBe('auto');

      act(() => paneRef.current!.expand!());
      expect(paneRef.current!.isCollapsed!()).toBe(false);
      expect(pane1.style.height).toBe('200px');
    });

    it('follows a new collapsedSize while collapsed, the neighbour absorbing the change', () => {
      const { paneRef, sizes, setCollapsedSize } = setupStatefulSplit();

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['48px', '952px']);

      setCollapsedSize(64);
      expect(sizes()).toEqual(['64px', '936px']);

      setCollapsedSize(32);
      expect(sizes()).toEqual(['32px', '968px']);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('recomputes the percentage rail of a collapsed grow pane when the container resizes', () => {
      const container = mockContainerResize();

      try {
        const paneRef = React.createRef<SplitPaneHandlers>();
        render(
          <Split>
            <Split.Pane ref={paneRef} grow collapsible collapsedSize="10%">
              Pane 1
            </Split.Pane>
            <Split.Resizer />
            <Split.Pane grow>Pane 2</Split.Pane>
          </Split>
        );

        const { pane1 } = wireSplit(true);
        let containerWidth = 1000;
        mockPaneRect(pane1.parentElement as HTMLElement, 0, 200).mockImplementation(
          () => ({ width: containerWidth, height: 200 }) as DOMRect
        );
        const resizeContainer = (width: number) => {
          containerWidth = width;
          container.resize(width);
        };

        resizeContainer(1000);
        act(() => paneRef.current!.collapse!());
        expect(pane1.style.width).toBe('100px');

        resizeContainer(2000);
        expect(pane1.style.width).toBe('200px');
      } finally {
        container.restore();
      }
    });

    it('keeps a pane the arrow keys opened at its size when the container resizes', () => {
      const container = mockContainerResize();

      try {
        const { pane1, resizer, sizes } = setupSplit({
          beforeProps: { collapsible: true, collapseThreshold: 100 },
        });
        container.resize(1000);

        resizer.focus();
        fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
        expect(sizes()).toEqual(['0px', '1000px']);

        fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight' });
        fireEvent.keyDown(resizer, { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true });
        expect(pane1).not.toHaveAttribute('data-collapsed');
        const opened = pane1.style.width;
        expect(opened).not.toBe('0px');

        container.resize(2000);
        expect(pane1.style.width).toBe(opened);
      } finally {
        container.restore();
      }
    });

    it('stays collapsed when a stored layout writes the collapsed size back', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const onCollapseChange = jest.fn();

      function StoredLayout() {
        const [width, setWidth] = React.useState(300);

        return (
          <Split>
            <Split.Pane
              ref={paneRef}
              initialWidth={width}
              minWidth={160}
              collapsible
              onCollapseChange={onCollapseChange}
              onResizeEnd={({ width: next }) => setWidth(next)}
            >
              Pane 1
            </Split.Pane>
            <Split.Resizer />
            <Split.Pane grow>Pane 2</Split.Pane>
          </Split>
        );
      }

      render(<StoredLayout />);
      const { pane1, resizer, dragTo, sizes } = wireSplit(true);

      press(resizer);
      dragTo(40);
      fireEvent.mouseUp(document);
      expect(pane1.style.width).toBe('0px');
      expect(pane1).toHaveAttribute('data-collapsed');
      expect(paneRef.current!.isCollapsed!()).toBe(true);
      expect(onCollapseChange.mock.calls).toEqual([[true]]);

      act(() => paneRef.current!.expand!());
      expect(sizes()[0]).toBe('300px');
      expect(onCollapseChange.mock.calls).toEqual([[true], [false]]);
    });

    it('stays collapsed when a breakpoint changes its initial size after a collapse on mount', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      // Every breakpoint matches, so `md` takes over from `base` after the first render
      const matchMedia = window.matchMedia as jest.Mock;
      const defaultMatchMedia = matchMedia.getMockImplementation()!;
      matchMedia.mockImplementation((query: string) => ({
        ...defaultMatchMedia(query),
        matches: true,
      }));

      try {
        render(<CollapsedOnMount paneRef={paneRef} initialWidth={{ base: 200, md: 300 }} />);
        expect(paneRef.current!.isCollapsed!()).toBe(true);
        expect(paneRef.current!.splitPane!.style.width).toBe('0px');
      } finally {
        matchMedia.mockImplementation(defaultMatchMedia);
      }
    });

    it('takes a drag from where the resizer was pressed, not from its centre', () => {
      const onCollapseChange = jest.fn();
      const { resizer, sizes } = setupSplit({
        beforeProps: { collapsible: true, minWidth: 300, onCollapseChange },
      });

      // The left edge of the 10px resizer, then one pixel to the right
      fireEvent.mouseDown(resizer, { clientX: 300 });
      fireEvent.mouseMove(document, { clientX: 301 });
      fireEvent.mouseUp(document);

      expect(sizes()).toEqual(['301px', '699px']);
      expect(onCollapseChange).not.toHaveBeenCalled();
    });

    it('leaves the snap zone when Enter collapses the pane', () => {
      const onSnap = jest.fn();
      const { resizer, dragTo } = setupSplit({
        splitProps: { snapPoints: [400], snapTolerance: 10 },
        resizerProps: { onSnap },
        beforeProps: { collapsible: true },
      });

      press(resizer);
      dragTo(395);
      fireEvent.mouseUp(document);
      expect(resizer).toHaveAttribute('data-snapping');

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
      expect(resizer).not.toHaveAttribute('data-snapping');
      expect(onSnap.mock.calls).toEqual([[400], [null]]);
    });

    it('toggles once while Enter is held', () => {
      const onCollapseChange = jest.fn();
      const { resizer } = setupSplit({ beforeProps: { collapsible: true, onCollapseChange } });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter', repeat: true });
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter', repeat: true });

      expect(onCollapseChange.mock.calls).toEqual([[true]]);
    });

    it('toggles with Enter, and expanding restores the size before the collapse', () => {
      const onCollapseChange = jest.fn();
      const onResizeEnd = jest.fn();
      const { pane1, resizer, sizes } = setupSplit({
        resizerProps: { onResizeEnd },
        beforeProps: { collapsible: true, minWidth: 100, onCollapseChange },
      });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(pane1).toHaveAttribute('data-collapsed');
      expect(onResizeEnd).toHaveBeenLastCalledWith({
        beforePane: { width: 0, height: 200 },
        afterPane: { width: 1000, height: 200 },
      });

      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
      expect(sizes()).toEqual(['300px', '700px']);
      expect(pane1).not.toHaveAttribute('data-collapsed');
      expect(onCollapseChange.mock.calls).toEqual([[true], [false]]);
    });

    it('does nothing on Enter when neither pane is collapsible', () => {
      const onResizeEnd = jest.fn();
      const { resizer, sizes } = setupSplit({ resizerProps: { onResizeEnd } });

      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });

      expect(sizes()).toEqual(['300px', '700px']);
      expect(onResizeEnd).not.toHaveBeenCalled();
    });

    it('toggles on a double-click with collapseOnDoubleClick instead of resetting', () => {
      const onDoubleClick = jest.fn();
      const { pane2, resizer, sizes } = setupSplit({
        resizerProps: { onDoubleClick },
        afterProps: { collapsible: true, collapseOnDoubleClick: true },
      });

      fireEvent.doubleClick(resizer);
      expect(sizes()).toEqual(['1000px', '0px']);
      expect(pane2).toHaveAttribute('data-collapsed');

      fireEvent.doubleClick(resizer);
      expect(sizes()).toEqual(['300px', '700px']);
      expect(onDoubleClick).toHaveBeenCalledTimes(2);
    });

    it('keeps the double-click reset without collapseOnDoubleClick, and the reset expands the pane', () => {
      const onCollapseChange = jest.fn();
      const { pane1, resizer, dragTo, sizes } = setupSplit({
        beforeProps: { collapsible: true, collapseThreshold: 100, onCollapseChange },
      });

      press(resizer);
      dragTo(50);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['0px', '1000px']);

      fireEvent.doubleClick(resizer);
      expect(sizes()).toEqual(['300px', '700px']);
      expect(pane1).not.toHaveAttribute('data-collapsed');
      expect(onCollapseChange).toHaveBeenLastCalledWith(false);
    });

    it('collapses and expands through the pane handlers', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const onCollapseChange = jest.fn();
      const { pane1, sizes } = setupSplit({
        beforeProps: { ref: paneRef, collapsible: true, onCollapseChange },
      });

      expect(paneRef.current!.isCollapsed!()).toBe(false);

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(paneRef.current!.isCollapsed!()).toBe(true);
      expect(pane1).toHaveAttribute('data-collapsed');

      // Already collapsed: nothing changes
      act(() => paneRef.current!.collapse!());
      expect(onCollapseChange).toHaveBeenCalledTimes(1);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['300px', '700px']);
      expect(paneRef.current!.isCollapsed!()).toBe(false);

      act(() => paneRef.current!.toggleCollapse!());
      expect(sizes()).toEqual(['0px', '1000px']);
      expect(onCollapseChange.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('lets the last pane collapse into the pane before it', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { sizes } = setupSplit({ afterProps: { ref: paneRef, collapsible: true } });

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['1000px', '0px']);
    });

    it('ignores collapse() on a pane that is not collapsible', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { sizes } = setupSplit({ beforeProps: { ref: paneRef } });

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['300px', '700px']);
      expect(paneRef.current!.isCollapsed!()).toBe(false);
    });

    it('expands back to the size the pane had when the drag that collapsed it started', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { resizer, dragTo, sizes } = setupSplit({
        beforeProps: { ref: paneRef, collapsible: true, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(150);
      dragTo(20);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual(['0px', '1000px']);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['300px', '700px']);
    });

    it('expands only as far as the neighbour min allows', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { sizes } = setupSplit({
        beforeProps: { ref: paneRef, collapsible: true },
        afterProps: { minWidth: 900 },
      });

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['0px', '1000px']);

      act(() => paneRef.current!.expand!());
      expect(sizes()).toEqual(['100px', '900px']);
    });

    it('locks drag and Enter on a disabled resizer, while collapse() still works', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const { resizer, dragTo, sizes } = setupSplit({
        resizerProps: { disabled: true },
        beforeProps: { ref: paneRef, collapsible: true, collapseThreshold: 100 },
      });

      press(resizer);
      dragTo(20);
      fireEvent.mouseUp(document);
      resizer.focus();
      fireEvent.keyDown(resizer, { key: 'Enter', code: 'Enter' });
      expect(sizes()).toEqual(['300px', '700px']);

      act(() => paneRef.current!.collapse!());
      expect(sizes()).toEqual(['0px', '1000px']);
    });

    it('hands a middle pane to the pane before it, or to the one after it when that is collapsed', () => {
      const firstRef = React.createRef<SplitPaneHandlers>();
      const middleRef = React.createRef<SplitPaneHandlers>();

      render(
        <Split>
          <Split.Pane ref={firstRef} collapsible>
            Pane 1
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane ref={middleRef} collapsible>
            Pane 2
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane>Pane 3</Split.Pane>
        </Split>
      );

      const panes = [firstRef, middleRef].map((ref) => ref.current!.splitPane!);
      panes.push(panes[1].nextElementSibling!.nextElementSibling as HTMLDivElement);
      panes.forEach((pane, index) => {
        pane.style.width = '300px';
        mockPaneRect(pane, 300 + index, 200);
      });
      const widths = () => panes.map((pane) => pane.style.width);

      act(() => middleRef.current!.collapse!());
      expect(widths()).toEqual(['600px', '0px', '300px']);

      act(() => middleRef.current!.expand!());
      expect(widths()).toEqual(['300px', '300px', '300px']);

      act(() => firstRef.current!.collapse!());
      act(() => middleRef.current!.collapse!());
      expect(widths()).toEqual(['0px', '0px', '900px']);
    });

    it('marks the pane before reporting its sizes, so a grow pane is measured out of the flex layout', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();
      const marked: boolean[] = [];
      const { pane1 } = setupSplit({
        resizerProps: {
          onResizeEnd: () => marked.push(pane1.hasAttribute('data-collapsed')),
        },
        beforeProps: { ref: paneRef, collapsible: true, grow: true },
        afterProps: { grow: true },
      });

      act(() => paneRef.current!.collapse!());
      act(() => paneRef.current!.expand!());
      expect(marked).toEqual([true, false]);
      expect(pane1).not.toHaveAttribute('data-collapsed');
    });

    it('collapses a pane from a parent effect on mount', () => {
      const paneRef = React.createRef<SplitPaneHandlers>();

      render(<CollapsedOnMount paneRef={paneRef} />);
      expect(paneRef.current!.isCollapsed!()).toBe(true);
      expect(paneRef.current!.splitPane).toHaveAttribute('data-collapsed');
    });

    it('expands a middle pane from the open pane, leaving a collapsed rail alone', () => {
      const firstRef = React.createRef<SplitPaneHandlers>();
      const middleRef = React.createRef<SplitPaneHandlers>();

      render(
        <Split>
          <Split.Pane ref={firstRef} collapsible collapsedSize={48}>
            Pane 1
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane ref={middleRef} collapsible collapsedSize={48}>
            Pane 2
          </Split.Pane>
          <Split.Resizer />
          <Split.Pane>Pane 3</Split.Pane>
        </Split>
      );

      const panes = [firstRef, middleRef].map((ref) => ref.current!.splitPane!);
      panes.push(panes[1].nextElementSibling!.nextElementSibling as HTMLDivElement);
      panes.forEach((pane, index) => {
        pane.style.width = '300px';
        mockPaneRect(pane, 300 + index, 200);
      });
      const widths = () => panes.map((pane) => pane.style.width);

      act(() => firstRef.current!.collapse!());
      act(() => middleRef.current!.collapse!());
      expect(widths()).toEqual(['48px', '48px', '804px']);

      act(() => middleRef.current!.expand!());
      expect(widths()).toEqual(['48px', '552px', '300px']);
      expect(firstRef.current!.isCollapsed!()).toBe(true);
    });
  });
});
