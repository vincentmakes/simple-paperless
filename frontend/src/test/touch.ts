import { act, fireEvent } from "@testing-library/react";

type Point = [x: number, y: number];

const touches = (points: Point[]) => ({ touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) });

/** One finger put down on `target`. `more`: with these fingers beside it. */
export const touchDown = (target: Element, at: Point = [100, 100], ...more: Point[]) =>
  fireEvent.touchStart(target, touches([at, ...more]));

/** The finger moved there. `false` when the page kept the browser from scrolling. */
export const touchTo = (target: Element, to: Point) => fireEvent.touchMove(target, touches([to]));

export const touchUp = (target: Element) => fireEvent.touchEnd(target, { touches: [] });

/** A finger that goes down `distance` pixels on `target` and lets go. */
export function pullDown(target: Element, distance: number): void {
  act(() => {
    touchDown(target, [100, 100]);
    // A browser reports the way in several steps.
    touchTo(target, [100, 100 + distance / 2]);
    touchTo(target, [100, 100 + distance]);
    touchUp(target);
  });
}
