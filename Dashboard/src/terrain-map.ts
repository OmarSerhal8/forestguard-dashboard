import { AfterViewInit, Component, ElementRef, OnChanges, OnDestroy, SimpleChanges, computed, input, output, signal, viewChild } from '@angular/core';
import { AudioLines, Crosshair, House, LucideAngularModule, Minus, Plus, TreePine, WifiOff } from 'lucide-angular';
import { Zone, position, zoneStatusLabels } from './data';
import { Camera, HOME_CAMERA, MAX_ZOOM, MIN_ZOOM, Point, layout, moveCamera } from './map-geometry.mjs';

export type MappedZone = Zone & ReturnType<typeof position>;

@Component({
  selector: 'forestguard-map',
  imports: [LucideAngularModule],
  templateUrl: './terrain-map.html',
})
export class TerrainMap implements AfterViewInit, OnChanges, OnDestroy {
  readonly zones = input.required<MappedZone[]>();
  readonly selected = input.required<MappedZone>();
  readonly filter = input.required<string>();
  readonly expanded = input(false);
  readonly zoneSelect = output<string>();
  readonly icons = { AudioLines, Crosshair, House, Minus, Plus, TreePine, WifiOff };
  readonly labels = zoneStatusLabels;
  readonly landmarks = [
    { label: 'Beirut', ...position(33.893, 35.501) },
    { label: 'Tripoli', ...position(34.435, 35.836) },
    { label: 'Zahle', ...position(33.846, 35.904) },
    { label: 'Saida', ...position(33.563, 35.368) },
  ];
  readonly mapWrapper = viewChild.required<ElementRef<HTMLDivElement>>('mapWrapper');
  readonly viewport = viewChild.required<ElementRef<HTMLDivElement>>('viewport');
  readonly size = signal({ width: 1, height: 1 });
  readonly camera = signal<Camera>(HOME_CAMERA);
  readonly scene = computed(() => layout(this.camera(), this.size()));
  readonly zoomPercent = computed(() => Math.round(this.camera().zoom * 100));
  readonly minZoom = MIN_ZOOM;
  readonly maxZoom = MAX_ZOOM;
  readonly dragging = signal(false);

  private observer?: ResizeObserver;
  private pointers = new Map<number, Point>();
  private buttonPress: { button: HTMLButtonElement; touch: Touch } | null = null;

  ngAfterViewInit() {
    const viewport = this.viewport().nativeElement;
    const updateSize = () => {
      if (viewport.clientWidth && viewport.clientHeight) {
        this.size.set({ width: viewport.clientWidth, height: viewport.clientHeight });
      }
    };
    updateSize();
    this.observer = new ResizeObserver(updateSize);
    this.observer.observe(viewport);
    // Only consume the browser zoom gesture when the map itself has keyboard focus.
    viewport.addEventListener('wheel', this.onWheel, { passive: false });
    const map = this.mapWrapper().nativeElement;
    map.addEventListener('touchstart', this.onButtonTouchStart, { passive: true });
    map.addEventListener('touchend', this.onButtonTouchEnd, { passive: false });
    map.addEventListener('touchcancel', this.cancelButtonTouch);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['filter']) {
      if (this.filter() === 'all') this.reset();
      else this.centerOn(this.selected(), 1.65);
    } else if (changes['selected']) {
      this.reveal(this.selected());
    }
  }

  ngOnDestroy() {
    this.observer?.disconnect();
    this.viewport().nativeElement.removeEventListener('wheel', this.onWheel);
    const map = this.mapWrapper().nativeElement;
    map.removeEventListener('touchstart', this.onButtonTouchStart);
    map.removeEventListener('touchend', this.onButtonTouchEnd);
    map.removeEventListener('touchcancel', this.cancelButtonTouch);
  }

  reset() {
    this.camera.set(HOME_CAMERA);
  }

  centerSelected() {
    this.centerOn(this.selected(), Math.max(1.65, this.camera().zoom));
  }

  zoomBy(factor: number, anchor = this.screenCenter()) {
    this.camera.update(camera => moveCamera(camera, this.size(), anchor, anchor, camera.zoom * factor));
  }

  doubleClick(event: MouseEvent) {
    if (!(event.target as HTMLElement).closest('button')) this.zoomBy(1.25, this.screenPoint(event));
  }

  panBy(x: number, y: number) {
    const center = this.screenCenter();
    this.camera.update(camera => moveCamera(camera, this.size(), center, { x: center.x + x, y: center.y + y }));
  }

  onKey(event: KeyboardEvent) {
    if (event.target !== this.viewport().nativeElement || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case '+':
      case '=': this.zoomBy(1.25); break;
      case '-': this.zoomBy(0.8); break;
      case 'ArrowLeft': this.panBy(52, 0); break;
      case 'ArrowRight': this.panBy(-52, 0); break;
      case 'ArrowUp': this.panBy(0, 52); break;
      case 'ArrowDown': this.panBy(0, -52); break;
      case '0':
      case 'Home': this.reset(); break;
      default: return;
    }
    event.preventDefault();
  }

  pointerDown(event: PointerEvent) {
    if (event.button !== 0 || this.pointers.size >= 2 || (event.target as HTMLElement).closest('button')) return;
    const viewport = this.viewport().nativeElement;
    viewport.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.screenPoint(event));
    this.dragging.set(true);
  }

  pointerMove(event: PointerEvent) {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const current = this.screenPoint(event);
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    this.pointers.set(event.pointerId, current);
    if (!other) {
      this.camera.update(camera => moveCamera(camera, this.size(), previous, current));
      return;
    }
    const from = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 };
    const to = { x: (current.x + other.x) / 2, y: (current.y + other.y) / 2 };
    const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
    const nextDistance = Math.hypot(current.x - other.x, current.y - other.y);
    const factor = distance > 10 && nextDistance > 10 ? nextDistance / distance : 1;
    this.camera.update(camera => moveCamera(camera, this.size(), from, to, camera.zoom * factor));
  }

  endPointer(event: PointerEvent) {
    this.pointers.delete(event.pointerId);
    this.dragging.set(this.pointers.size > 0);
  }

  labelLeft(zone: MappedZone) {
    const screenX = this.scene().left + this.scene().width * zone.x / 100;
    if (screenX < 105) return false;
    if (screenX > this.size().width - 109) return true;
    return zone.labelSide === 'left';
  }

  reveal(zone: MappedZone) {
    const { left, top, width, height } = this.scene();
    const viewport = this.size();
    const x = left + width * zone.x / 100;
    const y = top + height * zone.y / 100;
    if (x < 25 || x > viewport.width - 25 || y < 25 || y > viewport.height - 25) {
      this.centerOn(zone, this.camera().zoom);
    }
  }

  private centerOn(zone: MappedZone, zoom: number) {
    this.camera.set({ x: zone.x / 100, y: zone.y / 100, zoom });
  }

  private screenCenter(): Point {
    const { width, height } = this.size();
    return { x: width / 2, y: height / 2 };
  }

  private screenPoint(event: MouseEvent): Point {
    const viewport = this.viewport().nativeElement;
    const bounds = viewport.getBoundingClientRect();
    return { x: event.clientX - bounds.left - viewport.clientLeft, y: event.clientY - bounds.top - viewport.clientTop };
  }

  private readonly onButtonTouchStart = (event: TouchEvent) => {
    const button = (event.target as Element).closest('button');
    this.buttonPress = event.touches.length === 1 && button && !button.disabled
      ? { button, touch: event.touches[0] }
      : null;
  };

  private readonly onButtonTouchEnd = (event: TouchEvent) => {
    const press = this.buttonPress;
    this.cancelButtonTouch();
    if (!press || event.touches.length || !event.cancelable) return;
    const release = Array.from(event.changedTouches).find(touch => touch.identifier === press.touch.identifier);
    if (!release || Math.hypot(release.clientX - press.touch.clientX, release.clientY - press.touch.clientY) > 10) return;
    if (document.elementFromPoint(release.clientX, release.clientY)?.closest('button') !== press.button) return;
    // Some touch browsers suppress the first synthesized click after a map drag.
    event.preventDefault();
    press.button.click();
  };

  private readonly cancelButtonTouch = () => { this.buttonPress = null; };

  private readonly onWheel = (event: WheelEvent) => {
    if (event.deltaY === 0 || (!event.ctrlKey && !event.metaKey) || document.activeElement !== this.viewport().nativeElement) return;
    event.preventDefault();
    this.zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15, this.screenPoint(event));
  };
}
