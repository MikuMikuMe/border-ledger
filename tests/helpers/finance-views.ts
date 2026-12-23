// Rendering and pressing for the native finance view tests. Each test file keeps its own native mocks.
import {createRequire} from 'node:module';

const require=createRequire(new URL('../../mobile/package.json',import.meta.url));
export const React=require('react');
export const {create,act}=require('react-test-renderer');
export const render=(Component:unknown,props:unknown)=>{let tree:any;act(()=>{tree=create(React.createElement(Component,props));});return tree;};
export const text=(tree:any)=>JSON.stringify(tree.toJSON());
export const modalText=(tree:any):string[]=>tree.root.findByType('Modal').findAllByType('Text').map((node:any)=>node.children.join(''));
export const ready=(data:unknown)=>({phase:'ready',message:null,data});
export const actions={onRetry:()=>{},onLens:()=>{},onFilter:()=>{},onOpen:()=>{},onLoadMore:()=>{},onClose:()=>{},onSave:()=>{},onDraft:()=>{}};
export const press=(tree:any,accessibilityLabel:string)=>act(()=>tree.root.findByProps({accessibilityLabel}).props.onPress());
export function openCustomRange(tree:any) {
  press(tree,'Choose spending period');
  press(tree,'Report window: Custom');
}
