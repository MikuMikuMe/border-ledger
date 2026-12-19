const path=require('node:path');
const transformer=require('../../../mobile/node_modules/@react-native/metro-babel-transformer');
const mobile=path.resolve(__dirname,'../../../mobile');
const adapter='../../scripts/qa/pulse/native-baseline-stress.mjs';

function replace(src,from,to) {
  if(src.split(from).length!==2)throw Error('Synthetic host changed');
  return src.replace(from,to);
}

function chooser(src) {
  src=replace(src,'[50,500].flatMap','[50,500,3001].flatMap');
  src=replace(src,'const data=seedLedger(count,today);','const data=count===3001?stressSeed(today):seedLedger(count,today);');
  src=replace(src,"['Synthetic','Timing'].map","(count===3001?['Timing']:['Fault','Activity','Recurring']).map");
  src=replace(src,"initialize(data,mode==='Timing')","initialize({...data,startupReads:mode==='Timing'?0:mode==='Fault'?1:2},true)");
  return "import {stressSeed} from '"+adapter+"';\n"+src;
}

function services(src) {
  src=replace(src,'seed=data;','seed=data;nextRead=data.startupReads?faultPort(refreshSnapshot,undefined,undefined,data.startupReads):refreshSnapshot;');
  src=replace(src,"counted('refreshSnapshot',refreshSnapshot)","counted('refreshSnapshot',()=>nextRead())");
  return "import {faultPort} from '"+adapter+"';\nlet nextRead;\n"+src;
}

module.exports.transform=args=>{
  const file=path.relative(mobile,path.resolve(mobile,args.filename)).replaceAll('\\','/');
  if(file==='qa/JourneyHost.jsx')return transformer.transform({...args,src:chooser(args.src)});
  if(file==='qa/services.js')return transformer.transform({...args,src:services(args.src)});
  return transformer.transform(args);
};
