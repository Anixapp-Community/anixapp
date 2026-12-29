export type Tier = 'lite' | 's' | 'm' | 'high';
export type Model = 'off' | 'auto' | Tier;
export type Backend = 'webgpu' | 'webgl2';
export type Size = { width: number; height: number };
export interface Dimensions { input: Size; target: Size }
export interface Slot extends Size { format: 'rgba8' | 'rgba16f' }
export interface Pass extends Size {
  /** Original mpv description and GLSL body without directives. */
  desc: string;
  body: string;
  /** Names in the shader to texture indices; -1 is the uploaded input. */
  bindings: Record<string, number>;
  /** -2 draws directly to the presentation canvas. */
  output: number;
}
export interface Graph extends Dimensions {
  tier: Tier;
  slots: Slot[];
  passes: Pass[];
}
export interface Renderer {
  readonly backend: Backend;
  readonly gpu: string;
  readonly maxTextureSize: number;
  readonly float16: boolean;
  readonly software: boolean;
  /** Prepare a replacement graph on the same canvas. Release prior resources first. */
  prepare(graph: Graph, signal: AbortSignal): Promise<void>;
  /** Resolve after GPU completion, not just command submission. At most one frame in flight. */
  draw(source: HTMLVideoElement | HTMLCanvasElement): Promise<void>;
  /** Snapshot immediately after draw() submits, before the next presentation. */
  copyStill?(target: CanvasRenderingContext2D): Promise<void>;
  destroy(): void;
}
export type CreateRenderer = (canvas: HTMLCanvasElement, onLost: () => void, signal: AbortSignal) => Promise<Renderer>;
