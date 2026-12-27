const storage=require("./storage.service");
const {fail}=require("./enforcementE2E05.cjs");
const types=["national_card_front","national_card_back","business_license"];

function proof(userId,docs) {
  return types.map(type=>{
    let doc=docs[type];
    if(typeof doc==="string")try{doc=JSON.parse(doc);}catch{return null;}
    const prefix=`agency-documents/${userId}/${type}/`;
    if(typeof doc?.key!=="string"||!doc.key.startsWith(prefix)||
       !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpe?g|png|webp)$/i.test(doc.key.slice(prefix.length)))return null;
    return {key:doc.key};
  });
}
async function check(userId,docs) {
  const files=proof(userId,docs);
  if(!files.every(Boolean))fail(422,"سه تصویر معتبر مربوط به همین حساب لازم است.");
  for(const documentRecord of files){
    let file;
    try {
      file=await storage.getAgencyDocument({userId,documentRecord});
      if(!file?.body||!/^image\/(?:jpeg|png|webp)$/i.test(file.contentType)||!(Number(file.contentLength)>0))
        fail(422,"فایل مدرک قابل تأیید نیست.");
    } catch(e) {
      if([404,422].includes(e.statusCode))fail(422,"فایل مدرک موجود یا معتبر نیست.");
      fail(503,"بررسی مدارک فعلاً ممکن نیست. دوباره تلاش کنید.");
    } finally {file?.body?.destroy?.();}
  }
}
module.exports={proof,check};
