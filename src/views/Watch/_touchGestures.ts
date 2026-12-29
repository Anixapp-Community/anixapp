const DOUBLE_TAP_MS = 260;
const MAX_TAP_MS = 350;
const MAX_TAP_DISTANCE = 64;
export const SWIPE_THRESHOLD = 14;

type Point = { clientX: number; clientY: number };
type Tap = Point & { side: -1 | 1; time: number };

/** One recognizer for both the visible controls and the hidden video surface. */
export function createVideoTaps(toggleControls: () => void, seek: (seconds: number) => void) {
  let first: Tap | undefined;
  let current: Tap | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    first = current = undefined;
  }

  function start(point: Point, midpoint: number, time: number) {
    // Suspend the pending single as soon as the second finger lands, not on release.
    clearTimeout(timer);
    timer = undefined;
    const { clientX, clientY } = point;
    const side = clientX < midpoint ? -1 : 1;
    if (first && (time - first.time > DOUBLE_TAP_MS || first.side !== side
      || Math.hypot(first.clientX - clientX, first.clientY - clientY) > MAX_TAP_DISTANCE)) {
      first = undefined;
    }
    current = { clientX, clientY, side, time };
  }

  function end(point: Point, time: number) {
    const tap = current;
    if (!tap || time - tap.time > MAX_TAP_MS
      || Math.abs(point.clientX - tap.clientX) >= SWIPE_THRESHOLD
      || Math.abs(point.clientY - tap.clientY) >= SWIPE_THRESHOLD) {
      cancel();
      return;
    }
    if (first) {
      cancel();
      seek(tap.side * 10);
      return;
    }
    current = undefined;
    first = { ...tap, time };
    timer = setTimeout(() => {
      cancel();
      toggleControls();
    }, DOUBLE_TAP_MS);
  }

  return { start, end, cancel };
}
