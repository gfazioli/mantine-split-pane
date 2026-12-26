import { render } from '@mantine-tests/core';
import { act, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import type { SplitHandlers } from './engine/split-engine';
import { Split } from './Split';
import { useSplit } from './use-split/use-split';

// jsdom lays nothing out: these tests run on the part of flexbox a split relies on. The container
// has a `space` of its own, or takes the size of its content when that is `undefined` (rows with no
// height, `inline`); its children start at their size in the style and grow or shrink to fit.

const RESIZER = 10;
const CONTENT = 40;

let space: number | undefined;
let observers: Array<{ callback: ResizeObserverCallback; element: HTMLElement; size: number }>;

const px = (value: string) => parseFloat(value) || 0;

function getAxis(container: Element) {
  return container.querySelector('[role="separator"]')?.getAttribute('aria-orientation') ===
    'horizontal'
    ? 'height'
    : 'width';
}

/** The container's padding and border along the axis */
function getEdges(container: Element, axis: 'width' | 'height') {
  const style = window.getComputedStyle(container);
  const sides = axis === 'width' ? ['left', 'right'] : ['top', 'bottom'];
  return sides.reduce(
    (sum, side) =>
      sum +
      px(style.getPropertyValue(`padding-${side}`)) +
      px(style.getPropertyValue(`border-${side}-width`)),
    0
  );
}

/** `data-content` is a width, or with `data-text` an area: the wider the pane, the lower its text */
function getContent(pane: HTMLElement, axis: 'width' | 'height') {
  const { content, text } = pane.dataset;
  return axis === 'height' && text
    ? Number(text) / (parseFloat(pane.style.width) || 200)
    : Number(content ?? CONTENT);
}

function layOut(container: HTMLElement) {
  const axis = getAxis(container);
  const children = ([...container.children] as HTMLElement[]).filter((child) => {
    const style = window.getComputedStyle(child);
    return style.position !== 'absolute' && style.display !== 'none';
  });
  const boxes = children.map((child) => {
    const style = window.getComputedStyle(child);
    const isResizer = child.getAttribute('role') === 'separator';
    const collapsed = child.hasAttribute('data-collapsed');
    const grow = child.style.getPropertyValue('--split-pane-grow') === '1' || px(style.flexGrow);
    const pane = (isResizer ? null : child.querySelector<HTMLElement>('[data-pane]')) ?? child;
    const written = parseFloat(pane.style[axis]);
    // What the stylesheet does to a resizer of a controlled split
    const rigid = isResizer && container.dataset.controlled;
    return {
      child,
      base: Number.isNaN(written) ? (isResizer ? RESIZER : getContent(pane, axis)) : written,
      margin:
        axis === 'width'
          ? px(style.marginLeft) + px(style.marginRight)
          : px(style.marginTop) + px(style.marginBottom),
      grow: grow && !collapsed ? 1 : 0,
      shrink: collapsed || rigid || style.flexShrink === '0' ? 0 : 1,
    };
  });
  const gap = px(window.getComputedStyle(container).getPropertyValue('column-gap'));
  const content =
    boxes.reduce((sum, { base, margin }) => sum + base + margin, 0) +
    gap * Math.max(0, children.length - 1);
  const edges = getEdges(container, axis);
  const size = space === undefined ? content + edges : space;
  const free = size === 0 ? 0 : size - edges - content;
  const growing = boxes.reduce((sum, { grow }) => sum + grow, 0);
  const shrinking = boxes.reduce((sum, { base, shrink }) => sum + base * shrink, 0);

  const sizeOf = (box?: (typeof boxes)[number]) => {
    if (!box || size === 0) {
      return 0;
    }
    return free > 0
      ? box.base + (growing ? (free * box.grow) / growing : 0)
      : box.base + (shrinking ? (free * box.base * box.shrink) / shrinking : 0);
  };
  const find = (element: Element) => boxes.findIndex(({ child }) => child.contains(element));

  return {
    size,
    of: (element: Element) => sizeOf(boxes[find(element)]),
    start: (element: Element) =>
      boxes
        .slice(0, Math.max(0, find(element)))
        .reduce((sum, box) => sum + sizeOf(box) + box.margin + gap, 0),
  };
}

function measure(element: HTMLElement) {
  const container = element.closest<HTMLElement>('[data-testid="split"]');
  if (!container) {
    return { width: 0, height: 0, left: 0, top: 0 };
  }
  const layout = layOut(container);
  const size = element === container ? layout.size : layout.of(element);
  const start = element === container ? 0 : layout.start(element);
  return getAxis(container) === 'width'
    ? { width: size, height: 200, left: start, top: 0 }
    : { width: 200, height: size, left: 0, top: start };
}

/** Tells the split about its container until it holds still, as the browser does frame by frame */
function settle() {
  for (let round = 0; round < 30; round += 1) {
    const pending = observers.flatMap((observer) => {
      const { width, height } = measure(observer.element);
      return Math.abs(width + height - observer.size) > 0.001
        ? [{ observer, rect: { width, height } }]
        : [];
    });
    if (pending.length === 0) {
      return;
    }
    act(() =>
      pending.forEach(({ observer, rect }) => {
        observer.size = rect.width + rect.height;
        const entry = {
          contentRect: rect,
          borderBoxSize: [{ inlineSize: rect.width, blockSize: rect.height }],
        };
        observer.callback([entry as unknown as ResizeObserverEntry], {} as ResizeObserver);
      })
    );
  }
  throw new Error('The split never settles');
}

function resize(next: number | undefined) {
  space = next;
  settle();
}

const OriginalResizeObserver = window.ResizeObserver;

beforeEach(() => {
  space = undefined;
  observers = [];
  window.ResizeObserver = class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(element: HTMLElement) {
      observers.push({ callback: this.callback, element, size: 0 });
    }
    unobserve() {}
    disconnect() {
      observers = observers.filter(({ callback }) => callback !== this.callback);
    }
  } as unknown as typeof ResizeObserver;
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 0;
  });
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(
    this: HTMLElement
  ) {
    return measure(this) as DOMRect;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  window.ResizeObserver = OriginalResizeObserver;
});

type Sizes = Array<number | string>;
type PaneProps = Omit<React.ComponentProps<typeof Split.Pane>, 'children'> & {
  id?: string;
  'data-content'?: number;
  'data-text'?: number;
};
type SplitProps = Omit<React.ComponentProps<typeof Split>, 'children'>;

let setSizes: (sizes: Sizes) => void;
let setPanes: (panes: PaneProps[]) => void;
let setProps: (props: SplitProps & { resizer?: React.CSSProperties }) => void;

/** A split of `panes`, controlled from `initial` when there is one */
function setup({
  panes: initialPanes,
  initial,
  size,
  accept = (next: number[]): Sizes => next,
  ...initialProps
}: SplitProps & {
  panes: PaneProps[];
  initial?: Sizes;
  size?: number;
  accept?: (sizes: number[]) => Sizes;
  resizer?: React.CSSProperties;
}) {
  space = size;
  const splitRef = React.createRef<SplitHandlers>();
  const onSizesChange = jest.fn();

  function Harness() {
    const [sizes, updateSizes] = React.useState(initial);
    const [panes, updatePanes] = React.useState(initialPanes);
    const [{ resizer, ...props }, updateProps] = React.useState(initialProps);
    const vertical = props.orientation !== 'horizontal';
    setSizes = (next) => act(() => updateSizes(next));
    setPanes = (next) => act(() => updatePanes(next));
    setProps = (next) => act(() => updateProps((current) => ({ ...current, ...next })));
    return (
      <Split
        data-testid="split"
        splitRef={splitRef}
        sizes={sizes}
        onSizesChange={(next) => {
          onSizesChange(next);
          if (initial) {
            updateSizes(accept(next));
          }
        }}
        {...props}
      >
        {panes.flatMap((pane, index) => [
          index > 0 && (
            <Split.Resizer
              key={`resizer-${index}`}
              style={{ [vertical ? 'width' : 'height']: RESIZER, ...resizer }}
            />
          ),
          <Split.Pane key={pane.id ?? index} data-pane {...pane}>
            {index}
          </Split.Pane>,
        ])}
      </Split>
    );
  }

  render(<Harness />);
  settle();
  return { splitRef, onSizesChange, ...tools(splitRef) };
}

function tools(splitRef: React.RefObject<Pick<SplitHandlers, 'getSizes'> | null>) {
  const root = screen.getByTestId('split');
  const sizes = () => splitRef.current!.getSizes().map((size) => Math.round(size * 100) / 100);
  const resizers = () => screen.getAllByRole('separator');
  const vertical = getAxis(root) === 'width';
  return {
    root,
    resizers,
    sizes: () => {
      settle();
      return sizes();
    },
    /** How much of the container the panes and the resizers leave empty */
    empty: () => {
      settle();
      const layout = layOut(root);
      const gap = px(window.getComputedStyle(root).getPropertyValue('column-gap'));
      const children = ([...root.children] as HTMLElement[]).filter(
        (child) => window.getComputedStyle(child).position !== 'absolute'
      );
      const taken = children.reduce(
        (sum, child) => {
          const { marginLeft, marginRight } = window.getComputedStyle(child);
          return sum + layout.of(child) + px(marginLeft) + px(marginRight);
        },
        gap * (children.length - 1)
      );
      return Math.round((layout.size - getEdges(root, getAxis(root)) - taken) * 100) / 100;
    },
    drag: (index: number, delta: number) => {
      const { left, top, width, height } = resizers()[index].getBoundingClientRect();
      const at = (moved: number) =>
        vertical ? { clientX: left + width / 2 + moved } : { clientY: top + height / 2 + moved };
      fireEvent.mouseDown(resizers()[index], at(0));
      fireEvent.mouseMove(document, at(delta));
      fireEvent.mouseUp(document);
    },
    key: (index: number, code: string) => {
      resizers()[index].focus();
      fireEvent.keyDown(resizers()[index], { code, key: code });
    },
  };
}

describe('Split in a layout', () => {
  describe('a container as large as its panes', () => {
    const rows = {
      orientation: 'horizontal' as const,
      panes: [{ initialHeight: 100 }, { initialHeight: 200 }],
    };

    it.each([
      ['pixels', [300, 160], [300, 160]],
      ['smaller pixels', [60, 100], [60, 100]],
      ['percentages', ['50%', '50%'], [155, 155]],
      ['one pane', [250, undefined], [250, 200]],
    ])('holds still after `setSizes` in %s', (_, next, expected) => {
      const { splitRef, sizes } = setup(rows);
      act(() => splitRef.current!.setSizes(next));
      expect(sizes()).toEqual(expected);
    });

    it('holds still in columns too, when the split is inline', () => {
      const { splitRef, sizes } = setup({
        inline: true,
        panes: [{ initialWidth: 100 }, { initialWidth: 200 }],
      });
      act(() => splitRef.current!.setSizes([300, 160]));
      expect(sizes()).toEqual([300, 160]);
    });

    it('holds still after a reset to percentages', () => {
      const { splitRef, sizes, resizers } = setup({
        orientation: 'horizontal',
        panes: [{ initialHeight: '50%' }, { initialHeight: '50%' }],
      });
      act(() => splitRef.current!.setSizes([300, 160]));
      act(() => splitRef.current!.resetAll());
      const [before, after] = sizes();
      expect(before + after).toBeLessThan(600);

      fireEvent.doubleClick(resizers()[0]);
      const [first, second] = sizes();
      expect(first + second).toBeLessThan(800);
    });

    it('takes presets, before and after a change', () => {
      const { splitRef, drag, sizes, onSizesChange } = setup({
        ...rows,
        initial: [100, 200],
        panes: [{ collapsible: true }, {}],
      });
      drag(0, 40);
      expect(sizes()).toEqual([140, 160]);
      const dragged = onSizesChange.mock.lastCall![0];

      setSizes([300, 300]);
      expect(sizes()).toEqual([300, 300]);
      setSizes(dragged);
      expect(sizes()).toEqual([140, 160]);

      act(() => splitRef.current!.collapse(0));
      expect(sizes()).toEqual([0, 300]);
      setSizes([100, 300]);
      expect(sizes()).toEqual([100, 300]);
    });

    it('goes from columns to rows', () => {
      const { drag, sizes } = setup({ size: 810, initial: ['50%', '50%'], panes: [{}, {}] });
      drag(0, -100);
      expect(sizes()).toEqual([300, 500]);
      space = undefined;
      setProps({ orientation: 'horizontal' });
      expect(sizes()).toEqual([300, 500]);
    });

    it('fits rows of a given height, coming from columns', () => {
      const { drag, sizes, empty } = setup({
        size: 810,
        initial: ['50%', '50%'],
        panes: [{}, {}],
      });
      drag(0, -100);
      space = 410;
      setProps({ orientation: 'horizontal' });
      expect(sizes()).toEqual([150, 250]);
      resize(810);
      expect(sizes()).toEqual([300, 500]);
      expect(empty()).toBe(0);
    });

    it('stops at a limit that changes', () => {
      const { drag, sizes } = setup({ ...rows, initial: [100, 200], panes: [{}, {}] });
      drag(0, 40);
      setPanes([{ minHeight: 180 }, {}]);
      const [before, after] = sizes();
      expect(before).toBeGreaterThanOrEqual(180);
      expect(before + after).toBeLessThan(420);
    });
  });

  describe('the space the panes share', () => {
    const thirds = { initial: ['25%', '50%', '25%'], panes: [{}, {}, {}] };

    it.each([
      ['a padding', { style: { padding: 16 } }],
      ['a border', { style: { border: '3px solid' } }],
      ['a gap', { style: { columnGap: 12 } }],
      ['margins on the resizers', { resizer: { marginLeft: 4, marginRight: 4 } }],
      ['negative margins', { resizer: { marginLeft: -5, marginRight: -5 } }],
    ])('is filled to the end with %s, whatever moves', (_, props) => {
      const { drag, sizes, empty } = setup({ ...thirds, ...props, size: 820 });
      const [first, second, third] = sizes();
      expect(second).toBeCloseTo(first * 2, 1);
      expect(third).toBe(first);
      expect(empty()).toBe(0);
      drag(0, 60);
      expect(sizes()).toEqual([first + 60, second - 60, third]);
      resize(1600);
      expect(empty()).toBe(0);
      resize(820);
      expect(sizes()).toEqual([first + 60, second - 60, third]);
    });

    it('does not count a resizer out of the flow, nor a gap for it', () => {
      const { sizes, empty } = setup({
        ...thirds,
        size: 824,
        style: { columnGap: 12 },
        resizer: { position: 'absolute' },
      });
      expect(sizes()).toEqual([200, 400, 200]);
      expect(empty()).toBe(0);
    });

    it('never comes out of the resizers', () => {
      const { sizes, resizers, root } = setup({
        size: 620,
        initial: ['80%', '80%', '40%'],
        panes: [{}, {}, {}],
      });
      expect(root).toHaveAttribute('data-controlled');
      expect(resizers().map((resizer) => resizer.getBoundingClientRect().width)).toEqual([10, 10]);
      expect(sizes()).toEqual([240, 240, 120]);
    });

    it('takes no pixels for a collapsed pane that is not displayed', () => {
      const { sizes, empty } = setup({
        size: 1000,
        initial: [48, '100%'],
        panes: [{ collapsible: true, collapsedSize: 48, style: { display: 'none' } }, {}],
      });
      expect(sizes()).toEqual([0, 990]);
      expect(empty()).toBe(0);
    });

    it.each([1220, 635])('is filled when the container grows to %s during a drag', (size) => {
      const { root, resizers, sizes, empty } = setup({ ...thirds, size: 620 });
      const { left } = resizers()[0].getBoundingClientRect();
      fireEvent.mouseDown(resizers()[0], { clientX: left + 5 });
      fireEvent.mouseMove(document, { clientX: left + 35 });
      resize(size);
      fireEvent.mouseMove(document, { clientX: left + 65 });
      fireEvent.mouseUp(document);
      expect(empty()).toBe(0);
      const [first, , third] = sizes();
      expect(first / third).toBeCloseTo(210 / 150, 1);
      resize(2020);
      expect(empty()).toBe(0);
      expect(root).toBeInTheDocument();
    });

    it('is filled by panes in pixels too, once a drag has moved them', () => {
      const { resizers, sizes } = setup({ size: 610, initial: [300, 300], panes: [{}, {}] });
      const { left } = resizers()[0].getBoundingClientRect();
      fireEvent.mouseDown(resizers()[0], { clientX: left + 5 });
      fireEvent.mouseMove(document, { clientX: left + 35 });
      resize(910);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([495, 405]);
    });

    it('keeps the part left empty on purpose when the container grows during a drag', () => {
      const onResizeEnd = jest.fn();
      const { resizers, sizes, onSizesChange } = setup({
        size: 610,
        initial: ['25%', '25%'],
        panes: [{ onResizeEnd }, {}],
      });
      const { left } = resizers()[0].getBoundingClientRect();
      fireEvent.mouseDown(resizers()[0], { clientX: left + 5 });
      fireEvent.mouseMove(document, { clientX: left + 35 });
      resize(910);
      fireEvent.mouseUp(document);
      expect(sizes()).toEqual([270, 180]);
      expect(onSizesChange).toHaveBeenLastCalledWith([270, 180]);
      expect(onResizeEnd).toHaveBeenLastCalledWith(expect.objectContaining({ width: 270 }));
    });

    it('changes with the resizers', () => {
      const { drag, sizes, empty } = setup({ ...thirds, size: 820 });
      drag(0, 40);
      expect(sizes()).toEqual([240, 360, 200]);
      setProps({ resizer: { width: 60 } });
      expect(sizes()).toEqual([210, 315, 175]);
      expect(empty()).toBe(0);
    });

    it('goes on being filled by a pane its limits had stopped', () => {
      const { drag, sizes, empty } = setup({
        size: 620,
        initial: ['10%', '60%', '30%'],
        panes: [{ minWidth: 200 }, {}, {}],
      });
      drag(1, 20);
      const before = sizes();
      resize(1220);
      expect(sizes()).toEqual(before.map((size) => expect.closeTo(size * 2, 1)));
      expect(empty()).toBe(0);
    });

    describe('beside a rail', () => {
      const panes = [{ collapsible: true, collapsedSize: 48 }, { maxWidth: 300 }, {}];

      it('is filled as the container grows', () => {
        const { splitRef, sizes, empty } = setup({
          size: 620,
          initial: ['25%', '50%', '25%'],
          panes: [panes[0], {}, {}],
        });
        act(() => splitRef.current!.collapse(0));
        expect(sizes()).toEqual([48, 402, 150]);
        resize(1220);
        expect(sizes()[0]).toBe(48);
        expect(empty()).toBe(0);
        act(() => splitRef.current!.expand(0));
        expect(empty()).toBe(0);
      });

      it.each([
        ['pixels for the rail and shares of the rest', [48, `${(100 * 300) / 552}%`, '45.6522%']],
        ['shares of the whole', ['8%', '50%', '42%']],
        ['shares cut to two decimals', ['8.05%', '50%', '41.95%']],
      ])('gives a stored layout back exactly, in %s', (_, stored) => {
        const { root, sizes, empty } = setup({ size: 620, initial: stored, panes });
        expect(root.firstElementChild).toHaveAttribute('data-collapsed');
        expect(sizes().map(Math.round)).toEqual([48, 300, 252]);
        expect(empty()).toBeCloseTo(0, 0);
      });

      it('is filled by stored shares in a window of another size', () => {
        const { sizes, empty } = setup({
          size: 1220,
          initial: [48, '50%', '50%'],
          panes: [panes[0], {}, {}],
        });
        expect(sizes()).toEqual([48, 576, 576]);
        expect(empty()).toBe(0);
        resize(620);
        expect(sizes()).toEqual([48, 276, 276]);
      });
    });
  });

  describe('a layout the parent hands back', () => {
    it('is the nearest one, among steps of less than a pixel', () => {
      const { key, sizes, onSizesChange } = setup({
        size: 610,
        initial: ['50%', '50%'],
        panes: [{}, {}],
        step: 0.4,
      });
      for (let i = 0; i < 3; i += 1) {
        key(0, 'ArrowRight');
      }
      const [first] = onSizesChange.mock.calls[0][0];
      setSizes(onSizesChange.mock.calls[0][0]);
      expect(first).toBeCloseTo(300.4, 5);
      expect(sizes()[0]).toBeCloseTo(300.4, 5);
    });

    it('is measured whole before any pane moves', () => {
      const { splitRef, sizes, onSizesChange } = setup({
        size: 820,
        initial: [200, 400, 200],
        panes: [{}, {}, { collapsible: true, collapsedSize: 20 }],
      });
      // Too much for the container: flexbox squeezes the third pane as soon as the first is written
      setSizes([580, 200, 20]);
      expect(sizes()).toEqual([580, 200, 20]);
      onSizesChange.mockClear();
      act(() => splitRef.current!.expand(2));
      expect(sizes()[2]).toBe(200);
    });

    it('collapses a pane while the split is hidden', () => {
      const onCollapseChange = jest.fn();
      const { sizes } = setup({
        size: 620,
        initial: [200, 400],
        panes: [{ collapsible: true, onCollapseChange }, {}],
      });
      space = 0;
      setSizes([0, 600]);
      expect(onCollapseChange).toHaveBeenLastCalledWith(true);
      resize(620);
      expect(sizes()[0]).toBe(0);
    });

    it('stays within the limits of a pane that took the place of another', () => {
      const wide = { id: 'wide', minWidth: 300 };
      const narrow = { id: 'narrow', minWidth: 100 };
      const { drag, sizes } = setup({
        size: 1020,
        initial: [500, 510],
        panes: [narrow, { id: 'editor' }],
      });
      drag(0, -380);
      expect(sizes()).toEqual([120, 890]);
      setPanes([wide, { id: 'editor' }]);
      expect(sizes()[0]).toBeGreaterThan(250);
    });

    it('stays within the limits of panes that change places', () => {
      const wide = { id: 'wide', minWidth: 300 };
      const narrow = { id: 'narrow', minWidth: 100 };
      const { drag, sizes } = setup({ size: 1010, initial: [500, 500], panes: [narrow, wide] });
      drag(0, -380);
      expect(sizes()).toEqual([120, 880]);
      setPanes([wide, narrow]);
      expect(sizes()[0]).toBeGreaterThan(250);
    });

    it('collapses a pane by its percentage once a hidden split appears', () => {
      const onCollapseChange = jest.fn();
      const { sizes } = setup({
        size: 0,
        initial: ['0%', '100%'],
        panes: [{ collapsible: true, collapsedSize: 48, onCollapseChange }, {}],
      });
      expect(onCollapseChange).not.toHaveBeenCalled();
      resize(620);
      expect(onCollapseChange.mock.calls).toEqual([[true]]);
      expect(sizes()).toEqual([48, 562]);
    });

    it('scales a pane it leaves as it is from the size it has', () => {
      const { sizes } = setup({
        size: 620,
        initial: ['25%', '50%', '25%'],
        panes: [{}, {}, { collapsible: true, collapsedSize: 48 }],
      });
      setSizes([150, 402, 48]);
      resize(1220);
      // Of the 1152 pixels the rail leaves, as it had 150 of 552
      expect(sizes()).toEqual([313.04, 402, 48]);
    });

    it('comes back within a limit of now, and as it was once that is gone', () => {
      const { drag, sizes } = setup({
        size: 1010,
        initial: ['50%', '50%'],
        panes: [{}, {}],
      });
      drag(0, -300);
      expect(sizes()).toEqual([200, 800]);
      setPanes([{ minWidth: 400 }, {}]);
      expect(sizes()[0]).toBeGreaterThan(300);
      setPanes([{ minWidth: 100 }, {}]);
      expect(sizes()).toEqual([200, 800]);
    });
  });

  // The sizes 4.2.2 opens with, on this same flexbox
  it.each([
    ['a size and text', [{ initialWidth: 300 }, {}], [900, 1500], [281.75, 528.86]],
    ['a percentage and text', [{ initialWidth: '30%' }, {}], [900, 1500], [235.51, 574.92]],
    ['text and text', [{}, {}], [400, 1500], [83.23, 726.83]],
    [
      'text between two sizes',
      [{ initialWidth: 200 }, {}, { initialWidth: 200 }],
      [9, 1500, 9],
      [157.64, 488.95, 157.64],
    ],
  ])('opens as it always has with %s', (_, panes, content, expected) => {
    const { sizes } = setup({
      size: 820,
      panes: panes.map((pane, index) => ({ ...pane, 'data-content': content[index] })),
    });
    expect(sizes()).toEqual(expected);
  });

  it.each([
    ['no sizes', undefined, [{}, {}]],
    ['a size in columns only', undefined, [{ initialWidth: 80 }, {}]],
    ['shares', ['50%', '50%'], [{}, {}]],
  ])('turns into the rows it would open with: %s', (_, initial, panes) => {
    const texts = (panes as PaneProps[]).map((pane, index) => ({
      ...pane,
      'data-text': 20000 * (index + 1),
    }));
    const turned = setup({ size: 400, initial, panes: texts });
    space = undefined;
    setProps({ orientation: 'horizontal' });
    // At the 200 pixels across, not in the columns they were
    expect(turned.sizes()).toEqual(initial ? [150, 150] : [100, 200]);
  });

  it('keeps a percentage given with `setSizes` a percentage', () => {
    const { splitRef, sizes, empty } = setup({
      size: 620,
      panes: [{ initialWidth: 200 }, { initialWidth: 200 }, { initialWidth: 200 }],
    });
    act(() => splitRef.current!.setSizes(['50%', '25%', '25%']));
    resize(1220);
    expect(empty()).toBe(0);
    expect(sizes()[1]).toBe(sizes()[2]);
  });
});

describe('useSplit in a layout', () => {
  function setupHook(wrapped: boolean, size: number | undefined, sizes?: Sizes) {
    space = size;
    const splitRef = React.createRef<ReturnType<typeof useSplit>>() as React.RefObject<
      ReturnType<typeof useSplit>
    >;
    function Hook() {
      const [state, update] = React.useState(sizes);
      const split = useSplit({
        panes: [{ initialSize: 100 }, { initialSize: 200 }],
        sizes: state,
        onSizesChange: sizes && update,
      });
      splitRef.current = split;
      return (
        <div ref={split.ref} data-testid="split" style={{ display: 'flex' }}>
          {[0, 1].map((index) => {
            const pane = <div data-pane {...split.getPaneProps({ index })} />;
            return (
              <React.Fragment key={index}>
                {wrapped ? <div>{pane}</div> : pane}
                {index === 0 && <div {...split.getResizerProps({ index })} />}
              </React.Fragment>
            );
          })}
        </div>
      );
    }
    render(<Hook />);
    return { splitRef, ...tools(splitRef) };
  }

  it('holds still after `setSizes` when the container is as large as its panes', () => {
    const { splitRef, sizes } = setupHook(false, undefined);
    act(() => splitRef.current.setSizes([300, 160]));
    expect(sizes()).toEqual([300, 160]);
  });

  it.each([false, true])('shares the container, with the panes wrapped: %s', (wrapped) => {
    const { sizes, empty } = setupHook(wrapped, 610, ['25%', '75%']);
    expect(sizes()).toEqual([150, 450]);
    expect(empty()).toBe(0);
  });

  it('reports a pane that opens as the page shows it', () => {
    space = 610;
    const onSizesChange = jest.fn();
    const splitRef = { current: null as unknown as ReturnType<typeof useSplit> };
    function Hook() {
      const split = useSplit({
        panes: [{ initialSize: 300, collapsible: true }, { initialSize: 500 }],
        onSizesChange,
      });
      splitRef.current = split;
      return (
        <div ref={split.ref} data-testid="split" style={{ display: 'flex' }}>
          <div data-pane {...split.getPaneProps({ index: 0 })} />
          <div {...split.getResizerProps({ index: 0 })} />
          <div data-pane {...split.getPaneProps({ index: 1 })} />
        </div>
      );
    }
    render(<Hook />);
    act(() => splitRef.current.collapse(0));
    act(() => splitRef.current.setSizes([400, 500]));
    expect(onSizesChange.mock.lastCall![0]).toEqual(splitRef.current.getSizes());
  });

  it('never shrinks a resizer', () => {
    const { resizers } = setupHook(false, 610, ['90%', '90%']);
    expect(resizers()[0].getBoundingClientRect().width).toBe(10);
  });
});
