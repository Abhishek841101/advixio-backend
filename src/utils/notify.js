import Admin from "../models/Admin.js";
import User from "../models/User.js";
import Notification from "../models/Notification.js";
import {
  ROLE_SALESPERSON,
  ROLE_SUPERADMIN,
  ROLE_SUPPLIER,
} from "../constants/roles.js";

const STATUS_LABELS = {
  new: "New",
  cnr_1: "No answer 1",
  cnr_2: "No answer 2",
  cnr_3: "No answer 3",
  not_reachable: "Not reachable",
  switch_off: "Switched off",
  details_shared: "Details shared",
  office_visit: "Office visit",
  interest: "Interested",
  payment_done: "Payment done",
};

const idOf = (value) =>
  value && typeof value === "object" ? value._id : value;

const trimText = (value, max) =>
  String(value || "")
    .trim()
    .slice(0, max);

const recipientKey = (source, id) => `${source}:${String(id)}`;

const isValidObjectId = (id) =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ||
  Boolean(id && typeof id === "object" && /^[a-f\d]{24}$/i.test(String(id)));

const actorKey = (actor) =>
  actor?._id
    ? `${actor.isMarketplaceUser ? "user" : "admin"}:${String(actor._id)}`
    : "";

/** Never let a notification failure break the lead action that triggered it. */
async function saveNotifications(docs) {
  if (!docs.length) return;
  try {
    await Notification.insertMany(docs, { ordered: false });
  } catch (error) {
    console.error("Notification save failed:", error.message);
  }
}

/**
 * Who should see an event on a lead, following the CRM visibility rules:
 * superadmins see everything, salespeople only their assigned leads, and
 * suppliers only their own supplier's leads. The person who made the change
 * is not notified about their own action.
 */
async function leadRecipients({ lead, actor }) {
  const found = new Map();
  const add = (source, id, role) => {
    if (!id || !isValidObjectId(id)) return;
    const key = recipientKey(source, id);
    if (actor && key === actorKey(actor)) return;
    if (!found.has(key)) found.set(key, { source, id, role });
  };

  const supplierId = idOf(lead?.supplier);
  const assigneeId = idOf(lead?.assignedTo);

  const [superadmins, supplierAdmins, supplierUser, assignee] = await Promise.all([
    Admin.find({ role: ROLE_SUPERADMIN, isActive: true })
      .select("_id")
      .lean(),
    supplierId
      ? Admin.find({ role: ROLE_SUPPLIER, supplier: supplierId, isActive: true })
          .select("_id")
          .lean()
      : [],
    supplierId ? User.findOne({ _id: supplierId, isActive: true }).select("_id").lean() : null,
    assigneeId
      ? Admin.findOne({ _id: assigneeId, role: ROLE_SALESPERSON, isActive: true })
          .select("_id")
          .lean()
      : null,
  ]);

  superadmins.forEach((admin) => add("admin", admin._id, ROLE_SUPERADMIN));
  if (assignee) add("admin", assignee._id, ROLE_SALESPERSON);
  supplierAdmins.forEach((admin) => add("admin", admin._id, ROLE_SUPPLIER));
  if (supplierUser) add("user", supplierUser._id, ROLE_SUPPLIER);

  return [...found.values()];
}

/** Create one notification per eligible recipient for a lead activity event. */
export async function notifyLeadActivity({
  event,
  lead,
  actor,
  status,
  note,
}) {
  if (!lead?._id) return;

  const recipients = await leadRecipients({ lead, actor });
  if (!recipients.length) return;

  const buyer = trimText(lead.buyerName || "Buyer", 80);
  const href = `/admin/leads/${String(lead._id)}`;
  const actorName = trimText(actor?.name || "", 100);
  let title = "";
  let body = "";

  if (event === "lead_created") {
    title = `New lead: ${buyer}`;
    body = [
      trimText(lead.productName || "", 80),
      trimText(lead.city || "", 60),
      trimText(lead.source || "", 40),
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (event === "lead_assigned") {
    title = `Lead assigned: ${buyer}`;
    body = lead.assignedTo?.name
      ? `Assigned to ${trimText(lead.assignedTo.name, 80)}.`
      : "Lead assignment updated.";
  } else if (event === "lead_status") {
    title = `Lead status updated: ${buyer}`;
    body = `${STATUS_LABELS[status] || trimText(status, 40) || "Updated"}${actorName ? ` by ${actorName}` : ""}.`;
  } else if (event === "lead_note") {
    title = `New note on: ${buyer}`;
    body = `${actorName ? `${actorName}: ` : ""}${trimText(note, 300)}`;
  } else if (event === "lead_updated") {
    title = `Lead updated: ${buyer}`;
    body = `Lead details or follow-up plan changed${actorName ? ` by ${actorName}` : ""}.`;
  } else {
    return;
  }

  const docs = recipients.map((recipient) => ({
    recipient: recipient.id,
    recipientSource: recipient.source,
    recipientRole: recipient.role,
    type: event,
    lead: lead._id,
    href,
    title,
    body,
    actorName,
  }));

  await saveNotifications(docs);
}

/** Summarise a bulk lead import for superadmins and the salespeople who got leads. */
export async function notifyBulkLeads({
  distribution = [],
  supplierDoc,
  actor,
}) {
  const supplierName = trimText(
    supplierDoc?.companyName || supplierDoc?.name || "Supplier",
    100
  );
  const actorKeyId = actorKey(actor);
  const docs = [];

  const superadmins = await Admin.find({
    role: ROLE_SUPERADMIN,
    isActive: true,
  })
    .select("_id")
    .lean();

  superadmins.forEach((admin) => {
    if (`admin:${String(admin._id)}` === actorKeyId) return;
    docs.push({
      recipient: admin._id,
      recipientSource: "admin",
      recipientRole: ROLE_SUPERADMIN,
      type: "lead_bulk",
      lead: null,
      href: "/admin/leads",
      title: "Bulk leads uploaded",
      body: `New leads imported for ${supplierName}. Open All Leads to review.`,
      actorName: trimText(actor?.name || "", 100),
    });
  });

  distribution.forEach((person) => {
    const count = Number(person.count) || 0;
    if (!count || !person._id) return;
    if (`admin:${String(person._id)}` === actorKeyId) return;
    docs.push({
      recipient: person._id,
      recipientSource: "admin",
      recipientRole: ROLE_SALESPERSON,
      type: "lead_bulk",
      lead: null,
      href: "/admin/leads",
      title: `${count} new lead${count === 1 ? "" : "s"} assigned`,
      body: `${count} lead${count === 1 ? "" : "s"} uploaded for ${supplierName}.`,
      actorName: trimText(actor?.name || "", 100),
    });
  });

  await saveNotifications(docs);
}
