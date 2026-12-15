import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { GameEngine } from './GameEngine';
import { getIslandScreenBounds } from './IslandWorld';

type TouchSample = {
  pointerId: number;
  pointerType: 'touch';
  globalX: number;
  globalY: number;
  button: 0;
};
type InputEvent = 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel';

function setup() {
  const engine = new GameEngine();
  const input = engine as unknown as Record<InputEvent, (event: TouchSample) => void> & {
    container: HTMLDivElement;
    worldContainer: Container;
  };
  input.container = document.createElement('div');
  Object.defineProperties(input.container, {
    clientWidth: { value: 844 },
    clientHeight: { value: 390 },
  });
  input.worldContainer = new Container();
  const { left, right, top, bottom } = getIslandScreenBounds();
  engine.moveCamera((left + right) / 2, (top + bottom) / 2);

  return {
    engine,
    touch(event: InputEvent, pointerId: number, x: number, y = 195) {
      input[event]({ pointerId, pointerType: 'touch', globalX: x, globalY: y, button: 0 });
    },
    worldX(screenX: number) {
      return (screenX - input.worldContainer.x) / engine.getCameraState().zoom;
    },
  };
}

describe('park touch navigation', () => {
  it('zooms around the moving pinch midpoint and can pan after one finger lifts', () => {
    const { engine, touch, worldX } = setup();
    touch('onPointerDown', 1, 360);
    touch('onPointerDown', 2, 440);
    const anchor = worldX(400);

    touch('onPointerMove', 2, 480);
    expect(engine.getCameraState().zoom).toBeCloseTo(1.5);
    expect(worldX(420)).toBeCloseTo(anchor);

    touch('onPointerUp', 1, 360);
    const beforePan = engine.getCameraState();
    touch('onPointerMove', 2, 450);
    const afterPan = engine.getCameraState();
    expect(afterPan.x).toBeCloseTo(beforePan.x + 20);
    expect(afterPan.y).toBeCloseTo(beforePan.y);
    expect(afterPan.zoom).toBe(beforePan.zoom);
    touch('onPointerUp', 2, 450);
  });

  it('ignores road editing throughout a pinch and still paints with a fresh one-finger drag', () => {
    const { engine, touch } = setup();
    const paint = vi.fn();
    engine.setRoadEditor({ paint });

    touch('onPointerDown', 1, 360);
    touch('onPointerDown', 2, 440);
    touch('onPointerMove', 2, 480);
    touch('onPointerUp', 2, 480);
    touch('onPointerMove', 1, 330);
    touch('onPointerUp', 1, 330);
    expect(paint).not.toHaveBeenCalled();

    touch('onPointerDown', 3, 360);
    touch('onPointerMove', 3, 480);
    touch('onPointerUp', 3, 480);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint.mock.calls[1][0]).toEqual(paint.mock.calls[0][0]);
    expect(paint.mock.calls[1][1]).not.toEqual(paint.mock.calls[1][0]);
  });

  it('does not select a fence after a pinch is interrupted and accepts the following tap', () => {
    const { engine, touch } = setup();
    const pickFence = vi.fn();
    engine.setFencePicker(pickFence);
    touch('onPointerDown', 1, 360);
    touch('onPointerDown', 2, 440);
    touch('onPointerCancel', 2, 440);
    touch('onPointerUp', 1, 360);
    expect(pickFence).not.toHaveBeenCalled();

    touch('onPointerDown', 3, 420);
    touch('onPointerUp', 3, 420);
    expect(pickFence).toHaveBeenCalledOnce();
  });
});
