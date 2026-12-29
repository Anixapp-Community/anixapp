/** VOD buffers in seconds; HLS also supports a forward byte budget. */
export function bufferLimits(tv: boolean, native = false, device: Pick<Navigator, 'userAgent' | 'hardwareConcurrency'> & { deviceMemory?: number } = navigator) {
  if (tv) return { ahead: 12, max: 20, keep: 3, megabytes: 10 };
  const constrained = native || /Android|iPhone|iPad|Mobile/i.test(device.userAgent)
    || (device.deviceMemory ?? 8) <= 4 || (device.hardwareConcurrency || 8) <= 2;
  if (constrained) return { ahead: 18, max: 32, keep: 6, megabytes: 24 };
  return { ahead: 30, max: 60, keep: 12, megabytes: 48 };
}
