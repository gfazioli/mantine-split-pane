import {
  COLLAPSE_HYSTERESIS,
  getExpandSize,
  getKeyboardDelta,
  pickCollapseSide,
  resolveCollapse,
  endsCollapsed,
  type PaneCollapse,
} from './collapse';

const pane = (overrides: Partial<PaneCollapse> = {}): PaneCollapse => ({
  collapsed: false,
  threshold: 100,
  collapsedSize: 0,
  ...overrides,
});

describe('resolveCollapse', () => {
  it('collapses the pane before the resizer below its threshold, the other pane takes the space', () => {
    expect(
      resolveCollapse({ beforeSize: 300, afterSize: 700, delta: -250, before: pane() })
    ).toEqual({ side: 'before', beforeSize: 0, afterSize: 1000 });
  });

  it('collapses the pane after the resizer below its threshold', () => {
    expect(resolveCollapse({ beforeSize: 300, afterSize: 700, delta: 650, after: pane() })).toEqual(
      { side: 'after', beforeSize: 1000, afterSize: 0 }
    );
  });

  it('leaves the panes to the normal resize at or above the threshold', () => {
    expect(
      resolveCollapse({ beforeSize: 300, afterSize: 700, delta: -200, before: pane() })
    ).toBeNull();
  });

  it('ignores a pane that is not collapsible', () => {
    expect(resolveCollapse({ beforeSize: 300, afterSize: 700, delta: -290 })).toBeNull();
  });

  it('collapses to collapsedSize', () => {
    expect(
      resolveCollapse({
        beforeSize: 300,
        afterSize: 700,
        delta: -250,
        before: pane({ collapsedSize: 48 }),
      })
    ).toEqual({ side: 'before', beforeSize: 48, afterSize: 952 });
  });

  it('follows the pointer: a collapsed pane opens once the pointer is past the threshold', () => {
    const collapsed = pane({ collapsed: true });

    expect(
      resolveCollapse({ beforeSize: 0, afterSize: 1000, delta: 80, before: collapsed })
    ).not.toBeNull();
    expect(
      resolveCollapse({ beforeSize: 0, afterSize: 1000, delta: 120, before: collapsed })
    ).toBeNull();
  });

  it('counts a pane dragged to its collapsed size as collapsed when the threshold is no higher', () => {
    expect(
      resolveCollapse({
        beforeSize: 300,
        afterSize: 700,
        delta: -300,
        before: pane({ threshold: 0 }),
      })
    ).toEqual({ side: 'before', beforeSize: 0, afterSize: 1000 });
  });

  it('keeps a collapsed pane with no threshold closed against pointer jitter', () => {
    const collapsed = pane({ threshold: 0, collapsed: true });

    expect(
      resolveCollapse({ beforeSize: 0, afterSize: 1000, delta: 1, before: collapsed })
    ).not.toBeNull();
    expect(
      resolveCollapse({
        beforeSize: 0,
        afterSize: 1000,
        delta: COLLAPSE_HYSTERESIS,
        before: collapsed,
      })
    ).toBeNull();
  });
});

describe('getKeyboardDelta', () => {
  it('jumps a collapsed pane open to its threshold when a key grows it', () => {
    expect(
      getKeyboardDelta({
        beforeSize: 0,
        afterSize: 1000,
        delta: 8,
        before: pane({ collapsed: true }),
      })
    ).toBe(100);
    expect(
      getKeyboardDelta({
        beforeSize: 1000,
        afterSize: 0,
        delta: -8,
        after: pane({ collapsed: true }),
      })
    ).toBe(-100);
  });

  it('keeps a step that already reaches the threshold, or one that shrinks the pane', () => {
    expect(
      getKeyboardDelta({
        beforeSize: 0,
        afterSize: 1000,
        delta: 150,
        before: pane({ collapsed: true }),
      })
    ).toBe(150);
    expect(
      getKeyboardDelta({
        beforeSize: 0,
        afterSize: 1000,
        delta: -8,
        before: pane({ collapsed: true }),
      })
    ).toBe(-8);
    expect(getKeyboardDelta({ beforeSize: 300, afterSize: 700, delta: 8, before: pane() })).toBe(8);
  });
});

describe('getKeyboardDelta from the minimum', () => {
  it('collapses a pane already at its minimum when a key shrinks it', () => {
    expect(
      getKeyboardDelta({
        beforeSize: 200,
        afterSize: 800,
        delta: -8,
        before: pane(),
        beforeMin: 200,
      })
    ).toBe(-200);
    expect(
      getKeyboardDelta({
        beforeSize: 800,
        afterSize: 200,
        delta: 8,
        after: pane({ collapsedSize: 48 }),
        afterMin: 200,
      })
    ).toBe(152);
  });

  it('keeps the step of a pane above its minimum, or of one with no minimum', () => {
    expect(
      getKeyboardDelta({
        beforeSize: 236,
        afterSize: 764,
        delta: -64,
        before: pane(),
        beforeMin: 200,
      })
    ).toBe(-64);
    expect(getKeyboardDelta({ beforeSize: 200, afterSize: 800, delta: -8, before: pane() })).toBe(
      -8
    );
  });
});

describe('resolveCollapse, only while shrinking', () => {
  it('leaves an open pane below its threshold alone on a move that grows it', () => {
    const below = pane({ threshold: 200 });
    expect(
      resolveCollapse({ beforeSize: 100, afterSize: 900, delta: 1, before: below })
    ).toBeNull();
    expect(
      resolveCollapse({ beforeSize: 900, afterSize: 100, delta: -1, after: below })
    ).toBeNull();
    expect(
      resolveCollapse({ beforeSize: 100, afterSize: 900, delta: -1, before: below })?.side
    ).toBe('before');
  });
});

describe('endsCollapsed', () => {
  it('counts a collapsible pane at its collapsed size as collapsed', () => {
    expect(endsCollapsed(pane({ collapsed: true }), 0)).toBe(true);
    expect(endsCollapsed(pane(), 0)).toBe(true);
    expect(endsCollapsed(pane({ collapsedSize: 48 }), 48)).toBe(true);
    expect(endsCollapsed(pane({ collapsed: true }), 8)).toBe(false);
    expect(endsCollapsed(undefined, 0)).toBe(false);
  });
});

describe('getExpandSize', () => {
  it('is the threshold, or a few pixels past the collapsed size', () => {
    expect(getExpandSize(pane())).toBe(100);
    expect(getExpandSize(pane({ threshold: 0, collapsedSize: 48 }))).toBe(48 + COLLAPSE_HYSTERESIS);
  });
});

describe('pickCollapseSide', () => {
  const side = (candidate: boolean, size: number, collapsed = false) => ({
    candidate,
    collapsed,
    size,
  });

  it('picks the only candidate', () => {
    expect(pickCollapseSide(side(true, 300), side(false, 700))).toBe('before');
    expect(pickCollapseSide(side(false, 300), side(true, 700))).toBe('after');
    expect(pickCollapseSide(side(false, 300), side(false, 700))).toBeNull();
  });

  it('picks the collapsed pane, else the smaller one, of two candidates', () => {
    expect(pickCollapseSide(side(true, 700), side(true, 48, true))).toBe('after');
    expect(pickCollapseSide(side(true, 48, true), side(true, 20))).toBe('before');
    expect(pickCollapseSide(side(true, 700), side(true, 300))).toBe('after');
    expect(pickCollapseSide(side(true, 500), side(true, 500))).toBe('before');
  });
});
