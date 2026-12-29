interface Snapshot {
  code: number;
  types: unknown[];
  sources_map: Record<string, unknown[]>;
  partial: boolean;
}
export function createDubberCatalog(load: (id: number, wait: boolean) => Promise<unknown>, origin?: () => string): {
  peek(id: number): Snapshot | null;
  get(id: number, wait?: boolean): Promise<Snapshot | null>;
};
