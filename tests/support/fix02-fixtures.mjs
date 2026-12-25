import {makeLandAttributes, LAND_OFFER_DEFAULT} from '../../src/utils/landOffer.js';
import {writeLandRental} from '../../src/utils/landRental.js';
import {makeParkingAttributes,PARKING_OFFER_DEFAULT} from '../../src/utils/parkingOffer.js';
import {writeParkingRequestDetails} from '../../src/utils/parkingRequestDetails.js';
import {makeStorageAttributes,STORAGE_OFFER_DEFAULT} from '../../src/utils/storageOffer.js';
import {writeWarehouseRequest} from '../../src/utils/warehouseRequest.js';
import {makeGardenAttributes,GARDEN_OFFER_DEFAULT} from '../../src/utils/gardenOffer.js';
import {writeGardenRequest} from '../../src/utils/gardenRequest.js';
import {makeVillaAttributes,VILLA_OFFER_DEFAULT} from '../../src/utils/villaOffer.js';
import {writeVillaRequest} from '../../src/utils/villaRequest.js';
import { OTHER_OFFER_DEFAULT } from '../../src/utils/otherOffer.js';
import { SHOP_OFFER_DEFAULT } from '../../src/utils/shopOffer.js';
import { RESIDENTIAL_OFFER_DEFAULT } from '../../src/utils/residentialOffer.js';

const offer = {
  rentalTerm:'long', longRateUnit:'month', financialMode:'deposit_rent',
  longMonthlyRentRial:'18000000', longDepositRial:'250000000'
};
const request = {
  rentalTerm:'long', longRateUnit:'month', financialMode:'deposit_rent',
  maxRentRial:'20000000', maxDepositRial:'300000000', minArea:'100', maxArea:'700'
};
const villaDetails={capacity:6, bedrooms:2, pool:false, parking:true};
const listings = {
  land: [
    {landOffer:{...LAND_OFFER_DEFAULT,...offer,landType:'agricultural',
      allowedPurposes:['agriculture'],accessRoad:'asphalt'}},
    {landRental:{...request,primaryPurpose:'agriculture'}}
  ],
  parking: [
    {parkingOffer:{...PARKING_OFFER_DEFAULT,...offer,vehicleUsage:'car',
      cover:'covered',access:'anytime',parkingStyle:'independent'}},
    {parkingRequestDetails:{...request,cover:'covered',minArea:'16',maxArea:'24'}}
  ],
  storage: [
    {storageOffer:{...STORAGE_OFFER_DEFAULT,...offer,spaceType:'indoor',
      allowedPurposes:['personal'],access:'24h'}},
    {warehouseRequest:{...request,purpose:'personal'}}
  ],
  garden: [
    {gardenOffer:{...GARDEN_OFFER_DEFAULT,gardenType:'orchard',accessRoad:'asphalt',
      allowedPurposes:['recreation'],financialMode:'deposit_rent',depositRial:offer.longDepositRial}},
    {gardenRequest:{...request,purpose:'hobby',longFinancialMode:'deposit_rent',
      maxDeposit:request.maxDepositRial,maxBudget:request.maxRentRial,pricePeriod:'monthly'}}
  ],
  villa: [
    {villaOffer:{...VILLA_OFFER_DEFAULT,...offer,accommodationType:'villa',privacy:'private'},villaDetails},
    {villaRequest:{...request,accommodationType:'villa',guests:2,maxBudget:request.maxRentRial,
      maxDeposit:request.maxDepositRial,pricePeriod:'monthly'}}
  ],
  warehouse: [{industrialOffer:offer},{shedRequest:request}],
  other: [
    {otherOffer:{...OTHER_OFFER_DEFAULT,...offer}},
    {otherRequest:{...request,maxMonthlyRentRial:request.maxRentRial}}
  ],
  shop: [
    {shopOffer:{...SHOP_OFFER_DEFAULT,...offer,transferType:'rent'}},
    {shopRequest:{...request,transferType:'rent'}}
  ],
  residential: [
    {residentialOffer:{...RESIDENTIAL_OFFER_DEFAULT,...offer},
      residentialDetails:{deposit:offer.longDepositRial,monthlyRent:offer.longMonthlyRentRial}},
    {residentialRequest:{rentalTerm:'long',paymentType:'both',
      deposit:request.maxDepositRial,monthlyRent:request.maxRentRial}}
  ]
};

// Populate just one category and one side. Using unrelated financing must fail.
export function draft(category,wanted) {
  const values = listings[category][wanted ? 1 : 0];
  return {category,listingType:wanted?'wanted':'offer',...structuredClone(values),
    price:category==='garden' && !wanted ? offer.longMonthlyRentRial : '',
    priceType:'monthly'};
}

const attributes = {
  land:f=>makeLandAttributes(f.landOffer),
  parking:f=>makeParkingAttributes(f.parkingOffer),
  storage:f=>makeStorageAttributes(f.storageOffer),
  garden:f=>makeGardenAttributes(f.gardenOffer),
  villa:f=>makeVillaAttributes(f.villaOffer,f.villaDetails)
};
const descriptions = {
  land:f=>writeLandRental(f.landRental),
  parking:f=>writeParkingRequestDetails(f.parkingRequestDetails,'car',''),
  storage:f=>writeWarehouseRequest('',f.warehouseRequest),
  garden:f=>writeGardenRequest(f.gardenRequest),
  villa:f=>writeVillaRequest(f.villaRequest)
};

export function listing(category,wanted=false) {
  const form=draft(category,wanted);
  const number=Object.keys(listings).indexOf(category)*2+(wanted?2:1);
  return {
    id:'00000000-0000-4000-8000-'+String(number).padStart(12,'0'),
    ownerId:'11111111-1111-4111-8111-111111111111',
    category, listingType:form.listingType, title:'فضای نمونه '+category, city:'شهرضا',
    area:category==='parking' ? (wanted?16:20) : (wanted?100:625),
    createdAt:'2026-12-19T13:00:00.000Z', status:'active',
    price:wanted?20000000:18000000, priceType:'monthly',
    phoneVisible:false, phone:'09998880101', agencyNetworkConsent:true,
    imageUrls:['/fazajoo-logo.png','/favicon.svg'], imageUrl:'/fazajoo-logo.png',
    description:wanted?descriptions[category](form):'آگهی نمونه برای بررسی',
    spaceAttributes:wanted?null:attributes[category](form),
    ...(category==='villa'?{villaDetails:{...villaDetails}}:{})
  };
}
export const agent={uid:'a',id:'a',accountType:'agent',agencyStatus:'approved'};
