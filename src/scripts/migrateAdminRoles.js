import Admin from "../models/Admin.js";
import { ROLE_SALESPERSON, ROLE_SUPPLIER } from "../constants/roles.js";

/**
 * One-time migration from the old CRM role names.
 * manager  -> supplier (view-only for the linked supplier)
 * agent    -> salesperson (assigned leads under the linked supplier)
 */
export const migrateAdminRoles = async () => {
  const result = await Admin.updateMany(
    { role: "manager" },
    { $set: { role: ROLE_SUPPLIER } },
    { runValidators: false }
  );

  const salespersonResult = await Admin.updateMany(
    { role: "agent" },
    { $set: { role: ROLE_SALESPERSON } },
    { runValidators: false }
  );

  const migrated =
    (result.modifiedCount || 0) + (salespersonResult.modifiedCount || 0);

  if (migrated > 0) {
    console.log(
      `✅ Migrated ${result.modifiedCount || 0} manager account(s) to supplier and ${salespersonResult.modifiedCount || 0} agent account(s) to salesperson.`
    );
  }

  return {
    managerToSupplier: result.modifiedCount || 0,
    agentToSalesperson: salespersonResult.modifiedCount || 0,
  };
};
