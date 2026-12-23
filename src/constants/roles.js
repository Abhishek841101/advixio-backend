export const ROLE_SUPERADMIN = "superadmin";
export const ROLE_SUPPLIER = "supplier";
export const ROLE_SALESPERSON = "salesperson";

export const STAFF_ROLES = [
  ROLE_SUPERADMIN,
  ROLE_SUPPLIER,
  ROLE_SALESPERSON,
];

// Only superadmin creates, assigns, bulk uploads, and manages the CRM team.
export const SUPERADMIN_ROLES = [ROLE_SUPERADMIN];

// Supplier is read-only. Superadmin and salesperson can update status/notes.
export const STATUS_EDITOR_ROLES = [ROLE_SUPERADMIN, ROLE_SALESPERSON];

// Team management can never create or promote another superadmin.
export const MANAGEABLE_ROLES = [ROLE_SUPPLIER, ROLE_SALESPERSON];

// Only active salespeople can receive assigned leads.
export const ASSIGNABLE_ROLES = [ROLE_SALESPERSON];

// Roles that require a linked supplier account.
export const SUPPLIER_SCOPED_ROLES = [ROLE_SUPPLIER, ROLE_SALESPERSON];
