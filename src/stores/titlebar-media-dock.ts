import { writable } from 'svelte/store';

export interface TitleBarMediaDock {
  index: number;
  total: number;
  zoomPct: number;
  canZoom: boolean;
  canUpscale: boolean;
  upscaleActive: boolean;
  upscaleShowing: boolean;
  upscaleOpen: boolean;
  upscaleBusy: boolean;
  downloadMenuOpen: boolean;
  downloadBusy: boolean;
  copyBusy: boolean;
  onPrev: () => void;
  onNext: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoomReset: () => void;
  onToggleUpscale: (anchorEl: HTMLElement) => void;
  onToggleUpscaleView: () => void;
  onDownload: (anchorEl: HTMLElement) => void;
  onCopy: () => void;
  onClose: () => void;
}

export const titlebarMediaDock = writable<TitleBarMediaDock | null>(null);
