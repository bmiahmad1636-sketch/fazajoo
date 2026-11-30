/** Experimental ranking policy. Weights are product hypotheses, not calibrated probabilities.
 * No hard condition is ever relaxed by weight. Preferences not explicitly soft in the
 * current UI remain hard/review conditions. All weights sum to 100. */
const table={
 parking:     {contract:35,physical:40,features:15,context:10},
 storage:     {contract:30,physical:40,features:20,context:10},
 warehouse:   {contract:25,physical:50,features:15,context:10},
 shop:        {contract:35,physical:40,features:15,context:10},
 land:        {contract:25,physical:40,features:20,context:15},
 residential: {contract:40,physical:30,features:20,context:10},
 villa:       {contract:30,physical:35,features:25,context:10},
 garden:      {contract:30,physical:40,features:20,context:10},
 other:       {contract:30,physical:30,features:15,context:25},
};
export const CATEGORY_WEIGHTS=Object.freeze(Object.fromEntries(Object.entries(table).map(([k,v])=>[k,Object.freeze(v)])));
export const RANKING_POLICY=Object.freeze({version:'ME02-candidate.1',preferenceWeight:0.20,budgetHeadroomWeight:0.10});
export function groupFor(code){
 if(/^(?:rental-term|financial-mode|rent-|lease-deposit|security-hold|special-transaction)/.test(code))return 'contract';
 if(/^(?:feature:|land-(?:crops|waterSources|agriFacilities|irrigation)|garden-water)/.test(code))return 'features';
 if(/^(?:category|listing-|distinct-|request-active|offer-active|city|structured-|profile|free-text|.*permit-review|.*legal-review|other-space-manual-review|request-.*-missing|.*legal-hold)/.test(code))return 'context';
 return 'physical';
}
