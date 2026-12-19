const config=require('../../../mobile/qa/metro.config.cjs');
module.exports={
  ...config,
  watchFolders:[...config.watchFolders,__dirname],
  transformer:{...config.transformer,babelTransformerPath:require.resolve('./native-baseline-transform.cjs')},
};
