import {expect, it, vi} from 'vitest';

type Store = {
  readCategories(): Promise<string>;
  createCategory(name:string): Promise<string>;
  categoryAction(action:string, body:string): Promise<string>;
  executePulse(body:string): Promise<string>;
};
const {categoryStore} = await vi.importActual<{categoryStore(seed:unknown):Store}>('../mobile/qa/categoryStore.js');
const {iconProbe} = await vi.importActual<{iconProbe(seed:unknown, base:Store, settings:()=>Promise<string>):Store}>('../mobile/qa/icon-pulse.js');

function fixture() {
  const categories = ['Rent', 'Food', 'Archived bills'].map((name, position) =>
    ({name, position, parent:null, archived:position === 2}));
  const seed = {id:'comparison-pilot', categories, transactions:[]};
  const probe = iconProbe(seed, categoryStore(seed), async () => '{}');
  const icon = (categoryId:string | undefined, revision:number, options:object) =>
    probe.categoryAction('icon', JSON.stringify({categoryId, revision, ...options}));
  const rows = async () => JSON.parse(await probe.readCategories()).categories;
  return {probe, icon, rows};
}

it('opens a stable icon target after explicit creation from the category manager', async () => {
  const {probe, icon, rows} = fixture();
  expect(await rows()).toHaveLength(3);
  await probe.categoryAction('create', JSON.stringify({name:'Skin Care', parent:'Food', treeVersion:'1'}));
  await icon('qa-skin-care', 0, {key:'pump'});
  expect((await rows())[3]).toMatchObject({name:'Skin Care', parent:'Food', categoryId:'qa-skin-care',
    icon:{choice:'manual', fallbackKey:'pump', revision:1}});
  await expect(icon('qa-skin-care', 0, {key:'leaf'})).rejects.toThrow('Stale icon');
  await expect(probe.createCategory('Skin Care')).rejects.toThrow('Duplicate category');
  expect((await rows())[0].icon).toBeUndefined();
});

it('rejects missing or unknown targets and requires consent for the new category', async () => {
  const {probe, icon} = fixture();
  for (const id of [undefined, 'qa-skin-care', 'archived-bills']) {
    await expect(icon(id, 0, {key:'sun'})).rejects.toThrow();
  }
  await probe.createCategory('Skin Care');
  const target = {categoryId:'qa-skin-care', revision:0};
  const change = {kind:'tool', provider:'openai', tool:'icon_suggestion', concept:'pump', target};
  const preview = JSON.parse(await probe.executePulse(JSON.stringify({operation:'preview', change})));
  expect(preview.disclosure.target.categoryId).toBe(target.categoryId);
  const request = {operation:'confirm', consent:false, change, proof:preview.proof};
  await expect(probe.executePulse(JSON.stringify(request))).rejects.toThrow('Approval required');
});

it('keeps Rent and quick-created Skin Care drafts separate and discards replaced artwork', async () => {
  const {probe, icon} = fixture();
  await probe.createCategory('Skin Care');
  const skin = 'qa-skin-care', rent = 'qa-rent';
  const read = (id:string, revision:number) => icon(id, revision, {readAsset:'qa-mask'});
  await icon(skin, 0, {custom:{draft:'A'}});
  await icon(rent, 0, {custom:{draft:'B'}});
  expect(JSON.parse(await read(skin, 1))).toEqual({draft:'A'});
  await icon(skin, 1, {key:'sun'});
  await expect(read(skin, 2)).rejects.toThrow('Asset unavailable');
  expect(JSON.parse(await read(rent, 1))).toEqual({draft:'B'});
});
