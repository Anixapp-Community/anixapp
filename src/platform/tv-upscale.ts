// TV builds never request a GPU adapter or ship the shader pipelines.
export const computeAnime4kCanvasLayout = () => null;
export const startAnime4kUpscale = async () => null;
export const startAnime4kImageUpscale = async () => ({ ok: false, error: 'WebGPU отключён на ТВ' });
export const snapshotCanvasImage = async () => null;
