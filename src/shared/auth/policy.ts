type GoogleEmail = { email: string; emailVerified: boolean };

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function roleForGoogleEmail(identity: GoogleEmail, allowlist = "") {
  const email = normalizeEmail(identity.email);
  const allowed = email !== "" && allowlist.split(",").some((entry) => normalizeEmail(entry) === email);
  return identity.emailVerified && allowed ? "admin" : "user";
}

export function hasAdminAccess(
  user: (GoogleEmail & { role: unknown }) | null,
  allowlist?: string,
) {
  return user?.role === "admin" && roleForGoogleEmail(user, allowlist) === "admin";
}
