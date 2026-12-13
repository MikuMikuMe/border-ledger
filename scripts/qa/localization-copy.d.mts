type Entries = Record<string, number>;
type Inventory = Record<string, Entries>;
export function collect(file: string, source: string): Entries;
export function regressions(current: Inventory, baseline: Inventory): string[];
export function checkWorkspace(): string[];
export function inventory(root: string): Inventory;
