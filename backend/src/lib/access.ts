/** Check if an authenticated user can access a resource owned by a rep. */
export function canAccessRep(auth: { role: string; repId?: string | null }, ownerRepId: string | null | undefined): boolean {
  if (auth.role === 'admin') {
    return true;
  }
  if (ownerRepId !== undefined && ownerRepId !== null && ownerRepId === auth.repId) {
    return true;
  }
  return false;
}