import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');

vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  ScrollView:'ScrollView',
  StatusBar:'StatusBar',
  StyleSheet:{create:(styles:unknown)=>styles},
  View:'View',
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('@/components/ui/text',()=>({Text:'Text'}));
vi.mock('../mobile/src/native/specs/NativePreferences',()=>({
  default:{getConstants:()=>({versionName:'9.41-qa',versionCode:'420137'})},
}));
vi.mock('@/features/auth/presentationPolicy',()=>({
  statusBarStyle:()=> 'dark-content',
}));

const {AboutScreen}=await import('../mobile/src/screens/AboutScreen');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

const flattenStyle=(style:unknown):Record<string,unknown>=>{
  if(Array.isArray(style))return Object.assign({},...style.map(flattenStyle));
  return style&&typeof style==='object'?style as Record<string,unknown>:{};
};

const render=(dark=false)=>{
  let tree:any;
  act(()=>{tree=create(React.createElement(AboutScreen,{dark}));});
  return tree;
};

const textStyle=(tree:any,label:string)=>{
  const node=tree.root.findAll((item:any)=>item.type==='Text'&&item.props.children===label)[0];
  return flattenStyle(node.props.style);
};

describe('About screen light theme typography',()=>{
  it('keeps the single consent paragraph without repeated heading or lead text',()=>{
    const tree=render();
    const labels=tree.root.findAllByType('Text').map((item:any)=>item.props.children);
    expect(labels).not.toContain('Designed around consent');
    expect(labels).not.toContain('A private workspace for understanding cross-border spending without turning every decision into a dashboard.');
    const consentCopy='Browser sign-in, notification capture, bank connections, imports, and exports remain explicit actions. '
      +'Financial data stays locked whenever the owner session is unavailable.';
    expect(textStyle(tree,consentCopy)).toMatchObject({
      color:'#43635F',fontFamily:'Manrope-500',fontSize:16,marginTop:9,
    });
  });
});

it.each([false,true])('shows installed version and build immediately after the app heading (dark=%s)',dark=>{
  const tree=render(dark);
  const copy=tree.root.findAllByType('Text');
  expect(copy[1].children.join('')).toBe('Version 9.41-qa (build 420137)');
  expect(copy[0].children.join('')).toBe('Border Ledger');
  expect(copy[0].props.accessibilityRole).toBe('header');
  act(()=>tree.unmount());
});
