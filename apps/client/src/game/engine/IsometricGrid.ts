import * as PIXI from 'pixi.js';
import { getParkOwnedPlots, type ParkEntranceSide, type ParkParcelBounds } from '@dino-park/shared';

/**
 * 2.5D 아이소메트릭 그리드 시스템
 * Phase 3에서 상세 구현 예정
 */

// 아이소메트릭 설정
export const ISO_CONFIG = {
  TILE_WIDTH: 64, // 타일 가로 크기
  TILE_HEIGHT: 32, // 타일 세로 크기 (2:1 비율)
  ORIGIN_X: 0, // 원점 X (화면 중앙으로 조정됨)
  ORIGIN_Y: 0, // 원점 Y
};

/**
 * 그리드 좌표를 화면 좌표로 변환
 */
export function gridToScreen(gridX: number, gridY: number): { x: number; y: number } {
  // Both purchasable land axes run inland from the bay.
  const screenX = (gridX + gridY) * (ISO_CONFIG.TILE_WIDTH / 2) + ISO_CONFIG.ORIGIN_X;
  const screenY = (gridY - gridX) * (ISO_CONFIG.TILE_HEIGHT / 2) + ISO_CONFIG.ORIGIN_Y;
  return { x: screenX, y: screenY };
}

/**
 * Project a continuous point before choosing its nearest gameplay tile.
 */
export function screenToGridPoint(screenX: number, screenY: number): { x: number; y: number } {
  const span = (screenX - ISO_CONFIG.ORIGIN_X) / (ISO_CONFIG.TILE_WIDTH / 2);
  const depth = (screenY - ISO_CONFIG.ORIGIN_Y) / (ISO_CONFIG.TILE_HEIGHT / 2);
  return { x: (span - depth) / 2, y: (span + depth) / 2 };
}

export function screenToGrid(screenX: number, screenY: number): { x: number; y: number } {
  const { x, y } = screenToGridPoint(screenX, screenY);
  return { x: Math.round(x), y: Math.round(y) };
}

export function isBackFacingParkEdge(side: ParkEntranceSide): boolean {
  return side === 'top' || side === 'right';
}

/**
 * 아이소메트릭 그리드 컨테이너
 */
export class IsometricGrid extends PIXI.Container {
  private gridWidth: number;
  private gridHeight: number;
  private earlyParcel: ParkParcelBounds | null = null;
  private islandParcelIds: readonly string[] = [];
  private landKey = '';
  private baseGround = new PIXI.Graphics();
  private entities: PIXI.Container;
  private entityDepthFloors = new WeakMap<PIXI.Container, number>();
  private gridLines = new PIXI.Graphics();
  private parcelHighlight = new PIXI.Graphics({ eventMode: 'none' });
  private islandParcelHighlight = new PIXI.Graphics({ eventMode: 'none', label: 'island-parcels' });
  private highlight = new PIXI.Graphics();

  constructor(width: number, height: number) {
    super();

    this.gridWidth = width;
    this.gridHeight = height;

    // 레이어 구조
    this.entities = new PIXI.Container(); // 공룡, 건물 등

    this.addChild(
      this.baseGround,
      this.gridLines,
      this.entities,
      this.parcelHighlight,
      this.islandParcelHighlight,
      this.highlight,
    );
    this.gridLines.visible = false;

    // 기본 그리드 생성
    this.drawGridGround();
  }

  private drawGridGround(): void {
    this.baseGround.clear();
    this.gridLines.clear();
    const areas = getParkOwnedPlots(
      this.gridWidth,
      this.gridHeight,
      this.earlyParcel,
      this.islandParcelIds,
    );
    for (const area of areas) {
      const left = area.x - 0.5;
      const top = area.y - 0.5;
      const right = left + area.width;
      const bottom = top + area.height;
      this.baseGround
        .poly(
          [
            gridToScreen(left, top),
            gridToScreen(right, top),
            gridToScreen(right, bottom),
            gridToScreen(left, bottom),
          ].flatMap(({ x, y }) => [x, y]),
        )
        .fill(0x97ab61);
      for (let x = left; x <= right; x++) {
        const from = gridToScreen(x, top);
        const to = gridToScreen(x, bottom);
        this.gridLines.moveTo(from.x, from.y).lineTo(to.x, to.y);
      }
      for (let y = top; y <= bottom; y++) {
        const from = gridToScreen(left, y);
        const to = gridToScreen(right, y);
        this.gridLines.moveTo(from.x, from.y).lineTo(to.x, to.y);
      }
    }
    this.gridLines.stroke({ width: 1, color: 0x33592c, alpha: 0.62 });
  }

  setShowGrid(show: boolean): void {
    this.gridLines.visible = show;
  }

  attachScenery(scenery: {
    exterior: PIXI.Container;
    ground: PIXI.Container;
    backFence: PIXI.Container;
    frontFence: PIXI.Container;
    visitors: PIXI.Container;
    crowdMarkers: PIXI.Container;
    shuttlePath: PIXI.Container;
    shuttleTraffic: PIXI.Container;
    harborTraffic: PIXI.Container;
  }): void {
    // Scenery supplies one continuous meadow on both sides of the fence.
    this.baseGround.visible = false;
    this.addChildAt(scenery.ground, 1);
    this.addChildAt(scenery.backFence, 3);
    this.addChildAt(scenery.frontFence, this.children.length - 1);
    this.entities.addChild(scenery.visitors, scenery.shuttleTraffic, scenery.harborTraffic);
    this.addChildAt(scenery.crowdMarkers, this.children.length - 1);
    this.addChildAt(scenery.exterior, 0);
    this.addChildAt(scenery.shuttlePath, this.children.indexOf(scenery.ground) + 1);
  }

  attachSafariGround(ground: PIXI.Container): void {
    this.addChildAt(ground, this.getChildIndex(this.gridLines));
  }

  setGridSize(
    width: number,
    height: number,
    parcel: ParkParcelBounds | null = null,
    islandParcelIds: readonly string[] = [],
  ): void {
    const key = JSON.stringify([width, height, parcel, islandParcelIds]);
    if (this.landKey === key) return;
    this.landKey = key;
    this.gridWidth = width;
    this.gridHeight = height;
    this.earlyParcel = parcel;
    this.islandParcelIds = islandParcelIds;
    this.drawGridGround();
  }

  highlightArea(
    position: { x: number; y: number },
    width: number,
    height: number,
    valid: boolean,
  ): void {
    this.highlight.clear();
    const edgeColor = valid ? 0xffdda1 : 0xffb9aa;

    const left = position.x - 0.5;
    const top = position.y - 0.5;
    const right = left + width;
    const bottom = top + height;
    const perimeter = [
      gridToScreen(left, top),
      gridToScreen(right, top),
      gridToScreen(right, bottom),
      gridToScreen(left, bottom),
    ].flatMap(({ x, y }) => [x, y]);
    this.highlight
      .poly(perimeter)
      .fill({ color: valid ? 0xffdf96 : 0xf06355, alpha: 0.12 })
      .stroke({ color: edgeColor, width: 2.5 });
  }

  highlightTiles(tiles: readonly { x: number; y: number }[], valid: boolean): void {
    this.highlight.clear();
    const halfWidth = ISO_CONFIG.TILE_WIDTH / 2;
    const halfHeight = ISO_CONFIG.TILE_HEIGHT / 2;
    for (const tile of tiles) {
      const { x, y } = gridToScreen(tile.x, tile.y);
      this.highlight.poly([
        x,
        y - halfHeight,
        x + halfWidth,
        y,
        x,
        y + halfHeight,
        x - halfWidth,
        y,
      ]);
      this.highlight
        .fill({ color: valid ? 0xffdf96 : 0xf06355, alpha: 0.12 })
        .stroke({ color: valid ? 0xffdda1 : 0xffb9aa, width: 2.5 });
    }
  }

  previewParcel(area: ParkParcelBounds | null): void {
    this.parcelHighlight.clear();
    if (!area) return;
    const left = area.x - 0.5;
    const top = area.y - 0.5;
    const right = left + area.width;
    const bottom = top + area.height;
    this.parcelHighlight
      .poly(
        [
          gridToScreen(left, top),
          gridToScreen(right, top),
          gridToScreen(right, bottom),
          gridToScreen(left, bottom),
        ].flatMap(({ x, y }) => [x, y]),
      )
      .fill({ color: 0xffd37a, alpha: 0.3 })
      .stroke({ color: 0xffdc83, width: 5 });
  }

  previewIslandParcels(
    parcels: ReadonlyArray<{ bounds: ParkParcelBounds; available: boolean; selected: boolean }>,
  ): void {
    this.islandParcelHighlight.clear();
    for (const {
      bounds: { x, y, width, height },
      available,
      selected,
    } of parcels) {
      const left = x - 0.5;
      const top = y - 0.5;
      const right = left + width;
      const bottom = top + height;
      const color = selected ? 0xffe095 : available ? 0xd3b478 : 0xd2dcc1;
      this.islandParcelHighlight
        .poly(
          [
            gridToScreen(left, top),
            gridToScreen(right, top),
            gridToScreen(right, bottom),
            gridToScreen(left, bottom),
          ].flatMap((point) => [point.x, point.y]),
        )
        .fill({
          color: selected ? 0xffbf39 : color,
          alpha: selected ? 0.48 : available ? 0.1 : 0.02,
        })
        .stroke({
          color,
          alpha: selected ? 1 : available ? 0.74 : 0.32,
          width: selected ? 22 : available ? 8 : 5,
        });
    }
  }

  highlightTile(position: { x: number; y: number } | null): void {
    this.highlight.clear();
    if (!position) return;
    const point = gridToScreen(position.x, position.y);
    const hw = ISO_CONFIG.TILE_WIDTH / 2;
    const hh = ISO_CONFIG.TILE_HEIGHT / 2;
    this.highlight.poly([
      point.x,
      point.y - hh,
      point.x + hw,
      point.y,
      point.x,
      point.y + hh,
      point.x - hw,
      point.y,
    ]);
    this.highlight.fill({ color: 0xffeb9a, alpha: 0.65 }).stroke({ color: 0xffffff, width: 3 });
  }

  /**
   * 엔티티 추가 (공룡, 건물 등)
   */
  addEntity(entity: PIXI.Container, gridX: number, gridY: number): void {
    const { x, y } = gridToScreen(gridX, gridY);
    entity.position.set(x, y);
    this.entities.addChild(entity);

    // Z-인덱스 정렬 (아래쪽이 위에 렌더링)
    this.sortEntities();
  }

  setEntityDepthFloor(entity: PIXI.Container, depth?: number): void {
    if (depth === undefined) this.entityDepthFloors.delete(entity);
    else this.entityDepthFloors.set(entity, depth);
  }

  /**
   * 엔티티 Z-정렬 (public으로 변경하여 GameEngine에서 호출 가능)
   */
  sortEntities(): void {
    const depth = (entity: PIXI.Container) =>
      Math.max(entity.y, this.entityDepthFloors.get(entity) ?? -Infinity);
    this.entities.children.sort((a, b) => a.zIndex - b.zIndex || depth(a) - depth(b));
  }

  /**
   * 그리드 크기 getter
   */
  getGridSize(): { width: number; height: number; minX?: number; minY?: number } {
    return { width: this.gridWidth, height: this.gridHeight };
  }
}
