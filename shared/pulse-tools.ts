export type IconTarget={categoryId:string;revision:number};
export type IconApproval={signature:string;expiresAt:number;previewHash:string;settingsRevision:number};
export type CustomIcon={draft:string;approval:IconApproval};
type ToolRequest = {kind:'tool';provider:'openai'};
export type PulseTool = ToolRequest & (
  | {tool:'image_generation';concept:string;target?:IconTarget}
  | {tool:'icon_suggestion';concept:string;target:IconTarget}
  | ({tool:'web_search'} & import('./public-shop').PublicQuery)
  | {tool:'web_search';name:string;region:string;topic:'history'|'identity';purpose?:never}
);
export type PulseToolDisclosure = PulseTool & {
  endpoint:string; model:string; configurationRevision:string; prompt:string;
  maxToolCalls:1; maxOutputTokens:number; mayCharge:true; accountAccess:'unverified';
  capabilities:{text:boolean;imageInput:boolean;directImageOutput:boolean;image_generation:boolean;web_search:boolean;structuredResults:boolean};
  deadlineMs:number;
  officialUrl?:string;
  options:{type:'icon_suggestion'} | {type:'web_search';search_context_size:'low'} | {
    type:'image_generation';model:string;action:'generate';output_format:'png';size:'1024x1024';quality:'low';background:'transparent';
  };
};
export type PulseCitation = {url:string;title:string;start:number;end:number};
export type PulseToolResult = {
  configurationRevision:string; model:string; accountAccess:'verified';
} & (
  | {tool:'image_generation';format:'png';draft:string}
  | {tool:'image_generation';format:'alpha48';draft:string;approval?:IconApproval}
  | {tool:'icon_suggestion';key:string;reason:string}
  | {tool:'web_search';text:string;citations:PulseCitation[]}
  | {tool:'web_search';evidence:import('./public-shop').PublicEvidence}
);
export const toolMessages={
  unapproved_endpoint:'This destination is not approved for hosted tools.',
  unsupported_model:'This model does not support this tool.',
  unverified_model:'Tool support for this model is unverified.',
  not_configured:'Configure this provider first',
  credentials:'Check your provider credentials.',
  access_denied:'The provider denied this account access.',
  unsupported_tool:'The provider rejected this tool.',
  quota:'Provider quota has been exhausted.',
  rate_limit:'The provider rate limit was reached.',
  unavailable:'The provider is unavailable.',
  refused:'The provider declined this request.',
  incomplete:'The provider did not complete this request.',
  invalid_result:'No usable tool result was returned.',
  unknown_completion:'The connection was lost. The provider may have processed this request.',
  stopped:'Stopped waiting. The provider may still charge for this request.',
  timeout:'The request timed out. The provider may still charge for it.',
} as const satisfies Record<string,keyof typeof import('./i18n/native').default>;

