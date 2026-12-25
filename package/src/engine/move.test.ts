import {
  getReach,
  resolveLimit,
  resolveMove,
  type MoveInput,
  type MovePane,
  type SplitRedistributeFn,
} from './move';

const NO_SNAP = { snapPoints: [], snapTolerance: 10 };

/** Three panes of 200 with a minimum of 100, the resizer between the first two */
const panes = (...changes: Array<Partial<MovePane>>): MovePane[] =>
  [0, 1, 2].map((i) => ({ size: 200, min: 100, ...changes[i] }));

const move = (input: Partial<MoveInput>) =>
  resolveMove({
    panes: panes(),
    index: 0,
    delta: 0,
    redistribute: 'nearest',
    snap: NO_SNAP,
    ...input,
  });

const total = (sizes: number[]) => sizes.reduce((sum, size) => sum + size, 0);

describe('resolveMove', () => {
  it('moves only the two panes around the resizer with a key that collapses one of them', () => {
    const collapse = { collapsed: false, threshold: 50, collapsedSize: 0 };
    const row = [{ size: 300 }, { size: 50, min: 50, collapse }, { size: 300 }];
    (['none', 'nearest', 'equal'] as const).forEach((redistribute) =>
      [8, 64].forEach((step) =>
        expect(
          move({ panes: row, index: 1, delta: -step, redistribute, keyboard: true })
        ).toMatchObject({ sizes: [300, 0, 350], collapsedIndex: 1 })
      )
    );
  });

  it("stops at the neighbour's minimum without a strategy", () => {
    expect(move({ redistribute: 'none', delta: 150 }).sizes).toEqual([300, 100, 200]);
  });

  describe('nearest', () => {
    it('takes from the neighbour first, then from the pane past it', () => {
      expect(move({ delta: 80 }).sizes).toEqual([280, 120, 200]);
      expect(move({ delta: 150 }).sizes).toEqual([350, 100, 150]);
      expect(move({ delta: 900 }).sizes).toEqual([400, 100, 100]);
    });

    it('works towards the first pane too', () => {
      expect(move({ index: 1, delta: -150 }).sizes).toEqual([150, 100, 350]);
    });

    it("stops at the growing pane's maximum", () => {
      expect(move({ panes: panes({ max: 320 }), delta: 150 }).sizes).toEqual([320, 100, 180]);
    });

    it('leaves alone a pane already below its minimum', () => {
      expect(move({ panes: panes({}, { size: 60 }), delta: 50 }).sizes).toEqual([250, 60, 150]);
    });
  });

  describe('equal', () => {
    it('takes the same from every pane, and what one cannot give from the others', () => {
      expect(move({ redistribute: 'equal', delta: 60 }).sizes).toEqual([260, 170, 170]);
      expect(
        move({ redistribute: 'equal', panes: panes({}, { min: 180 }), delta: 90 }).sizes
      ).toEqual([290, 180, 130]);
    });

    it('works towards the first pane too', () => {
      expect(move({ redistribute: 'equal', index: 1, delta: -60 }).sizes).toEqual([170, 170, 260]);
    });
  });

  describe('collapsible panes', () => {
    const collapse = { collapsed: false, threshold: 100, collapsedSize: 0 };

    it('collapses the neighbour below its threshold, then takes from the pane past it', () => {
      const input = { panes: panes({}, { collapse }) };
      expect(move({ ...input, delta: 100 })).toMatchObject({ sizes: [300, 100, 200] });
      expect(move({ ...input, delta: 101 })).toMatchObject({
        sizes: [400, 0, 200],
        collapsedIndex: 1,
      });
      expect(move({ ...input, delta: 250 })).toMatchObject({
        sizes: [450, 0, 150],
        collapsedIndex: 1,
      });
    });

    it('holds the neighbour at a minimum above its threshold while the next pane gives', () => {
      const input = { panes: panes({}, { collapse: { ...collapse, threshold: 40 } }) };
      expect(move({ ...input, delta: 130 }).sizes).toEqual([330, 100, 170]);
      expect(move({ ...input, delta: 170 })).toMatchObject({ sizes: [400, 0, 200] });
    });

    it('collapses the neighbour in equal shares', () => {
      const input = { redistribute: 'equal' as const, panes: panes({}, { collapse }) };
      expect(move({ ...input, delta: 199 }).sizes[1]).toBeCloseTo(100.5);
      // The last pane gives all it can (100), the neighbour the other 110: it closes at 90
      expect(move({ ...input, delta: 210 })).toMatchObject({
        sizes: [500, 0, 100],
        collapsedIndex: 1,
      });
    });

    it('opens a collapsed pane past its threshold, with space from the farther panes', () => {
      const input = {
        index: 1,
        panes: panes({}, { size: 110 }, { size: 0, collapse: { ...collapse, collapsed: true } }),
      };
      expect(move({ ...input, delta: -90 })).toMatchObject({
        sizes: [200, 110, 0],
        collapsedIndex: 2,
      });
      expect(move({ ...input, delta: -105 })).toMatchObject({ sizes: [105, 100, 105] });
    });

    it('keeps it closed when the panes cannot give the space to open it', () => {
      const closed = { size: 0, collapse: { ...collapse, collapsed: true, threshold: 150 } };
      expect(
        move({ index: 1, panes: panes({ size: 120 }, { size: 120 }, closed), delta: -200 })
      ).toMatchObject({ sizes: [120, 120, 0], collapsedIndex: 2 });
    });

    it('skips a collapsed neighbour and a collapsed pane past it', () => {
      const closed = { size: 0, collapse: { ...collapse, collapsed: true } };
      expect(move({ panes: panes({}, closed), delta: 50 }).sizes).toEqual([250, 0, 150]);
      expect(move({ panes: panes({}, {}, closed), delta: 150 }).sizes).toEqual([300, 100, 0]);
    });

    it('collapses a neighbour at its minimum with one key, moving those two panes only', () => {
      expect(
        move({
          redistribute: 'equal',
          keyboard: true,
          panes: panes({}, { size: 100, collapse: { ...collapse, threshold: 40 } }),
          delta: 8,
        })
      ).toMatchObject({ sizes: [300, 0, 200], collapsedIndex: 1 });
    });
  });

  describe('snap points', () => {
    const snap = (...snapPoints: Array<number | string>) => ({ snapPoints, snapTolerance: 10 });

    it('settles the two panes around the resizer', () => {
      expect(move({ snap: snap(250), delta: 45 })).toEqual({
        sizes: [250, 150, 200],
        snappedPoint: 250,
      });
      expect(move({ snap: snap('50%'), delta: 5 })).toEqual({
        sizes: [200, 200, 200],
        snappedPoint: 200,
      });
    });

    it('reaches a point ahead with space from the pane past the neighbour', () => {
      expect(move({ snap: snap(350), delta: 143 })).toEqual({
        sizes: [350, 100, 150],
        snappedPoint: 350,
      });
      expect(move({ snap: snap(350), delta: 157 })).toEqual({
        sizes: [350, 107, 143],
        snappedPoint: 350,
      });
    });

    it('reads the points from the pane after the resizer with snapFrom', () => {
      expect(move({ index: 1, snapFrom: 'after', snap: snap(350), delta: -143 })).toEqual({
        sizes: [150, 100, 350],
        snappedPoint: 350,
      });
    });

    it('does not open a collapsed neighbour to reach a point', () => {
      const closed = { collapsed: true, threshold: 100, collapsedSize: 0 };
      expect(
        move({ snap: snap(250), panes: panes({}, { size: 0, collapse: closed }), delta: 45 })
      ).toEqual({ sizes: [250, 0, 150], snappedPoint: 250 });
    });
  });

  describe('a custom function', () => {
    it('receives the sizes, the limits, the resizer and the delta', () => {
      const redistribute = jest.fn<number[], Parameters<SplitRedistributeFn>>(() => [1, 2, 3]);
      const input = panes({ min: undefined, max: 500 }, {}, {});
      expect(move({ panes: input, index: 1, delta: -12, redistribute }).sizes).toEqual([1, 2, 3]);
      expect(redistribute).toHaveBeenCalledWith({
        sizes: [200, 200, 200],
        panes: [
          { min: 0, max: 500, collapsed: false },
          { min: 100, max: Infinity, collapsed: false },
          { min: 100, max: Infinity, collapsed: false },
        ],
        resizerIndex: 1,
        delta: -12,
      });
    });

    it.each([[[1, 2]], [[1, 2, Number.NaN]], [undefined]])('ignores the answer %p', (answer) => {
      expect(move({ delta: 50, redistribute: () => answer as unknown as number[] }).sizes).toEqual([
        200, 200, 200,
      ]);
    });
  });

  it('keeps the total, whatever the move', () => {
    const closed = { collapsed: true, threshold: 100, collapsedSize: 20 };
    const open = { collapsed: false, threshold: 80, collapsedSize: 20 };
    const layouts = [
      panes(),
      panes({ max: 260 }, { collapse: open }, { min: 190 }),
      panes({ collapse: open }, { size: 20, collapse: closed }, { max: 230 }),
    ];

    for (const layout of layouts) {
      for (const redistribute of ['none', 'nearest', 'equal'] as const) {
        for (const index of [0, 1]) {
          for (const snap of [NO_SNAP, { snapPoints: [150, 260, '40%'], snapTolerance: 25 }]) {
            for (let delta = -450; delta <= 450; delta += 7) {
              const { sizes } = move({ panes: layout, redistribute, index, snap, delta });
              expect(total(sizes)).toBeCloseTo(total(layout.map((pane) => pane.size)));
              expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0);
            }
          }
        }
      }
    }
  });
});

describe('resolveLimit and getReach', () => {
  it('stops at the pair without a strategy, and at every pane with one', () => {
    const input = { panes: panes(), index: 0 };
    expect(resolveLimit({ ...input, redistribute: 'none' }, 'max')).toEqual([300, 100, 200]);
    expect(resolveLimit({ ...input, redistribute: 'nearest' }, 'max')).toEqual([400, 100, 100]);
    expect(resolveLimit({ ...input, redistribute: 'equal' }, 'min')).toEqual([100, 300, 200]);
    expect(getReach({ ...input, redistribute: 'nearest' })).toEqual({ min: 100, max: 400 });
  });

  it('leaves a collapsed pane where it is', () => {
    const closed = { size: 0, collapse: { collapsed: true, threshold: 100, collapsedSize: 0 } };
    const input = { panes: panes({}, closed), index: 0 };
    expect(resolveLimit({ ...input, redistribute: 'none' }, 'max')).toEqual([200, 0, 200]);
    expect(resolveLimit({ ...input, redistribute: 'nearest' }, 'max')).toEqual([300, 0, 100]);
    expect(resolveLimit({ ...input, redistribute: 'nearest' }, 'min')).toEqual([200, 0, 200]);
  });

  it('asks a custom function for the limits of the pane before the resizer', () => {
    const redistribute: SplitRedistributeFn = ({ sizes, delta }) => [
      sizes[0] + delta,
      sizes[1],
      sizes[2] - delta,
    ];
    const input = { panes: panes({ max: 280 }), index: 0, redistribute };
    expect(getReach(input)).toEqual({ min: 100, max: 280 });
    expect(resolveLimit(input, 'max')).toEqual([280, 200, 120]);
    expect(resolveLimit({ ...input, panes: panes({ max: 200 }) }, 'max')).toEqual([200, 200, 200]);
  });
});
