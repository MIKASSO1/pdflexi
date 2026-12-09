import { useEffect, useState } from "react";
import { loadNotifications, loadUserFiles } from "../../lib/accountData";
import { supabase } from "../../lib/supabaseClient";
import type { AuthContextValue } from "../auth/authTypes";
import type { ViewName } from "../../app/router";

// Live counts for the account menu badges: unread notifications and saved files.
export function useNotifications(auth: AuthContextValue, view: ViewName) {
  const { session } = auth;
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [recentFileCount, setRecentFileCount] = useState(0);
  // The menu badge must be a real count: it is re-read from the user's own rows
  // whenever the session changes or the account pages are left.
  useEffect(() => {
    if (!supabase || !session) {
      setUnreadNotifications(0);
      setRecentFileCount(0);
      return;
    }
    let active = true;
    loadNotifications(supabase, session.user.id)
      .then((rows) => {
        if (active)
          setUnreadNotifications(rows.filter((row) => !row.read).length);
      })
      .catch(() => {
        if (active) setUnreadNotifications(0);
      });
    loadUserFiles(supabase, session.user.id)
      .then((files) => {
        if (active) setRecentFileCount(files.length);
      })
      .catch(() => {
        if (active) setRecentFileCount(0);
      });
    return () => {
      active = false;
    };
  }, [session?.user.id, view]);
  return { unreadNotifications, recentFileCount };
}

export type NotificationsState = ReturnType<typeof useNotifications>;
