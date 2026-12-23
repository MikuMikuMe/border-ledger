const path = require('node:path');
const config = require('../metro.config');
const standardResolve = config.resolver.resolveRequest;

// Only callers that explicitly choose this QA configuration receive these in-memory ports.
const redirected = new Set(['Session', 'Ledger', 'Recurring', 'Review', 'Accounts', 'Preferences', 'Files', 'CaptureDevices', 'Budget', 'Analysis', 'Wealth', 'AppUpdate']);
const fs = require('node:fs');
const generated = path.join(__dirname, 'node_modules', '.cache', 'ledger-ux-probe');
fs.mkdirSync(generated, {recursive:true});
for (const name of redirected) {
  const services = path.relative(generated, path.join(__dirname, 'services')).replaceAll('\\', '/');
  fs.writeFileSync(path.join(generated, name + '.js'), 'export { ' + name + ' as default } from ' + JSON.stringify(services) + ';');
}

module.exports = {...config, resolver: {...config.resolver, resolveRequest(context, request, platform) {
  if (request === './src/App' && path.resolve(context.originModulePath) === path.resolve(__dirname, '../index.js')) {
    return context.resolveRequest(context, path.join(__dirname, 'JourneyHost'), platform);
  }
  if (request === '../../native/reminders') return {type:'sourceFile', filePath:path.join(__dirname, 'reminder-pulse.js')};
  if (request === '../../native/receiptScanner') return {type:'sourceFile', filePath:path.join(__dirname, 'receipt-scan.js')};
  const name = request.match(/(?:^|\/)native\/specs\/Native(\w+)$/)?.[1];
  // The host reads the real session and hands the real display storage to the stub service.
  const nativeHost = ['Session', 'Preferences'].includes(name) && path.basename(context.originModulePath) === 'JourneyHost.jsx';
  if (!nativeHost && redirected.has(name)) return {type:'sourceFile', filePath:path.join(generated, name + '.js')};
  return standardResolve(context, request, platform);
}}};
