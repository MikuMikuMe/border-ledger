const revisionOf=category=>category.icon?.revision??0;

function currentChoice(category){
  const icon=category.icon;
  return icon&&icon.choice!=='suggested'?icon.fallbackKey:null;
}

function verifyChoice(current,{key,categoryId,revision}){
  if(categoryId!==current.categoryId)throw Error('Unknown category');
  if(revision!==revisionOf(current))throw Error('Stale update');
  if(!['heart',null].includes(key))throw Error('Unexpected symbol');
  if(currentChoice(current)===key)throw Error('Redundant symbol write');
}

function withChoice(current,body){
  if(!current)throw Error('No category selected');
  const request=JSON.parse(body);
  verifyChoice(current,request);
  const {key,revision}=request;
  const selected=key?{choice:'manual',fallbackKey:key}:{choice:'suggested',fallbackKey:'automatic'};
  return {...current,icon:{...selected,assetId:null,revision:revision+1}};
}

export function symbolService(name){
  const initial={name,categoryId:'skin',archived:false};
  if(name==='Offline')initial.icon={choice:'custom',assetId:'missing',fallbackKey:'phone',revision:1};
  let current=name?initial:null;
  return {
    async readCategories(){return JSON.stringify({categories:current?[current]:[]});},
    async createCategory(label){
      if(current||label!=='Skin Care')throw Error('Unexpected category');
      current={...initial,name:label};
    },
    async categoryAction(action,body){
      if(action!=='icon')throw Error('Unsupported action');
      current=withChoice(current,body);
    },
  };
}
