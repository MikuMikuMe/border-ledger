export function probeLanguage(locale) {
  const cache=new Map();
  return {
    getDeviceLocales:async()=>[locale],
    readLanguageCache:async key=>cache.get(key)??null,
    writeLanguageCache:async(key,value)=>{cache.set(key,value);},
    onLanguageOnline:()=>({remove(){}}),
    isLanguageOnline:async()=>false,
    setActiveLanguage:async()=>{},
  };
}
