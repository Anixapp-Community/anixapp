// TV builds never request a GPU adapter or ship the shader pipelines.
export const startAnime4kImageUpscale = async () => ({ ok: false, error: 'WebGPU отключён на ТВ' });
export const snapshotCanvasImage = async () => null;
