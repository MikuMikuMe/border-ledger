type Artifact={Path:string;Hash:string};
export function checkBundle(apk:Artifact,bundle:Artifact,id:number):void;
export function assertShell(tree:string,screen:{width:number;height:number;density:string},active:string):{active:string;add:boolean;tabs:number[][]};
export function retained(tree:string):boolean;
