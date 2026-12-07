import type { Map as LeafletMap } from 'leaflet';
import type { Map as VectorMap } from 'maplibre-gl';

/** React panels can resize a map without resizing the window. Wait for a measurable container before fitting. */
export function observeLeafletSize(map: LeafletMap, vectorMap?: Pick<VectorMap, 'resize'>, refit?: () => void) {
  const container = map.getContainer();
  let width = 0;
  let height = 0;
  let measureFrame = 0;
  let vectorFrame = 0;

  function measure() {
    const nextWidth = container.clientWidth;
    const nextHeight = container.clientHeight;
    if (nextWidth === width && nextHeight === height) return;
    width = nextWidth;
    height = nextHeight;
    if (!width || !height) return;

    map.invalidateSize({ animate: false });
    refit?.();
    if (vectorMap) {
      // The Leaflet layer updates its wrapper on a frame of its own. Resize the canvas after that update.
      cancelAnimationFrame(vectorFrame);
      vectorFrame = requestAnimationFrame(() => vectorMap.resize());
    }
  }

  function schedule() {
    cancelAnimationFrame(measureFrame);
    measureFrame = requestAnimationFrame(measure);
  }

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
  observer?.observe(container);
  schedule();
  return () => {
    observer?.disconnect();
    cancelAnimationFrame(measureFrame);
    cancelAnimationFrame(vectorFrame);
  };
}
