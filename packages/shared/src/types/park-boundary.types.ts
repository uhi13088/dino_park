export interface BoundaryTile {
  x: number;
  y: number;
}

export interface BoundaryCornerCut {
  tile: BoundaryTile;
  corner: 'nw' | 'ne' | 'se' | 'sw';
}

export interface ParkFenceLayout {
  perimeter?: BoundaryCornerCut[];
  habitats?: Record<string, BoundaryCornerCut[]>;
}

export interface EditParkFenceRequest {
  habitatId?: string;
  cut: BoundaryCornerCut;
  remove: boolean;
}
