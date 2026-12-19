import {createRequire} from 'node:module';

const require=createRequire(new URL('../../mobile/package.json',import.meta.url));
const React=require('react');

export function renderNativeList<T>(props:{
  data:T[];
  keyExtractor(item:T,index:number):string;
  renderItem(info:{item:T;index:number}):unknown;
  ListHeaderComponent?:unknown;
  ListFooterComponent?:unknown;
  ListEmptyComponent?:unknown;
}) {
  const rows=props.data.map((item,index)=>React.createElement(React.Fragment,{key:props.keyExtractor(item,index)},props.renderItem({item,index})));
  return React.createElement('FlatList',null,props.ListHeaderComponent,rows.length?rows:props.ListEmptyComponent,props.ListFooterComponent);
}
