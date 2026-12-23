import {scoreAgencyPair} from './agencyMatchME04.js';
// Display candidates from the same authenticated listing set as the existing dashboard.
// This is discovery only; every mutation re-reads both rows and evaluates the server engine.
export function collaborationCandidates(listings, actorId) {
  if (!actorId) return [];
  const active = [...new Map((listings || []).filter(s=>s?.id && s.ownerId && s.status==='active' && s.legalHold!==true && s.legal_hold!==true && s.ownerActive!==false && s.owner_active!==false && s.ownerIsApprovedAgent===true && s.agencyNetworkConsent===true && ['wanted','offer'].includes(s.listingType)).map(s=>[s.id,s])).values()];
  const groups = new Map();
  for (const offer of active.filter(s=>s.listingType==='offer')) {
    if (!groups.has(offer.category)) groups.set(offer.category,{all:[],own:[]});
    const group=groups.get(offer.category);
    group.all.push(offer);
    if(offer.ownerId===actorId)group.own.push(offer);
  }
  const pairs=[];
  for (const request of active.filter(s=>s.listingType==='wanted')) {
    const group=groups.get(request.category);
    const candidates=(request.ownerId===actorId?group?.all:group?.own)||[];
    for (const offer of candidates) {
      if (request.ownerId===offer.ownerId || ![request.ownerId,offer.ownerId].includes(actorId)) continue;
      const verdict=scoreAgencyPair(request,offer);
      if (verdict.eligible===true) pairs.push({request,offer,...verdict});
    }
  }
  return pairs.sort((a,b)=>(b.rankIndex??0)-(a.rankIndex??0)||String(a.request.id).localeCompare(String(b.request.id))||String(a.offer.id).localeCompare(String(b.offer.id)));
}
