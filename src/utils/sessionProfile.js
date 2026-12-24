// Derived only from the current authenticated session, never a separate stored role.
export function sessionProfile(user) {
  if (!user) return null;
  return {
    id:
      user.backendId ||
      user.id ||
      user.uid ||
      "",
    phone:
      user.phone || "",
    displayName:
      user.displayName ||
      user.fullName ||
      "",
    fullName:
      user.fullName ||
      user.displayName ||
      "",
    accountType:
      user.accountType ||
      "user",
    systemRole:
      user.systemRole ||
      "user",
    agencyStatus:
      user.agencyStatus ||
      "none",
    agencyName:
      user.agencyName ||
      "",
    agentName:
      user.agentName ||
      "",
    agencyCity:
      user.agencyCity ||
      "",
    agencyAddress:
      user.agencyAddress ||
      "",
    agencyLicenseNumber:
      user.agencyLicenseNumber ||
      "",
    backendAuth: true,
  };
}
