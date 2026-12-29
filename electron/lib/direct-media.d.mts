export function directMediaUrl(value: unknown): string;
export function directDownloadUrl(value: unknown): string;
export function downloadHeaders(input: unknown): Record<string, string>;
export function isDirectCorsMedia(url: string): boolean;
export function fetchDirectDownload(session: { fetch: typeof fetch }, target: string, headers?: Record<string, string>, signal?: AbortSignal): Promise<Response>;
