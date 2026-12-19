type Screen={width:number;height:number;density:string};
type Artifact={Path:string;Hash:string};
export function validateHost(apk:Artifact,bundle:Artifact):void;
export function checkReturn(tree:string,screen:Screen,ime:boolean):boolean;
export function checkSave(tree:string,screen:Screen,date:string):boolean;
export function readState(log:string):Record<string,unknown>;
export function measureFooter(tree:string,screen:Screen,display:string,ime:boolean):Record<string,number|null>;
export function measureHeadings(tree:string,screen:Screen,scale:number,keyboard:boolean):number[][];
