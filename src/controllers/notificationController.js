import Notification from "../models/Notification.js";

const isObjectId = (id) =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

const recipientFilter = (req) => ({
  recipient: req.admin?._id,
  recipientSource: req.authType === "supplier_user" ? "user" : "admin",
});

/** GET /api/notifications?limit=20 */
export const getNotifications = async (req, res) => {
  try {
    const parsed = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 1), 50)
      : 20;
    const filter = recipientFilter(req);

    const [data, unread] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .select("type title body href lead actorName readAt createdAt")
        .lean(),
      Notification.countDocuments({ ...filter, readAt: null }),
    ]);

    return res.status(200).json({ success: true, data, unread });
  } catch (error) {
    console.error("Get notifications error:", error);
    return res.status(500).json({ success: false, message: "Unable to load notifications." });
  }
};

/** PATCH /api/notifications/:id/read */
export const markNotificationRead = async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notification ID." });
    }

    const filter = recipientFilter(req);
    const notification = await Notification.findOneAndUpdate(
      { ...filter, _id: req.params.id, readAt: null },
      { $set: { readAt: new Date() } },
      { new: true }
    ).lean();

    if (!notification) {
      return res.status(404).json({ success: false, message: "Notification not found." });
    }

    const unread = await Notification.countDocuments({ ...filter, readAt: null });
    return res.status(200).json({ success: true, unread });
  } catch (error) {
    console.error("Mark notification read error:", error);
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
};

/** PATCH /api/notifications/read-all */
export const markAllNotificationsRead = async (req, res) => {
  try {
    const filter = recipientFilter(req);
    await Notification.updateMany(
      { ...filter, readAt: null },
      { $set: { readAt: new Date() } }
    );
    return res.status(200).json({ success: true, unread: 0 });
  } catch (error) {
    console.error("Mark all notifications read error:", error);
    return res.status(500).json({ success: false, message: "Unable to update notifications." });
  }
};
