import * as PIXI from 'pixi.js';
import type { ModelTarget, ParkModels3D } from './ParkModels3D';
import {
  IsometricGrid,
  ISO_CONFIG,
  gridToScreen,
  screenToGrid,
  screenToGridPoint,
} from './IsometricGrid';
import { parkEnvironmentTexturePaths, ParkScenery } from './ParkScenery';
import { shuttleTexturePaths } from './ParkShuttles';
import { harborTexturePaths } from './ParkHarbor';
import { ParkSafariScenery } from './ParkSafariScenery';
import { createDinosaurShadow } from './DinosaurShadow';
import { getParkEntranceFrame } from './ParkExterior';
import { bayHome } from './ClaySpace';
import { getIslandScreenBounds, getStarterParkSceneBounds } from './IslandWorld';
import { placeEntranceGateArtwork } from './EntranceGateArtwork';
import { createHabitatScenery, isHabitatWithScenery } from './HabitatScenery';
import { safariBarrierGeometry } from './SafariBarrierVisual';
import { buildingFootprint } from '../logic/placement';
import {
  buildingArtwork,
  buildingRasterArtwork,
  dinosaurRasterArtwork,
  entranceGateThumbnail,
  isParkEntrance,
  fallbackBuildingArtwork,
  fallbackDinosaurArtwork,
  getBuildingArtworkSpan,
  getBuildingGroundAnchor,
  getBuildingRasterArtwork,
  getCompletedBuildingArtworkLevel,
  HABITAT_FENCE_UPGRADE_LEVEL,
  hasHabitatFenceUpgrade,
  hybridArtworkUrl,
  parkTexturePaths,
  parasaurolophusArtwork,
  safariGatePylonArtwork,
  starterHabitatTexturePaths,
  type BuildingRaster,
} from '../parkArtwork';
import {
  findParasaurolophusWalk,
  sampleParasaurolophusWalk,
  type ParasaurolophusWalkRoute,
} from '../logic/parasaurolophusWalk';
import { getBuildingById, getDinosaurById, getParkEntranceLanes } from '@dino-park/game-data';
import {
  BuildingCategory,
  getBoundaryCornerCutShape,
  getParkLandBounds,
  INITIAL_GRID_SIZE,
  PARK_ADMISSION,
  resolveParkIslandLayout,
} from '@dino-park/shared';
import type {
  BoundaryCornerCut,
  BoundaryTile,
  BuildingResponse,
  DinosaurResponse,
  HabitatEnrichmentPlacement,
  ParkEntranceSide,
  ParkHabitatViewing,
  ParkIslandLayout,
  ParkOperationsResponse,
  ParkSafariResponse,
  ParkParcelBounds,
} from '@dino-park/shared';
import { formatFacilityCountdown } from '@/utils/facilityCountdown';
import { habitatEnrichmentArtwork } from '../habitatEnrichmentArtwork';

// 이벤트 타입
export interface GameEngineEvents {
  'tile:click': { gridX: number; gridY: number };
  'placement:move': { gridX: number; gridY: number };
  'entity:click': { type: 'dinosaur' | 'building'; id: string };
  'camera:move': { x: number; y: number };
  'camera:zoom': { zoom: number };
}

type RoadTile = { x: number; y: number };
type RoadInput = { paint?: (from: RoadTile, to: RoadTile) => void };
type RoadPreviewTile = { tile: RoadTile; state: 'add' | 'remove' | 'blocked' | 'cursor' };
type ImprovedExhibit = { id: string; localViewing: ParkHabitatViewing };
const viewingBench = '/assets/buildings/amenity-bench.webp';
const coveredViewing = '/assets/buildings/viewing-platform-lv5.webp';
type ScreenPoint = { x: number; y: number };
type TouchViewport = { center: ScreenPoint; distance: number };

type EventCallback<T> = (data: T) => void;

type ParasaurolophusMotion = {
  id: string;
  entity: PIXI.Container;
  sprite: PIXI.Sprite;
  route: ParasaurolophusWalkRoute;
  elapsedMs: number;
};

type BuildingCountdown = {
  completesAt: number;
  badge: PIXI.Container;
  plate: PIXI.Graphics;
  text: PIXI.Text;
  width: number;
};

function setBuildingArtworkMirrored(artwork: PIXI.Container, isMirrored: boolean): void {
  artwork.scale.x = Math.abs(artwork.scale.x) * (isMirrored ? -1 : 1);
}

const PARK_MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;

/**
 * PixiJS 게임 엔진 코어
 */
export class GameEngine {
  private app: PIXI.Application | null = null;
  private container: HTMLElement | null = null;

  // 게임 상태
  private isInitialized = false;
  private initializationId = 0;
  private isPaused = false;

  // 레이어
  private worldContainer: PIXI.Container | null = null;
  private grid: IsometricGrid | null = null;
  private uiContainer: PIXI.Container | null = null;
  private scenery: ParkScenery | null = null;
  private safariScenery: ParkSafariScenery | null = null;
  private placementPreview: PIXI.Container | null = null;
  private placementTile: { x: number; y: number } | null = null;
  private movingBuildingId: string | null = null;
  private placementDragOffset: { x: number; y: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private hasPresentedPark = false;
  private parkIsOpen = false;
  private parkEntranceLevel = 1;

  // 카메라
  private cameraX = 0;
  private cameraY = 0;
  private cameraZoom = 1;
  private cameraFit: 'home' | 'park' | 'island' | null = 'home';
  private activePointerId: number | null = null;
  private touchPointers = new Map<number, ScreenPoint>();
  private navigatingWithTouches = false;
  private didDrag = false;
  private pointerStart = { x: 0, y: 0 };
  private tappedEntity: GameEngineEvents['entity:click'] | null = null;
  private isPlacing = false;
  private fencePicker?: (point: { x: number; y: number }) => void;
  private roadEditor?: RoadInput;
  private roadStrokeEnd?: RoadTile;
  private roadPreview?: PIXI.Graphics;
  private parkTextures: Record<string, PIXI.Texture> = {};
  private buildingTextureRequests = new Map<string, Promise<PIXI.Texture | null>>();
  private lastPointerPosition = { x: 0, y: 0 };

  // 엔티티 맵
  private dinosaurs: Map<string, PIXI.Container> = new Map();
  private buildings: Map<string, PIXI.Container> = new Map();
  private habitatFences = new Map<string, PIXI.Graphics>();
  private habitatCuts: NonNullable<NonNullable<ParkOperationsResponse['fenceLayout']>['habitats']> =
    {};
  private habitatFenceEdits = new Map<string, string>();
  private improvedExhibits: ImprovedExhibit[] = [];
  private viewingInstallations: PIXI.Sprite[] = [];
  private viewingSceneKey = '';
  private environments: NonNullable<ParkOperationsResponse['habitatEnrichments']> = [];
  private readonly environmentOwner = new WeakMap<PIXI.Sprite, string>();
  private habitatEnrichmentDraft?: {
    habitatId: string;
    props: readonly HabitatEnrichmentPlacement[];
  };
  private environmentSprites: PIXI.Sprite[] = [];
  private environmentSceneKey = '';
  private parkViewSize: ReturnType<typeof getParkLandBounds> | null = null;
  private earlyParcel: ParkParcelBounds | null = null;
  private islandParcelIds: readonly string[] = [];
  private islandLayout: ParkIslandLayout = 'legacy';
  private boundaryPreview?: PIXI.Graphics;
  private buildingTimers = new Map<string, BuildingCountdown>();
  private lastTimerSecond = 0;
  private visibleDinosaurs: DinosaurResponse[] = [];
  private parkBuildings: BuildingResponse[] = [];
  private parasaurolophusMotion: ParasaurolophusMotion | null = null;
  private models?: ParkModels3D;
  private modelRequest?: AbortController;
  private modelFailure?: () => void;

  // 이벤트 리스너
  private eventListeners: Map<string, Set<EventCallback<unknown>>> = new Map();

  constructor() {
    // 생성자
  }

  /**
   * 게임 엔진 초기화
   */
  async initialize(container: HTMLElement, gridSize = 20): Promise<void> {
    if (this.isInitialized) {
      console.warn('GameEngine already initialized');
      return;
    }

    // Keep pending applications local: cleanup/remount can happen while Pixi initializes.
    const initializationId = ++this.initializationId;
    const app = new PIXI.Application();

    let textures: Record<string, PIXI.Texture>;
    try {
      await app.init({
        width: container.clientWidth,
        height: container.clientHeight,
        backgroundColor: 0x000000,
        backgroundAlpha: 0,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
        antialias: true,
      });
      const pavilionArt = [entranceGateThumbnail(true), entranceGateThumbnail()];
      const [baseTextures, paraWalkTextures, ...rasterTextures] = await Promise.all([
        PIXI.Assets.load(
          parkTexturePaths.map((path) =>
            pavilionArt.includes(path) ? { src: path, data: { autoGenerateMipmaps: true } } : path,
          ),
        ),
        PIXI.Assets.load(parasaurolophusArtwork.walk).catch(() => ({})),
        ...[...dinosaurRasterArtwork.values()].map((artwork) =>
          PIXI.Assets.load([artwork.path]).catch(() => ({})),
        ),
        ...starterHabitatTexturePaths.map((path) => PIXI.Assets.load([path]).catch(() => ({}))),
        ...parkEnvironmentTexturePaths.map((path) => PIXI.Assets.load([path]).catch(() => ({}))),
        ...shuttleTexturePaths.map((path) => PIXI.Assets.load([path]).catch(() => ({}))),
        ...harborTexturePaths.map((path) => PIXI.Assets.load([path]).catch(() => ({}))),
        PIXI.Assets.load([safariGatePylonArtwork.path]).catch(() => ({})),
        PIXI.Assets.load([viewingBench]).catch(() => ({})),
        PIXI.Assets.load([habitatEnrichmentArtwork.pond.path]).catch(() => ({})),
      ]);
      textures = Object.assign({}, baseTextures, paraWalkTextures, ...rasterTextures);
    } catch (error) {
      if (app.renderer) {
        app.destroy(true, { children: true });
      } else {
        app.stage.destroy({ children: true });
      }
      throw error;
    }

    // Pixi must finish initializing before it can safely be destroyed.
    if (initializationId !== this.initializationId) {
      app.destroy(true, { children: true });
      return;
    }

    this.parkTextures = textures;
    this.app = app;
    this.container = container;

    // DOM에 캔버스 추가
    container.appendChild(app.canvas);

    // 레이어 구조 생성
    this.worldContainer = new PIXI.Container();
    this.uiContainer = new PIXI.Container();

    this.app.stage.addChild(this.worldContainer);
    this.app.stage.addChild(this.uiContainer);

    // 아이소메트릭 그리드 생성
    this.grid = new IsometricGrid(gridSize, gridSize);
    this.worldContainer.addChild(this.grid);
    this.scenery = new ParkScenery(this.parkTextures);
    this.grid.attachScenery(this.scenery);

    this.fitParkHome();

    // 입력 핸들러 설정
    this.setupInputHandlers();

    // 리사이즈 핸들러
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(container);
    }

    // 게임 루프 시작
    this.app.ticker.add(this.update);

    this.isInitialized = true;
  }

  /**
   * 게임 엔진 정리
   */
  destroy(): void {
    this.disable3D();
    // Invalidate pending initialization even before there is an active renderer.
    this.initializationId++;

    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.app?.canvas.removeEventListener('wheel', this.onWheel);
    this.app?.canvas.removeEventListener('click', this.onCanvasClick);

    // 엔티티 정리
    this.dinosaurs.clear();
    this.buildings.clear();
    this.buildingTextureRequests.clear();
    this.habitatFences.clear();
    this.habitatFenceEdits.clear();
    this.improvedExhibits = [];
    this.viewingInstallations = [];
    this.viewingSceneKey = '';
    this.environments = [];
    this.habitatEnrichmentDraft = undefined;
    this.environmentSprites = [];
    this.environmentSceneKey = '';
    this.habitatCuts = {};
    this.boundaryPreview = undefined;
    this.fencePicker = undefined;
    this.roadEditor = undefined;
    this.roadStrokeEnd = undefined;
    this.roadPreview = undefined;
    this.buildingTimers.clear();
    this.lastTimerSecond = 0;
    this.visibleDinosaurs = [];
    this.parkBuildings = [];
    this.parasaurolophusMotion = null;

    // 이벤트 리스너 정리
    this.eventListeners.clear();

    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }

    this.worldContainer = null;
    this.grid = null;
    this.uiContainer = null;
    this.scenery = null;
    this.safariScenery = null;
    this.placementPreview = null;
    this.placementTile = null;
    this.movingBuildingId = null;
    this.hasPresentedPark = false;
    this.parkViewSize = null;
    this.earlyParcel = null;
    this.islandParcelIds = [];
    this.islandLayout = 'legacy';
    this.parkIsOpen = false;
    this.parkEntranceLevel = 1;
    this.container = null;

    this.isInitialized = false;
    this.activePointerId = null;
    this.touchPointers.clear();
    this.navigatingWithTouches = false;
    this.placementDragOffset = null;
    this.tappedEntity = null;
    this.isPlacing = false;
  }

  /**
   * 입력 핸들러 설정
   */
  private setupInputHandlers(): void {
    if (!this.app || !this.worldContainer) return;

    // 스테이지를 인터랙티브로 설정
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    // 포인터 이벤트
    this.app.stage.on('pointerdown', this.onPointerDown);
    this.app.stage.on('pointerup', this.onPointerUp);
    this.app.stage.on('pointerupoutside', this.onPointerCancel);
    this.app.stage.on('pointercancel', this.onPointerCancel);
    this.app.stage.on('pointermove', this.onPointerMove);

    // 휠 이벤트 (줌)
    this.app.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.app.canvas.addEventListener('click', this.onCanvasClick);
  }

  /**
   * 포인터 다운
   */
  private onPointerDown = (event: PIXI.FederatedPointerEvent): void => {
    if (event.button !== 0) return;
    const point = { x: event.globalX, y: event.globalY };
    if (
      event.pointerType === 'touch' &&
      (this.activePointerId === null || this.touchPointers.size > 0)
    ) {
      this.touchPointers.set(event.pointerId, point);
      if (this.touchPointers.size > 1) {
        this.navigatingWithTouches = true;
        this.didDrag = true;
        this.tappedEntity = null;
        this.placementDragOffset = null;
        this.roadStrokeEnd = undefined;
        return;
      }
    }
    if (this.activePointerId !== null) return;
    this.activePointerId = event.pointerId;
    this.tappedEntity = null;
    this.didDrag = false;
    this.pointerStart = point;
    this.lastPointerPosition = point;
    if (this.roadEditor?.paint) {
      // Touch paint starts only after a tap or drag is distinguishable from a pinch.
      if (event.pointerType !== 'touch') this.paintRoad(point.x, point.y);
      return;
    }
    if (
      this.movingBuildingId &&
      this.placementTile &&
      this.placementPreview?.getBounds().containsPoint(event.globalX, event.globalY)
    ) {
      const pointer = this.toWorldPoint(event.globalX, event.globalY);
      const origin = gridToScreen(this.placementTile.x, this.placementTile.y);
      if (pointer) {
        this.placementDragOffset = { x: origin.x - pointer.x, y: origin.y - pointer.y };
      }
    }
  };

  /**
   * 포인터 업
   */
  private onPointerUp = (event: PIXI.FederatedPointerEvent): void => {
    if (this.navigatingWithTouches && this.touchPointers.has(event.pointerId)) {
      this.onPointerCancel(event);
      return;
    }
    if (event.pointerId !== this.activePointerId) return;
    if (this.roadEditor?.paint) {
      this.paintRoad(event.globalX, event.globalY);
    } else if (this.didDrag && this.placementDragOffset) {
      this.dragPlacement(event.globalX, event.globalY);
    } else if (!this.didDrag && !this.movingBuildingId) {
      this.handleClick(event.globalX, event.globalY);
    }
    this.onPointerCancel(event);
  };

  private onPointerCancel = (event: PIXI.FederatedPointerEvent): void => {
    if (this.touchPointers.delete(event.pointerId) && this.navigatingWithTouches) {
      this.activePointerId = this.touchPointers.keys().next().value ?? null;
      this.navigatingWithTouches = this.activePointerId !== null;
      return;
    }
    if (event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.placementDragOffset = null;
    this.roadStrokeEnd = undefined;
  };

  /**
   * 포인터 이동
   */
  private onPointerMove = (event: PIXI.FederatedPointerEvent): void => {
    if (this.touchPointers.has(event.pointerId)) {
      const previous = this.navigatingWithTouches ? this.getTouchViewport() : undefined;
      this.touchPointers.set(event.pointerId, { x: event.globalX, y: event.globalY });
      if (previous) {
        this.moveTouchViewport(previous, this.getTouchViewport());
        return;
      }
    }
    if (event.pointerId !== this.activePointerId) return;
    if (Math.hypot(event.globalX - this.pointerStart.x, event.globalY - this.pointerStart.y) > 5) {
      this.didDrag = true;
    }
    if (this.roadEditor?.paint) {
      if (event.pointerType !== 'touch' || this.didDrag) {
        if (!this.roadStrokeEnd) this.paintRoad(this.pointerStart.x, this.pointerStart.y);
        this.paintRoad(event.globalX, event.globalY);
      }
      return;
    }
    if (!this.didDrag) return;
    if (this.placementDragOffset) {
      this.dragPlacement(event.globalX, event.globalY);
      return;
    }
    const dx = event.globalX - this.lastPointerPosition.x;
    const dy = event.globalY - this.lastPointerPosition.y;

    this.moveCamera(this.cameraX - dx / this.cameraZoom, this.cameraY - dy / this.cameraZoom);

    this.lastPointerPosition = { x: event.globalX, y: event.globalY };
  };

  private getTouchViewport(): TouchViewport {
    const [first, second] = this.touchPointers.values();
    if (!second) return { center: first, distance: 0 };
    return {
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      distance: Math.hypot(first.x - second.x, first.y - second.y),
    };
  }

  private moveTouchViewport(previous: TouchViewport, next: TouchViewport): void {
    if (!this.container) return;
    const anchor = this.toWorldPoint(previous.center.x, previous.center.y);
    if (!anchor) return;
    if (previous.distance > 0 && next.distance !== previous.distance) {
      this.setZoom((this.cameraZoom * next.distance) / previous.distance);
    }
    this.moveCamera(
      anchor.x + (this.container.clientWidth / 2 - next.center.x) / this.cameraZoom,
      anchor.y + (this.container.clientHeight / 2 - next.center.y) / this.cameraZoom,
    );
  }

  private recordEntityTap(
    event: PIXI.FederatedPointerEvent,
    entity: GameEngineEvents['entity:click'],
  ) {
    if (this.isPlacing || this.fencePicker || this.roadEditor || this.didDrag) return;
    event.stopPropagation();
    this.tappedEntity = entity;
  }

  private onCanvasClick = (event?: MouseEvent): void => {
    // Let the browser finish the canvas tap before mounting controls under the pointer.
    const entity =
      (event && !this.didDrag && !this.navigatingWithTouches
        ? this.models?.pick(event.offsetX, event.offsetY)
        : undefined) ?? this.tappedEntity;
    this.tappedEntity = null;
    if (!entity || this.isPlacing || this.fencePicker || this.roadEditor) return;
    const known = entity.type === 'building' ? this.buildings : this.dinosaurs;
    if (known.has(entity.id)) this.emit('entity:click', entity);
  };

  private dragPlacement(screenX: number, screenY: number): void {
    const point = this.toWorldPoint(screenX, screenY);
    const offset = this.placementDragOffset;
    if (!point || !offset) return;
    const tile = screenToGrid(point.x + offset.x, point.y + offset.y);
    if (tile.x === this.placementTile?.x && tile.y === this.placementTile.y) return;
    this.placementTile = tile;
    this.emit('placement:move', { gridX: tile.x, gridY: tile.y });
  }

  private paintRoad(screenX: number, screenY: number): void {
    const point = this.toWorldPoint(screenX, screenY);
    if (!point || !this.roadEditor?.paint) return;
    const tile = screenToGrid(point.x, point.y);
    const last = this.roadStrokeEnd;
    if (last?.x === tile.x && last.y === tile.y) return;
    this.roadStrokeEnd = tile;
    this.roadEditor.paint(last ?? tile, tile);
  }

  /**
   * 휠 (줌)
   */
  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();

    const zoomDelta = event.deltaY > 0 ? 0.9 : 1.1;
    this.setZoom(this.cameraZoom * zoomDelta);
  };

  /**
   * 클릭 핸들링
   */
  private handleClick(screenX: number, screenY: number): void {
    if (this.roadEditor) return;
    const point = this.toWorldPoint(screenX, screenY);
    if (!point) return;
    if (this.fencePicker) {
      this.fencePicker(point);
      return;
    }
    const { x: gridX, y: gridY } = screenToGrid(point.x, point.y);
    this.emit('tile:click', { gridX, gridY });
  }

  private toWorldPoint(screenX: number, screenY: number): { x: number; y: number } | null {
    if (!this.worldContainer) return null;
    return {
      x: (screenX - this.worldContainer.x) / this.cameraZoom,
      y: (screenY - this.worldContainer.y) / this.cameraZoom,
    };
  }

  /**
   * 리사이즈 핸들러
   */
  private handleResize = (): void => {
    if (!this.app || !this.container) return;

    const { clientWidth, clientHeight } = this.container;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.app.renderer.resize(clientWidth, clientHeight);
    if (this.cameraFit === 'island') this.fitIsland();
    else if (this.cameraFit === 'home') this.fitParkHome();
    else if (this.hasPresentedPark && this.cameraFit === 'park') this.fitPark();
    else this.updateCamera();
  };

  /**
   * 게임 루프 업데이트
   */
  private update = (ticker: PIXI.Ticker): void => {
    if (this.isPaused) return;
    this.syncBuildingCountdowns();

    // 엔티티 정렬 (z-index)
    this.animateParasaurolophus(ticker.deltaMS);
    if (this.models) {
      const motion = this.parasaurolophusMotion;
      const walking =
        motion && motion.sprite.texture !== this.parkTextures[parasaurolophusArtwork.idle];
      try {
        this.models.draw(this.getCameraState(), ticker.deltaMS, walking ? motion.id : undefined);
      } catch (error) {
        console.warn('Clay park interrupted', error);
        this.modelFailure?.();
      }
    }
    this.grid?.sortEntities();
    this.scenery?.update(ticker.deltaMS);
  };

  async enable3D(onFailure: () => void): Promise<boolean> {
    if (!this.container || !this.isInitialized || !this.scenery) return false;
    this.disable3D();
    const request = new AbortController();
    this.modelRequest = request;
    const fail = () => {
      if (request.signal.aborted) return;
      this.disable3D();
      if (this.cameraFit === 'home') this.fitParkHome();
      onFailure();
    };
    this.modelFailure = fail;
    try {
      const { loadParkModels } = await import('./ParkModels3D');
      if (request.signal.aborted) return false;
      const scene = await loadParkModels(this.container, request.signal, fail, this.scenery);
      if (request.signal.aborted) {
        scene.dispose();
        return false;
      }
      this.models = scene;
      if (this.cameraFit === 'home') this.fitParkHome();
      this.syncModels();
      scene.draw(this.getCameraState(), 0);
      return true;
    } catch (error) {
      if (!request.signal.aborted) console.warn('Clay park unavailable', error);
      fail();
      return false;
    }
  }

  disable3D(): void {
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    this.modelFailure = undefined;
    this.models?.dispose();
    this.models = undefined;
  }

  set3DEditing(editing: boolean): void {
    this.models?.setEditing(editing);
  }

  private syncModels(): void {
    if (!this.models) return;
    const targets: ModelTarget[] = [];
    for (const building of this.parkBuildings) {
      const { id, typeId, isMirrored: mirrored } = building;
      const entity = this.buildings.get(id);
      if (!entity || building.status.toLowerCase() !== 'active') continue;
      // Leave upgraded, customized or occupied mixed habitats with their exact in-game art.
      if (isParkEntrance(typeId)) {
        const size = getBuildingById(typeId)!.size;
        const gate = this.gateFrame(
          building.positionX,
          building.positionY,
          size.width,
          size.height,
          building.entranceSide,
          Math.max(building.level, this.parkEntranceLevel),
        );
        if (gate?.lanes === 1) {
          const turn = { bottom: 0, right: 1, top: 2, left: -1 }[gate.side];
          targets.push({ id, entity, kind: 'gate', yaw: (turn * Math.PI) / 2 });
        }
      } else if (typeId === PARK_ADMISSION.platformTypeId && building.level === 1) {
        // Place the back of the lookout against the exhibit, whichever
        // edge it was built along. Keep the player's mirror setting.
        const adjacent = this.parkBuildings.find((b) => {
          if (!b.typeId.startsWith('habitat-')) return false;
          const size = getBuildingById(b.typeId)?.size;
          if (!size) return false;
          const dx = building.positionX - b.positionX,
            dy = building.positionY - b.positionY;
          return (
            ((dx === -1 || dx === size.width) && dy >= 0 && dy < size.height) ||
            ((dy === -1 || dy === size.height) && dx >= 0 && dx < size.width)
          );
        });
        let yaw = 0;
        if (adjacent) {
          const rectangle = getBuildingById(adjacent.typeId)!.size;
          if (building.positionX < adjacent.positionX) yaw = -Math.PI / 2;
          else if (building.positionX >= adjacent.positionX + rectangle.width) yaw = Math.PI / 2;
          else if (building.positionY < adjacent.positionY) yaw = Math.PI;
        }
        targets.push({ id, entity, kind: 'platform', yaw, mirrored });
      } else if (
        typeId === 'habitat-grassland' &&
        !this.habitatFenceEdits.has(id) &&
        building.level < HABITAT_FENCE_UPGRADE_LEVEL
      ) {
        const size = getBuildingById(typeId)!.size;
        const occupiedByOtherSpecies = this.visibleDinosaurs.some(
          (d) =>
            d.speciesId !== parasaurolophusArtwork.speciesId &&
            d.positionX >= building.positionX &&
            d.positionX < building.positionX + size.width &&
            d.positionY >= building.positionY &&
            d.positionY < building.positionY + size.height,
        );
        if (!occupiedByOtherSpecies) targets.push({ id, entity, kind: 'meadow', yaw: 0, mirrored });
      }
    }
    const meadows = targets.filter(({ kind }) => kind === 'meadow');
    const meadowSize = getBuildingById('habitat-grassland')!.size;
    for (const { id, speciesId, positionX, positionY } of this.visibleDinosaurs) {
      const entity = this.dinosaurs.get(id);
      if (!entity || speciesId !== parasaurolophusArtwork.speciesId) continue;
      const onTurf = meadows.some(({ entity: habitat }) => {
        const center = screenToGridPoint(habitat.x, habitat.y);
        return (
          Math.abs(center.x - positionX) < meadowSize.width / 2 &&
          Math.abs(center.y - positionY) < meadowSize.height / 2
        );
      });
      targets.push({ id, entity, kind: 'para', yaw: 0, elevation: onTurf ? 0.123 : 0 });
    }
    this.models.sync(targets);
  }

  /**
   * 카메라 이동
   */
  moveCamera(x: number, y: number): void {
    this.cameraFit = null;
    const { left, top, right, bottom } = getIslandScreenBounds(this.islandLayout);
    this.cameraX = Math.max(left, Math.min(right, x));
    this.cameraY = Math.max(top, Math.min(bottom, y));
    this.updateCamera();
    this.emit('camera:move', { x: this.cameraX, y: this.cameraY });
  }

  /**
   * 카메라 중앙으로 이동
   */
  centerCamera(): void {
    if (!this.grid || !this.container) return;

    const { width, height, minX = 0, minY = 0 } = this.parkViewSize ?? this.grid.getGridSize();
    const centerGrid = gridToScreen((minX + width) / 2, (minY + height) / 2);

    this.moveCamera(centerGrid.x, centerGrid.y);
  }

  /**
   * 줌 설정
   */
  setZoom(zoom: number): void {
    this.cameraFit = null;
    const minZoom = this.isPlacing
      ? PARK_MIN_ZOOM
      : Math.min(PARK_MIN_ZOOM, this.getIslandFitZoom());
    this.cameraZoom = Math.max(minZoom, Math.min(MAX_ZOOM, zoom));
    this.updateCamera();
    this.emit('camera:zoom', { zoom: this.cameraZoom });
  }

  /**
   * 카메라 업데이트
   */
  private updateCamera(): void {
    if (!this.worldContainer || !this.container) return;

    const centerX = this.container.clientWidth / 2;
    const centerY = this.container.clientHeight / 2;

    this.worldContainer.x = centerX - this.cameraX * this.cameraZoom;
    this.worldContainer.y = centerY - this.cameraY * this.cameraZoom;
    this.worldContainer.scale.set(this.cameraZoom);
  }

  setPlacementMode(active: boolean, movingBuildingId: string | null = null): void {
    if (active && !this.isPlacing && this.parasaurolophusMotion)
      this.resetParasaurolophus(this.parasaurolophusMotion);
    if (active && !this.isPlacing) this.fitParkForEditing();
    this.isPlacing = active;
    if (this.movingBuildingId !== movingBuildingId) {
      if (this.movingBuildingId) this.setBuildingVisibility(this.movingBuildingId, true);
      if (movingBuildingId) this.setBuildingVisibility(movingBuildingId, false);
      this.movingBuildingId = movingBuildingId;
      this.placementDragOffset = null;
      this.activePointerId = null;
    }
    if (!active) {
      this.grid?.highlightTile(null);
      this.clearEntrancePreview();
      this.placementPreview?.destroy({ children: true });
      this.placementPreview = null;
      this.placementTile = null;
    }
  }

  highlightTile(x: number, y: number): void {
    this.grid?.highlightTile({ x, y });
  }

  setShowGrid(show: boolean): void {
    this.grid?.setShowGrid(show);
  }

  setShuttleFocus(exhibitId: string | null): void {
    this.scenery?.setShuttleFocus(exhibitId);
  }

  syncSafari(safari: ParkSafariResponse): void {
    if (!this.grid) return;
    if (!this.safariScenery) {
      this.safariScenery = new ParkSafariScenery(this.parkTextures);
      this.grid.attachSafariGround(this.safariScenery.ground);
    }
    this.safariScenery.sync(this.grid, safari);
  }

  syncPark(width: number, height: number, operations: ParkOperationsResponse): void {
    if (!this.isInitialized || !this.grid) return;
    const previousSize = this.parkViewSize ?? this.grid.getGridSize();
    const previousLayout = this.islandLayout;
    this.islandLayout =
      operations.islandLayout ?? resolveParkIslandLayout(width, height, operations.earlyParcel);
    this.islandParcelIds = operations.islandParcelIds ?? [];
    this.parkViewSize = getParkLandBounds(
      width,
      height,
      operations.earlyParcel,
      this.islandParcelIds,
    );
    this.earlyParcel =
      operations.earlyParcel &&
      (operations.earlyParcel.x + operations.earlyParcel.width > width ||
        operations.earlyParcel.y + operations.earlyParcel.height > height)
        ? (operations.earlyParcel ?? null)
        : null;
    this.grid.setGridSize(width, height, this.earlyParcel, this.islandParcelIds);
    const parkResized =
      previousSize.width !== this.parkViewSize.width ||
      previousSize.height !== this.parkViewSize.height ||
      previousSize.minX !== this.parkViewSize.minX ||
      previousSize.minY !== this.parkViewSize.minY;
    if (parkResized) this.refreshParasaurolophusWalk();
    this.parkIsOpen = operations.isOpen;
    const entrance = operations.entrance;
    if (entrance) {
      this.parkEntranceLevel = entrance.level ?? this.parkEntranceLevel;
      const gate = this.buildings.get(entrance.id);
      if (gate) this.placeGate(gate, entrance.x, entrance.y, entrance.side, this.parkEntranceLevel);
    }
    this.scenery?.sync(width, height, operations, this.islandLayout);
    this.syncModels();
    this.improvedExhibits = (operations.admission?.exhibits ?? []).flatMap(
      ({ id, localViewing }) => (localViewing ? [{ id, localViewing }] : []),
    );
    this.syncLocalViewing();
    const priorEnrichmentId = this.enrichmentHabitatId();
    this.environments =
      operations.habitatEnrichments ??
      (operations.habitatEnrichment ? [operations.habitatEnrichment] : []);
    const cuts = operations.fenceLayout?.habitats ?? {};
    if (
      JSON.stringify(cuts) !== JSON.stringify(this.habitatCuts) ||
      priorEnrichmentId !== this.enrichmentHabitatId()
    ) {
      this.habitatCuts = cuts;
      this.syncBuildings(this.parkBuildings);
    } else {
      this.syncHabitatEnrichment();
    }
    if (!this.hasPresentedPark || parkResized || previousLayout !== this.islandLayout) {
      this.hasPresentedPark = true;
      if (this.cameraFit === 'home') this.fitParkHome();
      else if (this.cameraFit === 'park') this.fitPark();
      else if (this.cameraFit === 'island' && previousLayout !== this.islandLayout)
        this.fitIsland();
    }
  }

  previewParcel(bounds: ParkParcelBounds | null): void {
    this.grid?.previewParcel(bounds);
  }

  previewIslandParcels(parcels: Parameters<IsometricGrid['previewIslandParcels']>[0]): void {
    this.grid?.previewIslandParcels(parcels);
  }

  setFencePicker(pick?: (point: { x: number; y: number }) => void): void {
    this.fencePicker = pick;
  }

  setRoadEditor(editor?: RoadInput): void {
    this.roadEditor = editor;
    this.roadStrokeEnd = undefined;
  }

  previewRoadEdit(
    tiles: readonly RoadPreviewTile[] = [],
    edges: readonly { from: RoadTile; to: RoadTile }[] = [],
  ): void {
    if (!this.grid) return;
    if (!tiles.length) {
      this.roadPreview?.destroy();
      this.roadPreview = undefined;
      return;
    }
    if (!this.roadPreview) {
      this.roadPreview = new PIXI.Graphics({ eventMode: 'none', label: 'road-edit-preview' });
      this.grid.addChild(this.roadPreview);
    }
    const preview = this.roadPreview;
    preview.clear();
    for (const { from, to } of edges) {
      const start = gridToScreen(from.x, from.y),
        end = gridToScreen(to.x, to.y);
      preview
        .moveTo(start.x, start.y)
        .lineTo(end.x, end.y)
        .stroke({ color: 0x805128, width: 21, alpha: 0.7, cap: 'round' });
      preview
        .moveTo(start.x, start.y)
        .lineTo(end.x, end.y)
        .stroke({ color: 0xffc455, width: 18, cap: 'round' });
    }
    const colors = { add: 0xffd896, remove: 0x574934, blocked: 0xf26654, cursor: 0xffedca };
    for (const { tile, state } of tiles) {
      const { x, y } = gridToScreen(tile.x, tile.y);
      const color = colors[state];
      preview.poly([x, y - 14, x + 29, y, x, y + 14, x - 29, y]);
      if (state !== 'cursor') preview.fill({ color, alpha: state === 'add' ? 0.58 : 0.38 });
      preview.stroke({ color, width: state === 'add' ? 1 : 2 });
    }
  }

  previewBoundary(cut?: BoundaryCornerCut, invalid = false, remove = false): void {
    this.boundaryPreview?.destroy();
    this.boundaryPreview = undefined;
    if (!this.grid || !cut) return;
    const { axis } = getBoundaryCornerCutShape(cut);
    const { left, right } = safariBarrierGeometry({ from: cut.tile, to: cut.tile, axis });
    const preview = new PIXI.Graphics({ eventMode: 'none', label: 'fence-direction-preview' });
    const color = invalid ? 0xf26951 : remove ? 0xf3efe0 : 0xffdb82;
    preview
      .moveTo(left.x, left.y)
      .lineTo(right.x, right.y)
      .stroke({ color: 0x3a2c1b, width: 7, cap: 'round' });
    preview
      .moveTo(left.x, left.y)
      .lineTo(right.x, right.y)
      .stroke({ color, width: 4, cap: 'round' });
    // Draw the selection above scenery and the edited fence.
    this.grid.addChild(preview);
    preview.zIndex = 10000;
    this.boundaryPreview = preview;
  }

  fitPark(): void {
    if (!this.grid || !this.container) return;
    const { width, height, minX = 0, minY = 0 } = this.parkViewSize ?? this.grid.getGridSize();
    const span = width - minX + height - minY;
    this.cameraZoom = Math.max(
      PARK_MIN_ZOOM,
      Math.min(
        1,
        (this.container.clientWidth - 32) / (span * 32),
        (this.container.clientHeight - 56) / (span * 16),
      ),
    );
    this.centerCamera();
    this.cameraFit = 'park';
    this.emit('camera:zoom', { zoom: this.cameraZoom });
  }

  fitParkForEditing(): void {
    if (!this.grid) return;
    const { width, height, minX = 0, minY = 0 } = this.parkViewSize ?? this.grid.getGridSize();
    const { x, y } = screenToGrid(this.cameraX, this.cameraY);
    if (this.cameraZoom < PARK_MIN_ZOOM || x < minX || x >= width || y < minY || y >= height) {
      this.fitPark();
    }
    this.cameraFit = null;
  }

  fitParkHome(): void {
    if (!this.grid || !this.container) return;
    const { width, height } = this.grid.getGridSize();
    if (width > INITIAL_GRID_SIZE || height > INITIAL_GRID_SIZE || this.islandParcelIds.length) {
      this.fitPark();
      return;
    }
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth === 0 || clientHeight === 0) return;
    if (this.models) {
      const home = bayHome(clientWidth, clientHeight);
      this.cameraZoom = home.zoom;
      this.moveCamera(home.x, home.y);
    } else {
      const { left, top, right, bottom } = getStarterParkSceneBounds(this.islandLayout);
      this.cameraZoom = Math.min(
        (clientWidth - Math.min(32, clientWidth / 4)) / (right - left),
        (clientHeight - Math.min(28, clientHeight / 4)) / (bottom - top),
      );
      this.moveCamera((left + right) / 2, (top + bottom) / 2);
    }
    this.cameraFit = 'home';
    this.emit('camera:zoom', { zoom: this.cameraZoom });
  }

  private getIslandFitZoom(): number {
    if (!this.container) return PARK_MIN_ZOOM;
    const { left, top, right, bottom } = getIslandScreenBounds(this.islandLayout);
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth === 0 || clientHeight === 0) return PARK_MIN_ZOOM;
    return Math.min(
      MAX_ZOOM,
      (clientWidth - Math.min(32, clientWidth / 4)) / (right - left),
      (clientHeight - Math.min(32, clientHeight / 4)) / (bottom - top),
    );
  }

  fitIsland(): void {
    if (!this.container || this.isPlacing) return;
    const { left, top, right, bottom } = getIslandScreenBounds(this.islandLayout);
    this.cameraZoom = this.getIslandFitZoom();
    this.moveCamera((left + right) / 2, (top + bottom) / 2);
    this.cameraFit = 'island';
    this.emit('camera:zoom', { zoom: this.cameraZoom });
  }

  focusTile(x: number, y: number): void {
    const point = gridToScreen(x, y);
    this.setZoom(1);
    this.moveCamera(point.x, point.y);
  }

  previewBuilding(
    typeId: string,
    position: { x: number; y: number },
    valid: boolean,
    side?: ParkEntranceSide | null,
    isMirrored = false,
  ): void {
    if (!this.grid || !this.isInitialized) return;
    const type = getBuildingById(typeId);
    const width = type?.size.width ?? 1,
      height = type?.size.height ?? 1;
    const isGate = isParkEntrance(typeId);
    const movingBuilding = this.movingBuildingId
      ? this.parkBuildings.find(({ id }) => id === this.movingBuildingId)
      : undefined;
    const expanded = movingBuilding?.habitatTiles?.length ? movingBuilding : undefined;
    if (expanded)
      this.grid.highlightTiles(
        buildingFootprint({ ...expanded, positionX: position.x, positionY: position.y }),
        valid,
      );
    else this.grid.highlightArea(position, width, height, valid);
    this.placementTile = position;
    const previewKey = expanded ? `${typeId}:${expanded.id}:${isMirrored}` : typeId;
    if (this.placementPreview?.label !== previewKey) {
      this.clearEntrancePreview();
      this.placementPreview?.destroy({ children: true });
      this.placementPreview = new PIXI.Container();
      this.placementPreview.label = previewKey;
      this.placementPreview.eventMode = 'none';
      const habitat = expanded
        ? createHabitatScenery(
            typeId,
            width,
            height,
            this.habitatCuts[expanded.id],
            getCompletedBuildingArtworkLevel(expanded),
            this.parkTextures,
            expanded.habitatTiles ?? [],
            isMirrored,
          )
        : this.fallbackHabitatScenery(typeId, width, height);
      if (habitat) {
        this.placementPreview.addChild(habitat.ground, habitat.front);
      } else this.placementPreview.addChild(isGate ? new PIXI.Container() : new PIXI.Sprite());
      this.grid.addEntity(this.placementPreview, position.x, position.y);
    }
    const artwork = this.placementPreview.children[0];
    const gateFrame = isGate
      ? this.gateFrame(position.x, position.y, width, height, side, this.parkEntranceLevel)
      : null;
    if (isGate) {
      const grid = this.grid.getGridSize();
      this.scenery?.previewEntrance(grid.width, grid.height, valid ? gateFrame : null);
      placeEntranceGateArtwork(
        artwork,
        gateFrame,
        getParkEntranceLanes(this.parkEntranceLevel),
        this.parkTextures,
        this.parkIsOpen,
      );
    } else if (artwork instanceof PIXI.Sprite) {
      const level = movingBuilding ? getCompletedBuildingArtworkLevel(movingBuilding) : 1;
      this.setBuildingArtwork(artwork, typeId, level);
    }
    if (!isGate && !expanded) {
      for (const piece of this.placementPreview.children) {
        setBuildingArtworkMirrored(piece, isMirrored);
      }
    }
    this.placementPreview.alpha = this.movingBuildingId ? 0.85 : 0.55;
    const point =
      gateFrame?.center ??
      gridToScreen(position.x + (width - 1) / 2, position.y + (height - 1) / 2);
    this.placementPreview.position.set(point.x, point.y);
    this.placementPreview.tint = valid ? 0xffffff : 0xff7777;
  }

  syncDinosaurs(dinosaurs: DinosaurResponse[]): void {
    if (!this.isInitialized || !this.grid) return;
    const visible = dinosaurs.filter((dinosaur) => dinosaur.isInPark);
    this.visibleDinosaurs = visible;
    const ids = new Set(visible.map((dinosaur) => dinosaur.id));
    for (const id of this.dinosaurs.keys()) {
      if (!ids.has(id)) this.removeDinosaur(id);
    }
    for (const dinosaur of visible) {
      const entity = this.addDinosaur(
        dinosaur.id,
        dinosaur.positionX,
        dinosaur.positionY,
        0x4caf50,
        dinosaur.nickname ||
          dinosaur.hybrid?.species.nameKo ||
          getDinosaurById(dinosaur.speciesId)?.nameKo ||
          dinosaur.speciesId,
        dinosaur.speciesId,
      );
      const art = dinosaur.hybrid?.artwork;
      if (art) this.loadExperimentalDinosaurArtwork(dinosaur.id, entity, art);
    }
    this.updateDinosaurDepth();
    this.refreshParasaurolophusWalk();
    this.syncModels();
  }

  syncBuildings(buildings: BuildingResponse[]): void {
    if (!this.isInitialized || !this.grid) return;
    this.parkBuildings = buildings;
    const ids = new Set(buildings.map((building) => building.id));
    for (const id of this.buildings.keys()) {
      if (!ids.has(id)) this.removeBuilding(id);
    }
    for (const building of buildings) {
      const cuts = this.habitatCuts[building.id] ?? [];
      const expansion = building.habitatTiles ?? [];
      const level = getCompletedBuildingArtworkLevel(building);
      const managed = this.environmentList().some((e) => e.habitatId === building.id);
      const design =
        cuts.length || expansion.length || managed
          ? JSON.stringify([cuts, expansion, level, building.isMirrored, managed])
          : undefined;
      if (design !== this.habitatFenceEdits.get(building.id)) {
        this.removeBuilding(building.id);
        if (design) this.habitatFenceEdits.set(building.id, design);
        else this.habitatFenceEdits.delete(building.id);
      }
      const sprite = this.addBuilding(
        building.id,
        building.positionX,
        building.positionY,
        building.typeId,
        building.entranceSide,
        cuts,
        level,
        expansion,
        building.isMirrored,
        managed,
      );
      const status = building.status.toLowerCase();
      const constructing = status === 'constructing';
      const upgrading = status === 'upgrading';
      const isPlatform = building.typeId === PARK_ADMISSION.platformTypeId;
      const artwork = sprite.children[0];
      const label = sprite.children[1] as PIXI.Text;
      artwork.alpha = constructing ? 0.5 : 1;
      label.alpha = artwork.alpha;
      const habitatFence = this.habitatFences.get(building.id);
      if (habitatFence) habitatFence.alpha = artwork.alpha;
      if (
        (isPlatform || hasHabitatFenceUpgrade(building.typeId)) &&
        artwork instanceof PIXI.Sprite
      ) {
        this.setBuildingArtwork(artwork, building.typeId, level);
      }
      if (!isParkEntrance(building.typeId)) {
        const isMirrored = !cuts.length && !expansion.length && (building.isMirrored ?? false);
        setBuildingArtworkMirrored(artwork, isMirrored);
        if (habitatFence) setBuildingArtworkMirrored(habitatFence, isMirrored);
      }
      const completesAt = building.completesAt ? Date.parse(building.completesAt) : NaN;
      const showCountdown = (constructing || upgrading) && Number.isFinite(completesAt);
      label.visible = !showCountdown;
      if (showCountdown) {
        const countdown = this.buildingTimers.get(building.id) ?? this.addBuildingCountdown(sprite);
        countdown.completesAt = completesAt;
        countdown.badge.y = Math.min(-25, -artwork.height * 0.65);
        this.buildingTimers.set(building.id, countdown);
      } else {
        this.buildingTimers.get(building.id)?.badge.destroy({ children: true });
        this.buildingTimers.delete(building.id);
        if (!isParkEntrance(building.typeId))
          label.y = this.buildingLabelY(building.typeId, artwork);
        const name = getBuildingById(building.typeId)?.nameKo ?? building.typeId;
        label.text = level > 1 ? `${name} Lv.${level}` : name;
      }
    }
    this.lastTimerSecond = 0;
    this.syncBuildingCountdowns();
    this.updateDinosaurDepth();
    this.refreshParasaurolophusWalk();
    this.syncModels();
    this.syncLocalViewing();
    this.syncHabitatEnrichment();
  }

  private syncLocalViewing(): void {
    const grid = this.grid;
    if (!grid) return;
    const sprites = this.improvedExhibits.flatMap(({ id, localViewing: { level, spots } }) => {
      const building = this.parkBuildings.find((item) => item.id === id);
      if (!building) return [];
      const footprint = buildingFootprint(building);
      return spots.flatMap((spot, index) => {
        const inside = footprint.find(
          (tile) => Math.abs(tile.x - spot.x) + Math.abs(tile.y - spot.y) === 1,
        );
        if (!inside) return [];
        return [
          {
            x: spot.x + (inside.x - spot.x) * 0.33,
            y: spot.y + (inside.y - spot.y) * 0.33,
            mirrored: inside.x < spot.x || inside.y > spot.y,
            covered: level > 1 && (level === 2 || index === 0),
          },
        ];
      });
    });
    const sceneKey = JSON.stringify(sprites);
    if (sceneKey === this.viewingSceneKey) return;
    this.viewingSceneKey = sceneKey;
    for (const sprite of this.viewingInstallations) sprite.destroy();
    this.viewingInstallations = sprites.flatMap(({ x, y, mirrored, covered }) => {
      const texture = this.parkTextures[covered ? coveredViewing : viewingBench];
      if (!texture) return [];
      const sprite = new PIXI.Sprite(texture);
      sprite.eventMode = 'none';
      sprite.label = 'habitat-local-viewing';
      sprite.anchor.set(0.5, 0.86);
      sprite.width = covered ? 36 : 24;
      sprite.height = (sprite.width * texture.height) / texture.width;
      if (mirrored) sprite.scale.x = -sprite.scale.x;
      grid.addEntity(sprite, x, y);
      return [sprite];
    });
  }

  previewHabitatEnrichment(
    habitatId?: string,
    props?: readonly HabitatEnrichmentPlacement[],
  ): void {
    const prior = this.enrichmentHabitatId();
    this.habitatEnrichmentDraft = habitatId && props ? { habitatId, props } : undefined;
    if (prior !== this.enrichmentHabitatId()) this.syncBuildings(this.parkBuildings);
    else this.syncHabitatEnrichment();
  }

  private environmentList() {
    const draft = this.habitatEnrichmentDraft;
    return draft
      ? [...this.environments.filter((e) => e.habitatId !== draft.habitatId), draft]
      : this.environments;
  }
  private enrichmentHabitatId() {
    return JSON.stringify(this.environmentList().map((e) => e.habitatId));
  }
  private syncHabitatEnrichment(): void {
    const grid = this.grid;
    if (!grid) return;
    const committed = this.environments.flatMap((e) => e.props);
    const rows = this.environmentList().map(({ habitatId, props }) => {
      const habitat = this.buildings.get(habitatId);
      const raisedDepth = habitat?.zIndex === 0 ? habitat.y + 0.005 : undefined;
      return { habitatId, props, raisedDepth };
    });
    const sceneKey = JSON.stringify([rows, this.habitatEnrichmentDraft ? committed : null]);
    if (sceneKey === this.environmentSceneKey) return;
    this.environmentSceneKey = sceneKey;
    for (const sprite of this.environmentSprites) sprite.destroy();
    this.environmentSprites = [];

    for (const { habitatId, props, raisedDepth } of rows)
      for (const placement of props) {
        const { kind, x, y } = placement;
        const artwork = habitatEnrichmentArtwork[kind];
        const texture = this.parkTextures[artwork.path];
        if (!texture) continue;
        const sprite = new PIXI.Sprite({ texture, eventMode: 'none' });
        sprite.label = `habitat-enrichment-${kind}`;
        sprite.anchor.set(0.5, artwork.anchorY);
        sprite.width = artwork.width;
        sprite.height = (artwork.width * texture.height) / texture.width;
        if (
          this.habitatEnrichmentDraft &&
          !committed.some((item) => item.kind === kind && item.x === x && item.y === y)
        )
          sprite.alpha = 0.78;
        grid.setEntityDepthFloor(sprite, raisedDepth);
        grid.addEntity(sprite, x, y);
        this.environmentOwner.set(sprite, habitatId);
        this.environmentSprites.push(sprite);
      }
    this.refreshParasaurolophusWalk();
  }

  private updateDinosaurDepth(): void {
    const grid = this.grid;
    if (!grid) return;
    const habitats = this.parkBuildings.flatMap((building) => {
      const type = getBuildingById(building.typeId);
      const entity = this.buildings.get(building.id);
      return type?.category === BuildingCategory.DINOSAUR && entity && entity.zIndex === 0
        ? [{ x: building.positionX, y: building.positionY, ...type.size, depth: entity.y }]
        : [];
    });
    for (const { id, positionX: x, positionY: y } of this.visibleDinosaurs) {
      const dinosaur = this.dinosaurs.get(id);
      if (!dinosaur) continue;
      const habitat = habitats.find(
        (area) => x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height,
      );
      // The baked ground must stay below its animals even when a rear tile sorts earlier.
      grid.setEntityDepthFloor(dinosaur, habitat ? habitat.depth + 0.01 : undefined);
    }
    grid.sortEntities();
  }

  private addBuildingCountdown(building: PIXI.Container): BuildingCountdown {
    const badge = new PIXI.Container({ eventMode: 'none' });
    const plate = new PIXI.Graphics();
    const text = new PIXI.Text({
      text: '',
      style: {
        fontFamily: 'sans-serif',
        fontSize: 25,
        fontWeight: '800',
        fill: 0xfff4dc,
      },
    });
    text.anchor.set(0.5);
    badge.addChild(plate, text);
    building.addChild(badge);
    return { completesAt: 0, badge, plate, text, width: 0 };
  }

  private syncBuildingCountdowns(): void {
    if (!this.buildingTimers.size) return;
    const now = Date.now();
    const second = Math.floor(now / 1000);
    if (this.lastTimerSecond === second) return;
    this.lastTimerSecond = second;
    for (const countdown of this.buildingTimers.values()) {
      countdown.text.text = formatFacilityCountdown(
        Math.max(0, Math.ceil((countdown.completesAt - now) / 1000)),
      );
      const width = Math.ceil(countdown.text.width) + 20;
      if (width === countdown.width) continue;
      countdown.width = width;
      countdown.plate
        .clear()
        .roundRect(-width / 2, -18, width, 36, 10)
        .fill({ color: 0x37361e, alpha: 0.83 });
    }
  }

  addDinosaur(
    id: string,
    gridX: number,
    gridY: number,
    color = 0x4caf50,
    name = '공룡',
    speciesId = 'parasaurolophus',
  ): PIXI.Container {
    const existing = this.dinosaurs.get(id);
    if (existing) {
      const { x, y } = gridToScreen(gridX, gridY);
      const motion = this.parasaurolophusMotion;
      if (motion?.id !== id || motion.route.home.x !== x || motion.route.home.y !== y)
        existing.position.set(x, y);
      return existing;
    }
    const dinosaur = new PIXI.Container();
    const artwork = dinosaurRasterArtwork.get(speciesId);
    const shadow = createDinosaurShadow(artwork?.width ?? 86);
    const texture = artwork && this.parkTextures[artwork.path];
    const sprite = new PIXI.Sprite(
      texture ?? this.parkTextures[fallbackDinosaurArtwork(speciesId)],
    );
    if (artwork && texture) {
      sprite.anchor.set(0.5, 228 / 256);
      sprite.width = artwork.width;
      sprite.height = (artwork.width * texture.height) / texture.width;
    } else {
      sprite.anchor.set(0.5, 0.94);
      sprite.width = 86;
      sprite.height = 78;
    }
    sprite.tint = color === 0x4caf50 ? 0xffffff : color;
    dinosaur.addChild(shadow, sprite, this.makeLabel(name, 18));
    dinosaur.eventMode = 'static';
    dinosaur.cursor = 'pointer';
    dinosaur.on('pointertap', (event: PIXI.FederatedPointerEvent) =>
      this.recordEntityTap(event, { type: 'dinosaur', id }),
    );
    this.grid?.addEntity(dinosaur, gridX, gridY);
    this.dinosaurs.set(id, dinosaur);
    return dinosaur;
  }

  private loadExperimentalDinosaurArtwork(
    id: string,
    entity: PIXI.Container,
    artwork: { idleUrl: string; width: number },
  ) {
    const sprite = entity.children[1] as PIXI.Sprite;
    const src = hybridArtworkUrl(artwork.idleUrl);
    if (sprite.label === src) return;
    sprite.label = src;
    void PIXI.Assets.load<PIXI.Texture>({ src, parser: 'texture' })
      .then((texture) => {
        if (!texture || this.dinosaurs.get(id) !== entity || sprite.label !== src) return;
        sprite.texture = texture;
        sprite.anchor.set(0.5, 228 / 256);
        sprite.width = artwork.width;
        sprite.height = (artwork.width * texture.height) / texture.width;
      })
      .catch(() => {
        if (this.dinosaurs.get(id) === entity && sprite.label === src) sprite.label = '';
      });
  }

  removeDinosaur(id: string): void {
    if (this.parasaurolophusMotion?.id === id) this.parasaurolophusMotion = null;
    this.dinosaurs.get(id)?.destroy({ children: true });
    this.dinosaurs.delete(id);
  }

  private refreshParasaurolophusWalk(): void {
    const current = this.parasaurolophusMotion;
    const grid = this.grid?.getGridSize();
    const candidate =
      this.visibleDinosaurs.find(({ id }) => id === current?.id) ??
      this.visibleDinosaurs.find(({ speciesId }) => speciesId === parasaurolophusArtwork.speciesId);
    const entity = candidate && this.dinosaurs.get(candidate.id);
    const canAnimate =
      !!this.parkTextures[parasaurolophusArtwork.idle] &&
      parasaurolophusArtwork.walk.every((path) => !!this.parkTextures[path]) &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const route =
      entity && candidate && grid && canAnimate
        ? findParasaurolophusWalk(
            candidate,
            this.parkBuildings,
            this.visibleDinosaurs,
            grid,
            this.habitatCuts,
            this.environmentList()
              .flatMap((e) => [...e.props])
              .filter(({ kind }) => kind !== 'tree'),
          )
        : null;

    if (
      current?.id === candidate?.id &&
      current &&
      route &&
      current.route.home.x === route.home.x &&
      current.route.home.y === route.home.y &&
      current.route.destination.x === route.destination.x
    )
      return;

    if (current) {
      const saved = this.visibleDinosaurs.find(({ id }) => id === current.id);
      const home = saved && gridToScreen(saved.positionX, saved.positionY);
      this.resetParasaurolophus(current, home);
    }

    this.parasaurolophusMotion =
      candidate && entity && route
        ? {
            id: candidate.id,
            entity,
            sprite: entity.children[1] as PIXI.Sprite,
            route,
            elapsedMs: 0,
          }
        : null;
  }

  private resetParasaurolophus(motion: ParasaurolophusMotion, home = motion.route.home): void {
    motion.elapsedMs = 0;
    motion.entity.position.set(home.x, home.y);
    motion.sprite.texture = this.parkTextures[parasaurolophusArtwork.idle];
    motion.sprite.scale.x = Math.abs(motion.sprite.scale.x);
  }

  private animateParasaurolophus(deltaMs: number): void {
    const motion = this.parasaurolophusMotion;
    if (!motion || this.isPlacing || !Number.isFinite(deltaMs)) return;
    motion.elapsedMs += Math.max(0, deltaMs);
    const pose = sampleParasaurolophusWalk(
      motion.route,
      motion.elapsedMs,
      parasaurolophusArtwork.walk.length,
    );
    motion.entity.position.set(pose.position.x, pose.position.y);
    const path =
      pose.frame === null ? parasaurolophusArtwork.idle : parasaurolophusArtwork.walk[pose.frame];
    const texture = this.parkTextures[path];
    if (motion.sprite.texture !== texture) motion.sprite.texture = texture;
    motion.sprite.scale.x = Math.abs(motion.sprite.scale.x) * (pose.facingRight ? 1 : -1);
  }

  addBuilding(
    id: string,
    gridX: number,
    gridY: number,
    typeId = 'habitat-grassland',
    entranceSide?: ParkEntranceSide | null,
    cuts: readonly BoundaryCornerCut[] = [],
    level = 1,
    expansion: readonly BoundaryTile[] = [],
    mirrored = false,
    managed = false,
  ): PIXI.Container {
    const type = getBuildingById(typeId);
    const width = type?.size.width ?? 1;
    const height = type?.size.height ?? 1;
    const centerX = gridX + (width - 1) / 2;
    const centerY = gridY + (height - 1) / 2;
    const existing = this.buildings.get(id);
    if (existing) {
      if (isParkEntrance(typeId)) {
        this.placeGate(
          existing,
          gridX,
          gridY,
          entranceSide,
          Math.max(level, this.parkEntranceLevel),
        );
        return existing;
      }
      const point = gridToScreen(centerX, centerY);
      existing.position.set(point.x, point.y);
      const habitatFence = this.habitatFences.get(id);
      if (habitatFence) habitatFence.position.set(point.x, point.y + habitatFence.pivot.y);
      return existing;
    }
    const building = new PIXI.Container();
    building.visible = id !== this.movingBuildingId;
    const habitat =
      cuts.length || expansion.length || managed
        ? createHabitatScenery(
            typeId,
            width,
            height,
            cuts,
            level,
            this.parkTextures,
            expansion,
            mirrored,
            managed,
          )
        : this.fallbackHabitatScenery(typeId, width, height);
    // Editable habitats already draw the front fence separately.
    building.zIndex = habitat ? -1 : 0;
    const artwork =
      habitat?.ground ?? (isParkEntrance(typeId) ? new PIXI.Container() : new PIXI.Sprite());
    const label = this.makeLabel(type?.nameKo ?? typeId, 0);
    if (artwork instanceof PIXI.Sprite && !isParkEntrance(typeId)) {
      this.setBuildingArtwork(artwork, typeId, 1, () => {
        const countdown = this.buildingTimers.get(id);
        if (countdown) countdown.badge.y = Math.min(-25, -artwork.height * 0.65);
        else label.y = this.buildingLabelY(typeId, artwork);
      });
    }
    label.y = this.buildingLabelY(typeId, artwork);
    building.addChild(artwork, label);
    building.eventMode = 'static';
    building.cursor = 'pointer';
    building.on('pointertap', (event: PIXI.FederatedPointerEvent) =>
      this.recordEntityTap(event, { type: 'building', id }),
    );
    this.grid?.addEntity(building, centerX, centerY);
    if (isParkEntrance(typeId))
      this.placeGate(building, gridX, gridY, entranceSide, Math.max(level, this.parkEntranceLevel));
    if (habitat) {
      // Sort the low front fence at its near edge, while the ground stays behind animals.
      const frontDepth = Math.max(
        ((width + height) * ISO_CONFIG.TILE_HEIGHT) / 4,
        ...expansion.map(
          ({ x, y }) =>
            gridToScreen(x - (width - 1) / 2, y - (height - 1) / 2).y + ISO_CONFIG.TILE_HEIGHT / 2,
        ),
      );
      habitat.front.pivot.y = frontDepth;
      habitat.front.visible = building.visible;
      this.grid?.addEntity(
        habitat.front,
        centerX - frontDepth / ISO_CONFIG.TILE_HEIGHT,
        centerY + frontDepth / ISO_CONFIG.TILE_HEIGHT,
      );
      this.habitatFences.set(id, habitat.front);
    }
    this.buildings.set(id, building);
    return building;
  }

  private setBuildingVisibility(id: string, visible: boolean): void {
    const building = this.buildings.get(id);
    if (building) building.visible = visible;
    const fence = this.habitatFences.get(id);
    if (fence) fence.visible = visible;
    for (const sprite of this.environmentSprites)
      if (this.environmentOwner.get(sprite) === id) sprite.visible = visible;
  }

  private setBuildingArtwork(
    sprite: PIXI.Sprite,
    typeId: string,
    completedLevel = 1,
    onReady?: () => void,
  ): void {
    const path = buildingArtwork(typeId, completedLevel, this.parkIsOpen);
    const texture = this.parkTextures[path];
    const size = getBuildingById(typeId)?.size ?? { width: 1, height: 1 };
    const width = getBuildingArtworkSpan(size) * ISO_CONFIG.TILE_WIDTH;
    const alignPlatform = typeId === PARK_ADMISSION.platformTypeId;
    const raster = getBuildingRasterArtwork(typeId, completedLevel);
    if (texture) {
      sprite.label = path;
      this.applyBuildingTexture(sprite, texture, width, raster, alignPlatform);
      return;
    }
    if (sprite.label === path) return;
    if (!sprite.label) {
      this.applyBuildingTexture(sprite, this.parkTextures[fallbackBuildingArtwork(typeId)], width);
    }
    sprite.label = path;

    const initializationId = this.initializationId;
    let request = this.buildingTextureRequests.get(path);
    if (!request) {
      request = PIXI.Assets.load([path])
        .then((textures) => textures[path] ?? null)
        .catch(() => null);
      this.buildingTextureRequests.set(path, request);
    }
    void request.then((loaded) => {
      if (!loaded || this.initializationId !== initializationId) return;
      this.parkTextures[path] = loaded;
      if (sprite.destroyed || sprite.label !== path) return;
      this.applyBuildingTexture(sprite, loaded, width, raster, alignPlatform);
      onReady?.();
    });
  }

  private applyBuildingTexture(
    sprite: PIXI.Sprite,
    texture: PIXI.Texture,
    width: number,
    raster?: BuildingRaster,
    alignPlatform = false,
  ): void {
    const mirrored = sprite.scale.x < 0;
    if (sprite.texture !== texture) sprite.texture = texture;
    sprite.width = width;
    if (alignPlatform || raster) {
      sprite.height = width * (texture.height / texture.width);
      sprite.anchor.set(0.5, getBuildingGroundAnchor(texture.width, texture.height, raster));
    } else {
      sprite.height = width * (128 / 192);
      sprite.anchor.set(0.5, 63 / 128);
    }
    setBuildingArtworkMirrored(sprite, mirrored);
  }

  private fallbackHabitatScenery(typeId: string, width: number, height: number) {
    if (!isHabitatWithScenery(typeId)) return null;
    const artwork = buildingRasterArtwork.get(typeId);
    return artwork && this.parkTextures[artwork.path]
      ? null
      : createHabitatScenery(typeId, width, height);
  }

  private buildingLabelY(typeId: string, artwork: PIXI.Container): number {
    if (isHabitatWithScenery(typeId)) {
      const size = getBuildingById(typeId)?.size;
      return size ? ((size.width + size.height) * ISO_CONFIG.TILE_HEIGHT) / 4 + 3 : 0;
    }
    return artwork instanceof PIXI.Sprite &&
      (typeId === PARK_ADMISSION.platformTypeId || getBuildingRasterArtwork(typeId))
      ? artwork.height * (1 - artwork.anchor.y) + 3
      : artwork.height * 0.45;
  }

  private clearEntrancePreview(): void {
    if (!this.grid || !isParkEntrance(this.placementPreview?.label ?? '')) return;
    const { width, height } = this.grid.getGridSize();
    this.scenery?.previewEntrance(width, height, null);
  }

  private gateFrame(
    x: number,
    y: number,
    width: number,
    height: number,
    side?: ParkEntranceSide | null,
    level = 1,
  ) {
    const grid = this.grid?.getGridSize();
    return grid
      ? getParkEntranceFrame(
          grid.width,
          grid.height,
          { x, y, width, height, onBoundary: true, side, level },
          this.earlyParcel,
          this.islandParcelIds,
        )
      : null;
  }

  private placeGate(
    building: PIXI.Container,
    x: number,
    y: number,
    side?: ParkEntranceSide | null,
    level = 1,
  ): void {
    const gate = getBuildingById(PARK_ADMISSION.entranceTypeId);
    if (!gate) return;
    const { width, height } = gate.size;
    const frame = this.gateFrame(x, y, width, height, side, level);
    const point = frame?.center ?? gridToScreen(x + (width - 1) / 2, y + (height - 1) / 2);
    building.position.set(point.x, point.y);
    building.children[1].y = placeEntranceGateArtwork(
      building.children[0],
      frame,
      getParkEntranceLanes(level),
      this.parkTextures,
      this.parkIsOpen,
    );
  }

  private makeLabel(text: string, y: number): PIXI.Text {
    const label = new PIXI.Text({
      text,
      style: {
        fontFamily: 'sans-serif',
        fontSize: 12,
        fontWeight: '600',
        fill: 0x24432e,
        stroke: { color: 0xffffff, width: 4 },
      },
    });
    label.anchor.set(0.5, 0);
    label.y = y;
    return label;
  }

  removeBuilding(id: string): void {
    this.habitatFenceEdits.delete(id);
    this.buildings.get(id)?.destroy({ children: true });
    this.buildings.delete(id);
    this.buildingTimers.delete(id);
    this.habitatFences.get(id)?.destroy();
    this.habitatFences.delete(id);
  }

  /**
   * 이벤트 리스너 등록
   */
  on<K extends keyof GameEngineEvents>(
    event: K,
    callback: EventCallback<GameEngineEvents[K]>,
  ): void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(callback as EventCallback<unknown>);
  }

  /**
   * 이벤트 리스너 제거
   */
  off<K extends keyof GameEngineEvents>(
    event: K,
    callback: EventCallback<GameEngineEvents[K]>,
  ): void {
    this.eventListeners.get(event)?.delete(callback as EventCallback<unknown>);
  }

  /**
   * 이벤트 발생
   */
  private emit<K extends keyof GameEngineEvents>(event: K, data: GameEngineEvents[K]): void {
    this.eventListeners.get(event)?.forEach((callback) => callback(data));
  }

  /**
   * 게임 일시정지
   */
  pause(): void {
    this.isPaused = true;
  }

  /**
   * 게임 재개
   */
  resume(): void {
    this.isPaused = false;
  }

  /**
   * PIXI Application 접근자
   */
  getApp(): PIXI.Application | null {
    return this.app;
  }

  /**
   * 그리드 접근자
   */
  getGrid(): IsometricGrid | null {
    return this.grid;
  }

  /**
   * 카메라 상태
   */
  getCameraState(): { x: number; y: number; zoom: number } {
    return { x: this.cameraX, y: this.cameraY, zoom: this.cameraZoom };
  }
}

// 싱글톤 인스턴스
export const gameEngine = new GameEngine();
