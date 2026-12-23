import {vi} from 'vitest';

// Metro resolves bundled PNGs to numeric handles. The asset parity test checks the real files.
vi.mock('../../mobile/src/features/finance/categoryIconAssets',async()=>{
  const {symbols}=await import('../../shared/category-symbols');
  return {categoryIconAssets:Object.fromEntries(symbols.map(({key},i)=>[key,i+1]))};
});

vi.mock('../../mobile/src/components/ui/pulseIconAssets',()=>({pulseIconAssets:{ask:2,compare:3},pulseMarkAssets:{light:1,dark:4}}));

// Node cannot load the native safe-area bridge. Retain its children and edge
// props in renderer tests. Device probes measure the actual window insets.
vi.mock('../../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
