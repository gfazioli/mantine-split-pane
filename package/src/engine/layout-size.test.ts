import { getLayoutSize } from './pane-controller';

describe('getLayoutSize', () => {
  const originalGetComputedStyle = window.getComputedStyle;

  afterEach(() => {
    jest.restoreAllMocks();
    window.getComputedStyle = originalGetComputedStyle;
  });

  it('matches the bounding rect when nothing is transformed', () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    jest.spyOn(element, 'getBoundingClientRect').mockReturnValue({
      width: 620,
      height: 200,
      top: 0,
      left: 0,
      bottom: 200,
      right: 620,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    } as DOMRect);

    expect(getLayoutSize(element, 'width')).toBe(620);
    expect(getLayoutSize(element, 'height')).toBe(200);
    element.remove();
  });

  it('undoes a CSS scale on an ancestor so percentages use the layout size', () => {
    const parent = document.createElement('div');
    const element = document.createElement('div');
    parent.appendChild(element);
    document.body.appendChild(parent);

    jest.spyOn(element, 'getBoundingClientRect').mockReturnValue({
      width: 558,
      height: 180,
      top: 0,
      left: 0,
      bottom: 180,
      right: 558,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    } as DOMRect);
    jest.spyOn(parent, 'getBoundingClientRect').mockReturnValue({
      width: 558,
      height: 180,
      top: 0,
      left: 0,
      bottom: 180,
      right: 558,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    } as DOMRect);

    window.getComputedStyle = ((el: Element) => {
      if (el === parent) {
        return { transform: 'matrix(0.9, 0, 0, 0.9, 0, 0)' } as CSSStyleDeclaration;
      }
      return { transform: 'none' } as CSSStyleDeclaration;
    }) as typeof window.getComputedStyle;

    // 558 / 0.9 = 620, the size before Modal's pop scale(0.9)
    expect(getLayoutSize(element, 'width')).toBeCloseTo(620);
    expect(getLayoutSize(element, 'height')).toBeCloseTo(200);
    expect(getLayoutSize(parent, 'width')).toBeCloseTo(620);

    parent.remove();
  });

  it('undoes matrix3d scales as well', () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    jest.spyOn(element, 'getBoundingClientRect').mockReturnValue({
      width: 310,
      height: 100,
      top: 0,
      left: 0,
      bottom: 100,
      right: 310,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    } as DOMRect);

    window.getComputedStyle = ((el: Element) => {
      if (el === element) {
        return {
          transform: 'matrix3d(0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)',
        } as CSSStyleDeclaration;
      }
      return { transform: 'none' } as CSSStyleDeclaration;
    }) as typeof window.getComputedStyle;

    expect(getLayoutSize(element, 'width')).toBeCloseTo(620);
    expect(getLayoutSize(element, 'height')).toBeCloseTo(200);
    element.remove();
  });
});
