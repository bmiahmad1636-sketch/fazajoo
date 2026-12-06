'use strict';

// Called under the existing per-chat advisory lock and row lock.
// Established conversations retain their previous behavior. The owner replying
// is acceptance; hiding/deleting the intro does not reset the stored flag.
function nextIntroPending({ chat, senderId, hasMessages }) {
  const requester = senderId === chat.requester_id;
  if (chat.intro_pending === true && requester) {
    throw Object.assign(new Error('پیام اولیه ارسال شده است. برای ادامه گفتگو منتظر پاسخ طرف مقابل باشید.'), {
      status: 409, code: 'CONTACT_AWAITING_REPLY',
    });
  }
  return requester && !hasMessages;
}
module.exports = { nextIntroPending };
