export declare function reserveCompact(dir: string, prefix: string): Promise<string | undefined>;
export declare function migrateIds(
  project: string,
  folder: string,
  prefix: string,
  to: 'compact' | 'legacy',
  apply?: string,
): Promise<{
  fingerprint: string;
  folder: string;
  to: string;
  maxima: Record<string, number>;
  documents: number;
  markers: number;
  backup?: string;
}>;
