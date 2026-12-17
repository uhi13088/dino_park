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

function setup(useModels = false) {
  const engine = new GameEngine();
  const input = engine as unknown as Record<InputEvent, (event: TouchSample) => void> & {
    container: HTMLDivElement;
    worldContainer: Container;
    onWheel(event: Partial<WheelEvent>): void;
    advanceZoom(deltaMS: number): void;
    toWorldPoint(x: number, y: number): { x: number; y: number };
  };
  input.container = document.createElement('div');
  Object.defineProperties(input.container, {
    clientWidth: { value: 844 },
    clientHeight: { value: 390 },
  });
  input.worldContainer = new Container();
  if (useModels) Object.assign(input, { models: { setEditing: vi.fn() } });
  const { left, right, top, bottom } = getIslandScreenBounds();
  engine.moveCamera((left + right) / 2, (top + bottom) / 2);

  return {
    engine,
    input,
    touch(event: InputEvent, pointerId: number, x: number, y = 195) {
      input[event]({ pointerId, pointerType: 'touch', globalX: x, globalY: y, button: 0 });
    },
    worldX(screenX: number) {
      return (screenX - input.worldContainer.x) / engine.getCameraState().zoom;
    },
  };
}

describe('park touch navigation', () => {
  it('accumulates button taps over multiple frames without moving the selected view', () => {
    const { engine, input } = setup(true);
    engine.moveCamera(608, 130);
    engine.rotateCamera();
    engine.cycleCameraTilt();
    const before = engine.getCameraState();
    engine.zoomBy(1.25);
    engine.zoomBy(1.25);
    expect(engine.getCameraState()).toEqual(before);
    let previous = before.zoom;
    for (let frame = 0; frame < 32; frame++) {
      input.advanceZoom(16);
      const current = engine.getCameraState();
      expect(current.zoom).toBeGreaterThanOrEqual(previous);
      expect(current.zoom - previous).toBeLessThan(0.15);
      expect(current).toEqual({ ...before, zoom: current.zoom });
      previous = current.zoom;
    }
    expect(previous).toBeCloseTo(1.25 ** 2, 8);
    engine.zoomBy(0.8);
    input.advanceZoom(16);
    engine.moveCamera(800, 90);
    const interrupted = engine.getCameraState();
    input.advanceZoom(16);
    expect(engine.getCameraState()).toEqual(interrupted);
  });

  it('keeps the wheel anchor through a rotated and tilted view and responds to small deltas', () => {
    const { engine, input } = setup(true);
    engine.moveCamera(608, 130);
    engine.rotateCamera();
    engine.cycleCameraTilt();
    const origin = input.toWorldPoint(575, 119);
    const wheel = (deltaY: number) =>
      input.onWheel({ deltaY, offsetX: 575, offsetY: 119, preventDefault: vi.fn() });
    wheel(-1);
    input.advanceZoom(16);
    expect(engine.getCameraState().zoom).toBeGreaterThan(1);
    expect(engine.getCameraState().zoom).toBeLessThan(1.01);
    wheel(-89);
    for (let i = 0; i < 28; i++) {
      input.advanceZoom(16);
      const point = input.toWorldPoint(575, 119);
      expect(point.x).toBeCloseTo(origin.x, 5);
      expect(point.y).toBeCloseTo(origin.y, 5);
    }
    expect(engine.getCameraState().zoom).toBeCloseTo(Math.exp(90 * 0.0022));
    wheel(90);
    for (let i = 0; i < 28; i++) input.advanceZoom(16);
    expect(engine.getCameraState().zoom).toBeCloseTo(1);
  });

  it('keeps a pinch steady with finger angle jitter and tracks the initial vertical motion', () => {
    const { engine, touch } = setup(true);
    engine.moveCamera(608, 130);
    touch('onPointerDown', 1, 422, 145);
    touch('onPointerDown', 2, 422, 245);
    touch('onPointerMove', 1, 422, 135);
    touch('onPointerMove', 2, 422, 255);
    expect(engine.getCameraState().zoom).toBeCloseTo(1.2);
    touch('onPointerMove', 1, 440, 125);
    touch('onPointerMove', 2, 404, 265);
    const view = engine.getCameraState();
    expect(view.yaw).toBeUndefined();
    expect(view.depthScale).toBeUndefined();
    expect(view.zoom).toBeCloseTo(Math.hypot(36, 140) / 100);
    expect(view.x).toBeCloseTo(608);
    expect(view.y).toBeCloseTo(130);
  });

  it('recenters the first landing on drawer close unless the player moved the camera', () => {
    const { engine } = setup(true);
    engine.frameFirstBoat(392);
    const framed = engine.getCameraState();
    engine.releaseArrivalDrawer();
    expect(engine.getCameraState().x).toBeLessThan(framed.x);
    engine.frameFirstBoat(392);
    engine.moveCamera(framed.x - 10, framed.y);
    const moved = engine.getCameraState();
    engine.releaseArrivalDrawer();
    expect(engine.getCameraState()).toEqual(moved);
  });

  it('tilts with two parallel fingers, then resumes panning without jumping', () => {
    const { engine, touch } = setup(true);
    engine.moveCamera(608, 130);
    engine.rotateCamera();
    const start = engine.getCameraState();
    touch('onPointerDown', 1, 350);
    touch('onPointerDown', 2, 490);
    for (const y of [192, 187, 144, 95]) {
      touch('onPointerMove', 1, 350, y);
      touch('onPointerMove', 2, 490, y);
    }
    expect(engine.getCameraState()).toMatchObject(start);
    expect(engine.getCameraState().depthScale).toBeGreaterThan(1.5);
    touch('onPointerMove', 2, 490, 275);
    touch('onPointerMove', 1, 350, 275);
    const tilted = engine.getCameraState();
    expect(tilted.depthScale).toBeCloseTo(2 * Math.sin(Math.PI / 9));
    touch('onPointerUp', 2, 490, 275);
    touch('onPointerMove', 1, 380, 275);
    touch('onPointerUp', 1, 380, 275);
    expect(engine.getCameraState().x).toBeLessThan(tilted.x);
    expect(engine.getCameraState().depthScale).toBe(tilted.depthScale);
    engine.set3DEditing(true);
    expect(engine.getCameraState().depthScale).toBeUndefined();
    engine.set3DEditing(false);
    expect(engine.getCameraState().depthScale).toBe(tilted.depthScale);
    engine.setRoadEditor({ paint: vi.fn() });
    expect(engine.getCameraState().depthScale).toBeUndefined();
  });

  it('cycles the view angle without turning and keeps a vertical pinch as zoom', () => {
    const { engine, touch } = setup(true);
    engine.moveCamera(608, 130);
    for (const angle of [45, 65, 20, 30]) {
      engine.cycleCameraTilt();
      expect(engine.getCameraState().depthScale ?? 1).toBeCloseTo(
        2 * Math.sin((angle * Math.PI) / 180),
      );
      expect(engine.getCameraState().yaw).toBeUndefined();
    }
    touch('onPointerDown', 1, 422, 145);
    touch('onPointerDown', 2, 422, 245);
    touch('onPointerMove', 1, 422, 120);
    touch('onPointerMove', 2, 422, 270);
    expect(engine.getCameraState().zoom).toBeCloseTo(1.5);
    expect(engine.getCameraState().depthScale).toBeUndefined();
  });

  it('turns on a two-finger twist, keeps the angle for one-finger pan and restores it from the atlas', () => {
    const { engine, touch } = setup(true);
    engine.moveCamera(608, 130);
    touch('onPointerDown', 1, 350);
    touch('onPointerDown', 2, 490);
    touch('onPointerMove', 2, 480, 198);
    expect(engine.getCameraState().yaw).toBeUndefined();
    touch('onPointerMove', 2, 450, 295);
    const turned = engine.getCameraState();
    expect(turned.yaw).toBeCloseTo(Math.PI / 4);
    touch('onPointerUp', 2, 450, 295);
    touch('onPointerMove', 1, 380);
    touch('onPointerUp', 1, 380);
    expect(engine.getCameraState().x).toBeLessThan(turned.x);
    expect(engine.getCameraState().y).toBeGreaterThan(turned.y);
    expect(engine.getCameraState().yaw).toBe(turned.yaw);
    engine.set3DEditing(true);
    expect(engine.getCameraState().yaw).toBeUndefined();
    engine.set3DEditing(false);
    expect(engine.getCameraState().yaw).toBe(turned.yaw);
    engine.setRoadEditor({ paint: vi.fn() });
    expect(engine.getCameraState().yaw).toBeUndefined();
  });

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
