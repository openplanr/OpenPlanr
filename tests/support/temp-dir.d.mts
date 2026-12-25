export const TEST_TEMP_PARENT: string;
export function testTempParent(): string;
export function createTempDir(prefix: string): string;
export function removeTempDirs(): void;
export function sweepDeadRunFolders(parent: string): void;
export function createRunFolder(parent: string): string;
export function ensureTestParent(base: string): { parent: string; fallback: boolean };
