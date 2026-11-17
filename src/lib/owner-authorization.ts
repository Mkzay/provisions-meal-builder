type SessionLike = {
  user?: {
    ownerName?: string | null;
    name?: string | null;
  } | null;
} | null | undefined;

export function getSessionOwner(session: SessionLike): string | null {
  const owner = session?.user?.ownerName ?? session?.user?.name;
  const normalized = owner?.trim();
  return normalized || null;
}
