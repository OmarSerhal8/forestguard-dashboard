export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const HOME_CAMERA = Object.freeze({ x: 0.5, y: 0.5, zoom: MIN_ZOOM });

const RELIEF_ASPECT = 1480 / 790;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function layout(camera, viewport) {
  const zoom = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
  const width = Math.max(viewport.width, viewport.height * RELIEF_ASPECT) * zoom;
  const height = width / RELIEF_ASPECT;
  const xInset = viewport.width / (2 * width);
  const yInset = Math.min(0.5, viewport.height / (2 * height));
  const x = clamp(camera.x, xInset, 1 - xInset);
  const y = clamp(camera.y, yInset, 1 - yInset);
  return {
    camera: { x, y, zoom },
    width,
    height,
    left: viewport.width / 2 - x * width,
    top: viewport.height / 2 - y * height,
  };
}

/** Keep the terrain under the old screen point beneath its new screen point. */
export function moveCamera(camera, viewport, from, to, zoom = camera.zoom) {
  const current = layout(camera, viewport);
  const next = layout({ ...current.camera, zoom }, viewport);
  const terrainX = (from.x - current.left) / current.width;
  const terrainY = (from.y - current.top) / current.height;
  return layout({
    x: terrainX + (viewport.width / 2 - to.x) / next.width,
    y: terrainY + (viewport.height / 2 - to.y) / next.height,
    zoom: next.camera.zoom,
  }, viewport).camera;
}
