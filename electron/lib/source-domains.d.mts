export interface SourceDomainConfig {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string;
  mirrors: string[];
  apiBase?: string;
  playerHosts?: string[];
  hosts: string[];
  endpoints?: Record<string, string>;
  headers: Record<string, string>;
  ajaxHeaders?: Record<string, string>;
  reason?: string;
}

export declare const BROWSER_UA: string;
export declare const ANIME_LIB_UA: string;
export declare const SOURCE_DOMAINS: Readonly<Record<string, SourceDomainConfig>>;

export declare function normalizeHost(raw: string): string;
export declare function getSourceConfig(id: string): SourceDomainConfig | null;
export declare function isSourceEnabled(id: string): boolean;
export declare function getSourceOrigin(id: string): string;
export declare function getSourceHosts(id: string): string[];
export declare function getSourceHeaders(id: string, extra?: Record<string, string>): Record<string, string>;
export declare function registerDynamicMediaHost(
  hostOrUrl: string,
  originOrSourceId: string,
  headers?: Record<string, string>,
): boolean;
export declare function hasDynamicMediaHost(hostOrUrl: string): boolean;
export declare function getDynamicMediaOrigin(hostOrUrl: string): string | null;
export declare function getDynamicMediaHeaders(hostOrUrl: string): Record<string, string> | null;
export declare function clearDynamicMediaHosts(): void;
export declare function matchesSourceHost(hostOrUrl: string, id: string): boolean;
export declare function getConfiguredVideoHosts(): string[];
