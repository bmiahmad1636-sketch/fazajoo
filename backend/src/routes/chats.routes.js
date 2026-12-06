const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const {
  sendMessageRateLimit,
  agencyStartRateLimit,
  contactPreviewRateLimit,
} = require("../middleware/chatRateLimit.middleware");
const controller = require("../controllers/chats.controller");

const router = express.Router();

router.use(requireAuth);

router.get("/", controller.list);
router.get("/unread-count", controller.unreadCount);
router.get("/admission/:spaceId", contactPreviewRateLimit, controller.contactPreview);
router.get("/:id/legal-status", controller.legalStatus);
router.post("/", agencyStartRateLimit, controller.createOrGet);
router.get("/:id", controller.getOne);
router.get("/:id/messages", controller.messages);
router.post(
  "/:id/messages",
  sendMessageRateLimit,
  controller.send
);
router.delete("/:id/messages/:messageId", controller.deleteForAll);
router.delete("/:id/messages/:messageId/for-me", controller.hideForMe);
router.post("/:id/read", controller.markRead);
router.post("/:id/archive", controller.setArchive);

module.exports = router;
