import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const label = 'Border Ledger notification capture';
const catalog = readFileSync(new URL('../shared/i18n/native.ts', import.meta.url), 'utf8');
const row = catalog.split('\n').find(line => line.trimStart().startsWith(JSON.stringify(label) + ':'));
if (!row) throw Error('Missing service label');
const labels = JSON.parse(row.trim().slice(JSON.stringify(label).length + 1).replace(/,$/, ''));
const dirs = ['values','values-b+zh+Hans','values-b+zh+Hant','values-ja','values-fr','values-es'];
if (labels.length !== dirs.length) throw Error('Incomplete service labels');
for (const [index, dir] of dirs.entries()) {
  const path = join('android/app/src/main/res', dir);
  const escaped = labels[index].replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll("'","\\'");
  const xml = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="notification_capture_service">' + escaped + '</string>\n</resources>\n';
  const file = join(path, 'account_language.xml');
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8').replaceAll('\r\n','\n') !== xml) throw Error('Regenerate '+file);
  } else {
    mkdirSync(path,{recursive:true});
    writeFileSync(file,xml);
  }
}
