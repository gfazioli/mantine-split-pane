import { render } from '@mantine-tests/core';
import { act, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import { useSplit, type UseSplitOptions, type UseSplitReturnValue } from './use-split';

/** What the last render of the hook returned, and how many there were */
interface Probe {
  split: UseSplitReturnValue;
  renders: number;
  setOptions: (options: UseSplitOptions) => void;
}

function numeric(value: string, fallback: number) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Panes of 200 by 200 pixels unless sized, around 10 pixel resizers, in a container of 620 */
function mockLayout() {
  return jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function rect(this: HTMLElement) {
      const box = (left: number, width: number, height = 200) =>
        ({
          x: left,
          y: 0,
          left,
          top: 0,
          right: left + width,
          bottom: height,
          width,
          height,
        }) as DOMRect;

      if (this.dataset.kind === 'pane') {
        return box(0, numeric(this.style.width, 200), numeric(this.style.height, 200));
      }
      if (this.dataset.kind === 'resizer') {
        const before: HTMLElement[] = [];
        let sibling = this.previousElementSibling as HTMLElement | null;
        while (sibling) {
          before.push(sibling);
          sibling = sibling.previousElementSibling as HTMLElement | null;
        }
        return box(
          before.reduce(
            (sum, element) =>
              sum + (element.dataset.kind === 'pane' ? numeric(element.style.width, 200) : 10),
            0
          ),
          10
        );
      }
      return box(0, 620);
    });
}

/**
 * Replaces, for one test, the ResizeObserver that measures the `Split` container: `resize(width)`
 * reports the container at that width, 200 high. Install it before rendering; `restore()` after.
 */
function mockContainerResize() {
  const observers: ResizeObserverCallback[] = [];
  const containers: Element[] = [];
  const OriginalResizeObserver = window.ResizeObserver;
  window.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      observers.push(callback);
    }
    observe(element: Element) {
      containers.push(element);
    }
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
      containers.forEach((container) => {
        container.getBoundingClientRect = () => contentRect as DOMRect;
      });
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

function setup(initialOptions: UseSplitOptions) {
  const probe = { renders: 0 } as Probe;

  function Custom() {
    const [options, setOptions] = React.useState(initialOptions);
    const split = useSplit(options);
    probe.split = split;
    probe.renders += 1;
    probe.setOptions = (next) => act(() => setOptions(next));

    return (
      <div ref={split.ref} data-testid="container">
        {options.panes.map((pane, index) => (
          <React.Fragment key={pane.id ?? index}>
            <section {...split.getPaneProps({ index })} data-kind="pane" data-name={pane.id}>
              {split.sizes[index]}
            </section>
            {index < options.panes.length - 1 && (
              <div
                {...split.getResizerProps({ index })}
                data-kind="resizer"
                style={{ ...split.getResizerProps({ index }).style, width: 10 }}
              />
            )}
          </React.Fragment>
        ))}
      </div>
    );
  }

  render(<Custom />);

  const panes = () => [...document.querySelectorAll<HTMLElement>('[data-kind="pane"]')];
  return {
    probe,
    panes,
    resizers: () => screen.getAllByRole('separator'),
    sizes: () => panes().map((pane) => numeric(pane.style.width, 200)),
    drag: (index: number) => {
      const resizer = screen.getAllByRole('separator')[index];
      const start = resizer.getBoundingClientRect().left + 5;
      fireEvent.mouseDown(resizer, { clientX: start, clientY: 0 });
      return (delta: number) => fireEvent.mouseMove(document, { clientX: start + delta });
    },
    key: (index: number, code: string) => {
      const resizer = screen.getAllByRole('separator')[index];
      resizer.focus();
      fireEvent.keyDown(resizer, { key: code, code });
    },
  };
}

const three = [
  { initialSize: 200, min: 100 },
  { initialSize: 200, min: 100 },
  { initialSize: 200, min: 100 },
];

describe('useSplit', () => {
  let layout: jest.SpyInstance;
  beforeEach(() => {
    layout = mockLayout();
  });
  afterEach(() => layout.mockRestore());

  it('applies the initial sizes in any unit, and returns them measured', () => {
    const { probe, sizes } = setup({
      panes: [{ initialSize: '50%' }, { initialSize: '10rem' }, { initialSize: 100, min: 150 }],
    });
    expect(sizes()).toEqual([310, 160, 150]);
    expect(probe.split.sizes).toEqual([310, 160, 150]);
    expect(probe.split.collapsed).toEqual([false, false, false]);
  });

  it('describes a resizer as a separator', () => {
    const { resizers, panes } = setup({ panes: three });
    const [first] = resizers();
    expect(first).toHaveAttribute('aria-orientation', 'vertical');
    expect(first).toHaveAttribute('aria-controls', panes()[0].id);
    expect(first).toHaveAttribute('aria-valuenow', '33');
    expect(first).toHaveAttribute('aria-valuemin', '17');
    expect(first).toHaveAttribute('aria-valuemax', '50');
    expect(first).toHaveAttribute('tabindex', '0');
  });

  it('never renders while the pointer moves, and once when it stops', () => {
    const events = {
      onResizeStart: jest.fn(),
      onResizing: jest.fn(),
      onResizeEnd: jest.fn(),
      onSizesChange: jest.fn(),
      onSizesChanging: jest.fn(),
    };
    const { probe, drag, sizes } = setup({ panes: three, ...events });

    const before = probe.renders;
    const to = drag(1);
    for (let delta = 1; delta <= 50; delta += 1) {
      to(delta);
    }
    expect(sizes()).toEqual([200, 250, 150]);
    expect(probe.split.getSizes()).toEqual([200, 250, 150]);
    expect(probe.renders).toBe(before);

    fireEvent.mouseUp(document);
    expect(probe.renders).toBe(before + 1);
    expect(probe.split.sizes).toEqual([200, 250, 150]);

    expect(events.onResizeStart.mock.calls).toEqual([[1]]);
    expect(events.onResizing).toHaveBeenCalledTimes(50);
    expect(events.onResizing).toHaveBeenLastCalledWith(1, [200, 250, 150]);
    expect(events.onResizeEnd.mock.calls).toEqual([[1, [200, 250, 150]]]);
    expect(events.onSizesChanging).toHaveBeenCalledTimes(50);
    expect(events.onSizesChange.mock.calls).toEqual([[[200, 250, 150]]]);
  });

  it('keeps the same refs and handlers across renders', () => {
    const { probe } = setup({ panes: three });
    const pane = probe.split.getPaneProps({ index: 0 });
    const resizer = probe.split.getResizerProps({ index: 0 });
    const container = probe.split.ref;
    probe.setOptions({ panes: three, step: 20 });
    expect(probe.split.getPaneProps({ index: 0 }).ref).toBe(pane.ref);
    expect(probe.split.getResizerProps({ index: 0 }).ref).toBe(resizer.ref);
    expect(probe.split.getResizerProps({ index: 0 }).onKeyDown).toBe(resizer.onKeyDown);
    expect(probe.split.ref).toBe(container);
  });

  it('takes the keyboard, the redistribution and the settings of single resizers', () => {
    const { key, sizes } = setup({
      panes: three,
      step: 150,
      redistribute: 'nearest',
      resizers: [undefined, { step: 10 }],
    });
    key(0, 'ArrowRight');
    expect(sizes()).toEqual([350, 100, 150]);
    key(1, 'ArrowRight');
    expect(sizes()).toEqual([350, 110, 140]);
    key(0, 'Home');
    expect(sizes()).toEqual([100, 360, 140]);
  });

  it('snaps, and marks the resizer while it does', () => {
    const onSnap = jest.fn();
    const { drag, sizes, resizers } = setup({ panes: three, snapPoints: [250], onSnap });
    const to = drag(0);
    to(45);
    expect(sizes()).toEqual([250, 150, 200]);
    expect(resizers()[0]).toHaveAttribute('data-snapping');
    expect(resizers()[1]).not.toHaveAttribute('data-snapping');
    to(80);
    expect(resizers()[0]).not.toHaveAttribute('data-snapping');
    expect(onSnap.mock.calls).toEqual([
      [0, 250],
      [0, null],
    ]);
  });

  it('collapses and expands a pane, from the keyboard and by index', () => {
    const onCollapseChange = jest.fn();
    const { probe, key, sizes, panes } = setup({
      panes: [{ ...three[0], collapsible: true, grow: true }, three[1], three[2]],
      onCollapseChange,
    });

    key(0, 'Enter');
    expect(sizes()).toEqual([0, 400, 200]);
    expect(probe.split.collapsed).toEqual([true, false, false]);
    expect(panes()[0]).toHaveAttribute('data-collapsed');
    expect(panes()[0]).toHaveStyle({ flex: 'none' });

    act(() => probe.split.expand(0));
    expect(sizes()).toEqual([200, 200, 200]);
    expect(probe.split.collapsed).toEqual([false, false, false]);
    expect(panes()[0]).toHaveStyle({ flex: '1' });
    expect(onCollapseChange.mock.calls).toEqual([
      [0, true],
      [0, false],
    ]);
  });

  it('sets the sizes and resets them, by code and with a double-click', () => {
    const { probe, sizes, resizers } = setup({ panes: three });
    act(() => probe.split.setSizes([300, 100, 200]));
    expect(probe.split.sizes).toEqual([300, 100, 200]);
    act(() => probe.split.reset());
    expect(sizes()).toEqual([200, 200, 200]);
    act(() => probe.split.setSizes([300, 100, 200]));
    fireEvent.doubleClick(resizers()[0]);
    expect(probe.split.sizes).toEqual([200, 200, 200]);
  });

  it('follows controlled sizes, and undoes a change the parent does not take', () => {
    const onSizesChange = jest.fn();
    const { probe, sizes, drag } = setup({ panes: three, sizes: [150, 250, 200], onSizesChange });
    expect(sizes()).toEqual([150, 250, 200]);

    drag(0)(50);
    expect(sizes()).toEqual([200, 200, 200]);
    fireEvent.mouseUp(document);
    expect(onSizesChange).toHaveBeenCalledWith([200, 200, 200]);
    expect(sizes()).toEqual([150, 250, 200]);

    probe.setOptions({ panes: three, sizes: ['50%', 110, 200], onSizesChange });
    expect(probe.split.sizes).toEqual([300, 110, 200]);
  });

  it('goes on following the container when a layout it reported comes back later', () => {
    const container = mockContainerResize();
    try {
      const onSizesChange = jest.fn();
      const panes = [{}, {}, {}];
      const { probe, sizes, drag } = setup({ panes, sizes: ['25%', '50%', '25%'], onSizesChange });
      container.resize(620);
      // Of the 600 pixels the two resizers leave
      expect(sizes()).toEqual([150, 300, 150]);
      drag(0)(30);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([150, 300, 150]);

      probe.setOptions({ panes, sizes: onSizesChange.mock.lastCall![0], onSizesChange });
      expect(sizes()).toEqual([180, 270, 150]);
      container.resize(1220);
      expect(sizes()).toEqual([360, 540, 300]);
    } finally {
      container.restore();
    }
  });

  it('locks a disabled resizer, and ends the drag it is in', () => {
    const onResizeEnd = jest.fn();
    const { probe, drag, key, sizes, resizers } = setup({ panes: three, onResizeEnd });
    const to = drag(0);
    to(20);
    probe.setOptions({ panes: three, onResizeEnd, resizers: [{ disabled: true }] });
    expect(onResizeEnd).toHaveBeenCalledTimes(1);
    to(60);
    key(0, 'ArrowRight');
    expect(sizes()).toEqual([220, 180, 200]);
    expect(resizers()[0]).toHaveAttribute('aria-disabled', 'true');
    expect(resizers()[0]).toHaveAttribute('tabindex', '-1');
    expect(resizers()[1]).toHaveAttribute('tabindex', '0');
  });

  it('lays the same sizes out in the other orientation', () => {
    const { probe, panes, resizers } = setup({
      panes: [{ initialSize: 120 }, { initialSize: 80 }],
    });
    probe.setOptions({
      orientation: 'horizontal',
      panes: [{ initialSize: 120 }, { initialSize: 80 }],
    });
    expect(panes().map((pane) => [pane.style.width, pane.style.height])).toEqual([
      ['auto', '120px'],
      ['auto', '80px'],
    ]);
    expect(resizers()[0]).toHaveAttribute('aria-orientation', 'horizontal');
  });

  it('keeps the size and the state of a pane by its id when another one goes', () => {
    const named = ['a', 'b', 'c'].map((id) => ({
      id,
      initialSize: 200,
      min: 50,
      collapsible: true,
    }));
    const { probe, key, sizes, drag } = setup({ panes: named });
    key(1, 'Enter');
    expect(sizes()).toEqual([200, 0, 400]);

    probe.setOptions({ panes: named.slice(1) });
    expect(sizes()).toEqual([0, 400]);
    expect(probe.split.collapsed).toEqual([true, false]);
    expect(probe.split.sizes).toEqual([0, 400]);

    drag(0)(100);
    expect(sizes()).toEqual([100, 300]);
  });

  it('opens again a collapsed pane that goes and comes back', () => {
    const named = ['a', 'b', 'c'].map((id) => ({
      id,
      initialSize: 200,
      min: 50,
      collapsible: true,
    }));
    const { probe, key, sizes, panes } = setup({ panes: named });
    key(0, 'Enter');
    expect(probe.split.collapsed).toEqual([true, false, false]);

    probe.setOptions({ panes: named.slice(1) });
    probe.setOptions({ panes: named });
    expect(sizes()[0]).toBe(200);
    expect(probe.split.collapsed).toEqual([false, false, false]);
    expect(panes()[0]).not.toHaveAttribute('data-collapsed');
  });

  it('scales a percentage with the container, for a pane added later too', () => {
    const container = mockContainerResize();
    try {
      const { probe, sizes } = setup({ panes: [{ initialSize: '50%' }, { initialSize: 100 }] });
      container.resize(620);
      probe.setOptions({
        panes: [{ initialSize: '50%' }, { initialSize: 100 }, { initialSize: '25%' }],
      });
      expect(sizes()).toEqual([310, 100, 155]);

      layout.mockImplementation(() => ({ width: 1240, height: 200 }) as DOMRect);
      container.resize(1240);
      expect(sizes()).toEqual([620, 100, 310]);
    } finally {
      container.restore();
    }
  });

  it('keeps `sizes` for the end of a drag, even if the parent renders at every move', () => {
    const onSizesChanging = jest.fn();
    const { probe, drag } = setup({ panes: three, onSizesChanging });
    onSizesChanging.mockImplementation(() =>
      probe.setOptions({ panes: three, onSizesChanging, disabled: false })
    );

    const to = drag(0);
    const before = probe.renders;
    to(10);
    to(20);
    expect(probe.renders).toBe(before + 2);
    expect(probe.split.sizes).toEqual([200, 200, 200]);
    fireEvent.mouseUp(document);
    expect(probe.split.sizes).toEqual([220, 180, 200]);
  });

  it('gives every pane its own id, whatever its key', () => {
    const { panes } = setup({
      panes: [{ id: 'a b' }, { id: 'a-b' }, { id: 'a%20b' }].map((pane) => ({
        ...pane,
        initialSize: 200,
      })),
    });
    const ids = panes().map((pane) => pane.id);
    expect(new Set(ids).size).toBe(3);
    ids.forEach((id) => expect(id).not.toMatch(/\s/));
  });

  it('ends a drag when the resizer goes and the panes stay', () => {
    let split!: UseSplitReturnValue;
    let hide!: () => void;
    const onResizeEnd = jest.fn();
    function Custom() {
      const [shown, setShown] = React.useState(true);
      hide = () => act(() => setShown(false));
      split = useSplit({ panes: three.slice(0, 2), onResizeEnd });
      return (
        <div ref={split.ref}>
          <section {...split.getPaneProps({ index: 0 })} data-kind="pane" />
          {shown && (
            <div
              {...split.getResizerProps({ index: 0 })}
              data-kind="resizer"
              style={{ width: 10 }}
            />
          )}
          <section {...split.getPaneProps({ index: 1 })} data-kind="pane" />
        </div>
      );
    }
    render(<Custom />);
    fireEvent.mouseDown(screen.getByRole('separator'), { clientX: 205, clientY: 0 });
    fireEvent.mouseMove(document, { clientX: 225 });
    expect(split.getSizes()).toEqual([220, 180]);

    hide();
    fireEvent.mouseMove(document, { clientX: 245 });
    expect(split.getSizes()).toEqual([220, 180]);
    expect(split.sizes).toEqual([220, 180]);
    expect(document.body.style.userSelect).toBe('initial');
    fireEvent.mouseMove(document, { clientX: 265 });
    expect(split.getSizes()).toEqual([220, 180]);
  });

  it('gives the document back when it unmounts in the middle of a drag', () => {
    const onSizesChange = jest.fn();
    const setters = { hide: () => {} };
    function Custom() {
      const split = useSplit({ panes: three, onSizesChange });
      return (
        <div ref={split.ref}>
          <div {...split.getPaneProps({ index: 0 })} data-kind="pane" />
          <button type="button" {...split.getResizerProps({ index: 0 })} data-kind="resizer" />
          <div {...split.getPaneProps({ index: 1 })} data-kind="pane" />
        </div>
      );
    }
    function Harness() {
      const [shown, setShown] = React.useState(true);
      setters.hide = () => setShown(false);
      return shown ? <Custom /> : null;
    }

    render(
      <React.StrictMode>
        <Harness />
      </React.StrictMode>
    );
    fireEvent.mouseDown(screen.getByRole('separator'), { clientX: 205, clientY: 0 });
    fireEvent.mouseMove(document, { clientX: 255, clientY: 0 });
    act(() => setters.hide());
    expect(document.body.style.userSelect).toBe('initial');
    expect(onSizesChange).not.toHaveBeenCalled();
  });
});
