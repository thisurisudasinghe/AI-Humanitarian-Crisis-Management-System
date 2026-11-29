export const RoleNames = {
  Citizen: "Citizen",
  EmergencyCoordinator: "EmergencyCoordinator",
  CaseManager: "CaseManager",
  LogisticsManager: "LogisticsManager",
  ShelterAdmin: "ShelterAdmin",
  VolunteerCoordinator: "VolunteerCoordinator",
  Volunteer: "Volunteer",
  DonorOfficer: "DonorOfficer",
  PartnerOfficer: "PartnerOfficer",
  SystemAdmin: "SystemAdmin",
  Donor: "Donor"
} as const;

export type RoleName = (typeof RoleNames)[keyof typeof RoleNames];

/** Public purposes a user may select. The server validates this allowlist. */
export const PublicPurposes = ["citizen", "volunteer", "donor"] as const;
export type PublicPurpose = (typeof PublicPurposes)[number];

export const PublicPurposeRoles: Record<PublicPurpose, RoleName> = {
  citizen: RoleNames.Citizen,
  volunteer: RoleNames.Volunteer,
  donor: RoleNames.Donor
};

export const AllRoles: RoleName[] = Object.values(RoleNames);

/** Roles that use the staff/operations workspace. Public participant roles are excluded. */
export const StaffRoles: RoleName[] = [
  RoleNames.EmergencyCoordinator,
  RoleNames.CaseManager,
  RoleNames.LogisticsManager,
  RoleNames.ShelterAdmin,
  RoleNames.VolunteerCoordinator,
  RoleNames.DonorOfficer,
  RoleNames.PartnerOfficer,
  RoleNames.SystemAdmin
];

export const PublicPortalRoles: RoleName[] = [
  RoleNames.Citizen,
  RoleNames.Volunteer,
  RoleNames.Donor
];

export function hasAnyRole(roles: readonly string[], allowed: readonly string[]): boolean {
  return roles.some((role) => allowed.includes(role));
}

export function hasRole(roles: readonly string[], role: string): boolean {
  return roles.includes(role);
}

export function isStaff(roles: readonly string[]): boolean {
  return hasAnyRole(roles, StaffRoles);
}

export function isPublicPortalUser(roles: readonly string[]): boolean {
  return !isStaff(roles) && hasAnyRole(roles, PublicPortalRoles);
}

/** Landing route that matches the roles returned by the identity API. */
export function homePathForRoles(roles: readonly string[]): string {
  return isStaff(roles) ? "/operations" : "/dashboard";
}

/**
 * Validates an internal-only post-login redirect target. Returns `null` for
 * anything that is not a same-origin absolute path so callers can fall back to
 * the role-appropriate landing route.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 512) return null;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("://")) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Checks a post-login redirect against the roles held by the signed-in user.
 * Routes without a dedicated role guard remain open; protected modules use the
 * same allowlists as their AuthGuard so a crafted `next` value cannot bypass
 * the role-based workspace.
 */
export function canOpenPath(roles: readonly string[], path: string): boolean {
  const [pathname] = path.split("?");
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const covers = (prefix: string) =>
    normalized === prefix || normalized.startsWith(`${prefix}/`);

  if (covers("/admin")) return hasAnyRole(roles, [RoleNames.SystemAdmin]);
  if (covers("/operations")) {
    if (covers("/operations/forecast")) {
      return hasAnyRole(roles, [
        RoleNames.SystemAdmin,
        RoleNames.EmergencyCoordinator,
        RoleNames.PartnerOfficer
      ]);
    }
    if (covers("/operations/map")) {
      return hasAnyRole(roles, [
        RoleNames.LogisticsManager,
        RoleNames.ShelterAdmin,
        RoleNames.VolunteerCoordinator,
        RoleNames.EmergencyCoordinator,
        RoleNames.SystemAdmin
      ]);
    }
    return hasAnyRole(roles, StaffRoles);
  }
  if (covers("/volunteers")) {
    return hasAnyRole(roles, [
      RoleNames.Volunteer,
      RoleNames.VolunteerCoordinator,
      RoleNames.EmergencyCoordinator,
      RoleNames.SystemAdmin
    ]);
  }
  if (covers("/resources")) {
    return hasAnyRole(roles, [
      RoleNames.LogisticsManager,
      RoleNames.EmergencyCoordinator,
      RoleNames.SystemAdmin
    ]);
  }
  if (covers("/shelters")) {
    return hasAnyRole(roles, [
      RoleNames.ShelterAdmin,
      RoleNames.EmergencyCoordinator,
      RoleNames.SystemAdmin
    ]);
  }
  if (covers("/donations")) {
    return hasAnyRole(roles, [
      RoleNames.SystemAdmin,
      RoleNames.DonorOfficer,
      RoleNames.EmergencyCoordinator,
      RoleNames.PartnerOfficer
    ]);
  }
  if (covers("/reports") || covers("/kpis")) {
    return hasAnyRole(roles, [
      RoleNames.SystemAdmin,
      RoleNames.EmergencyCoordinator,
      RoleNames.PartnerOfficer
    ]);
  }
  if (covers("/my-reports") || covers("/portal/citizen")) {
    return hasAnyRole(roles, [RoleNames.Citizen]);
  }
  if (covers("/portal/volunteer")) {
    return hasAnyRole(roles, [RoleNames.Volunteer]);
  }
  if (covers("/portal/donor")) {
    return hasAnyRole(roles, [RoleNames.Donor]);
  }
  if (covers("/volunteer")) {
    return hasAnyRole(roles, [RoleNames.Volunteer]);
  }
  return true;
}
