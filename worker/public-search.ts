const unsafe=/[<>{}\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u;
// A link, a page or an e-mail address.
const address=/@|:\/\/|\bwww\.|[\p{L}\p{N}]\.[a-z]{2,}(?![\p{L}\p{N}])/iu;
// Seven digits in a row, or a longer number in groups, can be a card or an account. A date is neither.
const date=/\b(?:19|20)\d\d-?\d\d-?\d\d\b/g,number=/\d{7,}|(?:\d[ -]?){12,}/;

// Words for a public search. The person sees them and taps to start it.
export function publicSearch(value:unknown){
  if(typeof value!=='string')return null;
  const words=value.normalize('NFKC').trim().replace(/\s+/g,' ');
  if(words.length<3||words.length>120)return null;
  if([unsafe,address].some(pattern=>pattern.test(words)))return null;
  return number.test(words.replace(date,' '))?null:words;
}
