import {expect,it} from 'vitest';
import {analysisPeriodLabel,spendingComparisonText} from '../shared/spending-comparison';

it('names full months and preserves the days in a partial comparison',()=>{
  expect(analysisPeriodLabel('2026-11-01','2026-11-30')).toBe('Nov 2026');
  expect(analysisPeriodLabel('2026-10-01','2026-10-10')).toBe('Oct 1–10, 2026');
});

it('shows currency once per group and handles a category with no previous spending',()=>{
  const [cad]=spendingComparisonText({from:'2026-09-01',to:'2026-09-30',currencies:[
    {currency:'CAD',currentMinor:14000,previousMinor:4000,changes:[
      {category:'Food',currentMinor:10000,previousMinor:4000,deltaMinor:6000},
      {category:'Supplies',currentMinor:4000,previousMinor:0,deltaMinor:4000},
    ]},
  ]});
  expect(cad).toMatchObject({currency:'CAD',current:'$140.00',previous:'$40.00',changes:[
    {category:'Food',amounts:'$100.00 vs $40.00',change:'Up 150%',difference:'$60.00 more'},
    {category:'Supplies',amounts:'$40.00 vs $0.00',change:'Up $40.00',difference:null},
  ]});
});
