export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Camera extends Point { zoom: number }

export const MIN_ZOOM: number;
export const MAX_ZOOM: number;
export const HOME_CAMERA: Readonly<Camera>;

export function layout(camera: Camera, viewport: Size): {
  camera: Camera;
  width: number;
  height: number;
  left: number;
  top: number;
};

export function moveCamera(camera: Camera, viewport: Size, from: Point, to: Point, zoom?: number): Camera;
