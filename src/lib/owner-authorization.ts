type SessionLike = {
  user?: {
    id?: string | null;
    ownerName?: string | null;
    name?: string | null;
  } | null;
} | null | undefined;

/**
 * The signed-in account. `userId` (users.id) is what every query filters on.
 * `ownerName` is a display label only: two accounts may share a label and still
 * never see each other's data.
 */
export interface Account {
  userId: number;
  ownerName: string;
}

export function getSessionOwner(session: SessionLike): string | null {
  const owner = session?.user?.ownerName ?? session?.user?.name;
  const normalized = owner?.trim();
  return normalized || null;
}

export function getSessionAccount(session: SessionLike): Account | null {
  const ownerName = getSessionOwner(session);
  const rawId = session?.user?.id;
  if (!ownerName || typeof rawId !== "string" || !/^\d{1,15}$/.test(rawId)) return null;
  const userId = Number(rawId);
  return userId > 0 ? { userId, ownerName } : null;
}
