import type { Lease } from './engine';

export async function drawStill(
  lease: Pick<Lease, 'renderer' | 'canvas'>, video: HTMLVideoElement, signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal.throwIfAborted();
  const { renderer, canvas } = lease;
  const still = document.createElement('canvas');
  const discard = () => { still.width = still.height = 1; };
  signal.addEventListener('abort', discard, { once: true });
  try {
    still.width = canvas.width;
    still.height = canvas.height;
    const ctx = still.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Нет контекста 2D');

    // Both renderers submit synchronously. Presentation can discard the WebGL
    // drawing buffer or replace the WebGPU texture before the promise resolves.
    const copy = async () => {
      if (renderer.copyStill) await renderer.copyStill(ctx);
      else ctx.drawImage(canvas, 0, 0);
    };
    const results = await Promise.allSettled([renderer.draw(video), copy()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    signal.throwIfAborted();
    return still;
  } catch (error) {
    if (!signal.aborted) discard();
    throw error;
  } finally {
    signal.removeEventListener('abort', discard);
  }
}
