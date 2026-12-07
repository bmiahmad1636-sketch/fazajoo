const express = require('express');
const rateLimit = require('express-rate-limit');
const {pool} = require('../db/pool');
const {withAgencyContactTransaction} = require('../services/agencyContactME04B.cjs');
const {ensureTrustSafetySchema,getBlockStatus} = require('../services/trustSafety.service');
const {ensureChatSchema} = require('../controllers/chats.controller');
const service = require('../services/agencyCollaborationME04B2.cjs');
const router = express.Router();
const limiter = rateLimit({windowMs:60000,limit:12,standardHeaders:'draft-7',legacyHeaders:false,keyGenerator:req=>String(req.user.id),handler:(_req,res)=>res.status(429).json({ok:false,message:'تعداد درخواست‌های همکاری زیاد است. کمی بعد تلاش کنید.'})});
function execute(fn, mutating=false) {
  return async (req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      if(mutating){await ensureChatSchema();await ensureTrustSafetySchema();}
      const result=await withAgencyContactTransaction(pool,run=>fn(run,req));
      return res.json({ok:true,...result});
    } catch(e) {
      const status = e.status || (e.code==='42P01'?503:['40P01','40001'].includes(e.code)?409:500);
      if(status===500) console.error('ME04B2 collaboration error:',e.code||'unknown');
      return res.status(status).json({ok:false,message:e.status?e.message:status===503?'بخش همکاری هنوز آماده نشده است.':status===409?'وضعیت تغییر کرده است. دوباره تلاش کنید.':'عملیات همکاری انجام نشد.'});
    }
  };
}
router.get('/',execute(async(run,req)=>({items:await service.list(run,req.user.id)})));
router.post('/',limiter,execute((run,req)=>service.propose(run,req.user.id,req.body?.requestId,req.body?.offerId,getBlockStatus),true));
router.post('/:id/decision',limiter,execute((run,req)=>service.decide(run,req.user.id,req.params.id,req.body?.action,getBlockStatus),true));
module.exports=router;
