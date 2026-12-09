import type { Session } from "@supabase/supabase-js";
import type { Profile } from "../authTypes";

type UserMeta = {
  full_name?: string;
  name?: string;
  avatar_url?: string;
  picture?: string;
  preferred_username?: string;
};

function metadataOf(session: Session | null): UserMeta {
  return (session?.user.user_metadata ?? {}) as UserMeta;
}

export function displayNameOf(
  session: Session | null,
  profile: Profile | null,
): string | null {
  const meta = metadataOf(session);
  const candidates = [
    profile?.full_name,
    meta.full_name,
    meta.name,
    meta.preferred_username,
    session?.user.email?.split("@")[0],
  ];
  for (const value of candidates) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed) return trimmed;
  }
  return null;
}

export function avatarUrlOf(session: Session | null): string | null {
  const meta = metadataOf(session);
  const url = meta.avatar_url || meta.picture;
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : null;
}
