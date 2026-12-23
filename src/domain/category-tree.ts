import type {IconChoice} from '../../shared/category-symbols';
export type Category = {
  categoryId?: string;
  icon?: IconChoice;
  name: string;
  archived: boolean;
  parent?: string | null;
  position?: number | null;
  restorable?: boolean;
};

export type CategorySnapshot = {
  categories: Category[];
  treeVersion?: string;
  undoMergeId?: string;
};

export type CategoryRow = {
  category: Category;
  depth: number;
  path: string[];
  hasChildren: boolean;
};

export type CategoryPlacement = 'before' | 'inside' | 'after';
type Destination = {parent: string | null; before: string | null};

function compareCategories(left: Category, right: Category) {
  return ((left.position ?? Infinity) - (right.position ?? Infinity))
    || left.name.localeCompare(right.name, 'en')
    || (left.name < right.name ? -1 : Number(left.name > right.name));
}

export function categoryRows(categories: readonly Category[]): CategoryRow[] {
  const active = categories.filter(category => !category.archived);
  const names = new Set(active.map(category => category.name));
  const children = new Map<string | null, Category[]>();
  for (const category of active) {
    const parent = category.parent && names.has(category.parent) ? category.parent : null;
    const siblings = children.get(parent) ?? [];
    siblings.push(category);
    children.set(parent, siblings);
  }
  for (const siblings of children.values()) siblings.sort(compareCategories);

  const rows: CategoryRow[] = [];
  function walk(parent: string | null, ancestry: string[]) {
    for (const category of children.get(parent) ?? []) {
      const path = [...ancestry, category.name];
      const hasChildren = children.has(category.name);
      rows.push({category, depth: ancestry.length, path, hasChildren});
      if (hasChildren) walk(category.name, path);
    }
  }
  walk(null, []);
  return rows;
}

export function currentCategoryRow(rows: readonly CategoryRow[], source: Category) {
  return rows.find(({category}) => source.categoryId
    ? category.categoryId === source.categoryId
    : category.name === source.name);
}

export function visibleCategoryRows(rows: readonly CategoryRow[], expanded: ReadonlySet<string>) {
  let collapsedDepth = Infinity;
  return rows.filter(row => {
    if (row.depth > collapsedDepth) return false;
    collapsedDepth = row.hasChildren && !expanded.has(row.category.name) ? row.depth : Infinity;
    return true;
  });
}

function siblingsOf(rows: readonly CategoryRow[], parent: string | null) {
  return rows.filter(row => (row.path.at(-2) ?? null) === parent);
}

function nextSiblingName(siblings: readonly CategoryRow[], name: string) {
  const index = siblings.findIndex(row => row.category.name === name);
  return siblings[index + 1]?.category.name ?? null;
}

function consistentDepth(row: CategoryRow, size: number) {
  return row.depth < size && row.path.length === row.depth + 1 && row.path.at(-1) === row.category.name;
}

function dropDestination(
  rows: readonly CategoryRow[],
  name: string,
  target: string | null,
  placement: CategoryPlacement,
): Destination | null {
  if (target === null) return placement === 'inside' ? {parent: null, before: null} : null;
  const row = rows.find(candidate => candidate.category.name === target);
  if (!row || row.path.includes(name)) return null;
  if (!consistentDepth(row, rows.length)) return null;
  if (placement === 'inside') return {parent: target, before: null};
  const parent = row.path.at(-2) ?? null;
  if (placement === 'before') return {parent, before: target};
  const siblings = siblingsOf(rows, parent).filter(sibling => sibling.category.name !== name);
  return {parent, before: nextSiblingName(siblings, target)};
}

export function categoryDestination(
  rows: readonly CategoryRow[],
  name: string,
  target: string | null,
  placement: CategoryPlacement,
): Destination | null {
  const source = rows.find(row => row.category.name === name);
  const destination = dropDestination(rows, name, target, placement);
  if (!source || !destination) return null;
  const parent = source.path.at(-2) ?? null;
  if (parent !== destination.parent) return destination;
  return nextSiblingName(siblingsOf(rows, parent), name) === destination.before ? null : destination;
}

export function categorySiblingMove(rows: readonly CategoryRow[], name: string, direction: 'up' | 'down') {
  const source = rows.find(row => row.category.name === name);
  if (!source) return null;
  const siblings = siblingsOf(rows, source.path.at(-2) ?? null);
  const neighbor = siblings[siblings.indexOf(source) + (direction === 'up' ? -1 : 1)];
  return neighbor ? categoryDestination(rows, name, neighbor.category.name, direction === 'up' ? 'before' : 'after') : null;
}

export function categoryBranchSize(rows: readonly CategoryRow[], name: string) {
  return rows.filter(row => row.category.name !== name && row.path.includes(name)).length;
}
