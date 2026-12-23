import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import mobile from './mobile';
import native from './native';

type Rows = Readonly<Record<string, readonly string[]>>;

/** Rows whose English key appears quoted anywhere in the given source. Keeps too many rather than too few. */
export function reachableRows(rows: Rows, source: string): Rows {
  const text = source.replace(/\\u([\da-f]{4})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16))).replace(/\\(['"`])/g, '$1');
  return Object.fromEntries(Object.entries(rows).filter(([key]) => ["'", '"', '`'].some(quote => text.includes(quote + key + quote))));
}

// The Worker is included because its messages reach the web as text and are translated there.
export function webSource(root: string): string {
  return ['src', 'shared', 'worker', 'contracts'].flatMap(folder =>
    readdirSync(join(root, folder), {recursive: true, encoding: 'utf8'})
      .map(name => join(root, folder, name))
      .filter(path => /\.(tsx?|json)$/.test(path) && !/i18n[\\/](mobile|native)/.test(path)))
    .map(path => readFileSync(path, 'utf8')).join('\n');
}

/** Vite plugin: Android wording that web code cannot reach stays out of the web bundle. */
export function webCatalog() {
  const catalogs: Record<string, Rows> = {mobile, native};
  let root = '';
  let source: string | undefined;
  return {
    name: 'web-catalog',
    apply: 'build' as const,
    configResolved(config: {root: string}) { root = config.root; },
    load(id: string) {
      const name = /shared[\\/]i18n[\\/](mobile|native)\.ts$/.exec(id)?.[1];
      if (!name || !resolve(id).startsWith(resolve(root))) return null;
      return 'export default ' + JSON.stringify(reachableRows(catalogs[name], source ??= webSource(root)));
    },
  };
}
