import type React from "react";
import type { AuthContextValue } from "../auth/authTypes";
import type { AuthFlowState } from "../auth/useAuthFlow";
import type { PlanState } from "../billing/PlanProvider";
import type { ChromeState } from "./useChrome";
import type { ViewName } from "../../app/router";
import type { ThemeState } from "../../ui/ThemeProvider";
import type { planOf } from "../../lib/accountData";

export type PlanPage = "homepage" | "how" | "privacy" | "terms" | "why-private";

// What every chrome builder reads: the shell's units plus the values it derived.
export type ShellElementsInput = {
  view: ViewName;
  baseView: ViewName;
  lastPageViewRef: React.MutableRefObject<PlanPage>;
  activeTool: string | null;
  profilePlan: ReturnType<typeof planOf>;
  theme: ThemeState;
  plan: PlanState;
  chrome: ChromeState;
  flow: AuthFlowState;
  auth: AuthContextValue;
  isLoggedIn: boolean;
  isWorkspaceAdmin: boolean;
  setChat: (value: string) => void;
  freeOpen: boolean;
  setFreeOpen: (value: boolean) => void;
  proOpen: boolean;
  setProOpen: (value: boolean) => void;
  unreadNotifications: number;
  recentFileCount: number;
  navTo: (v: ViewName) => void;
  handleUserClick: () => void;
  handleToolClick: (tool: { en: string; more?: boolean; id?: number }) => void;
  goWorkspace: (name: string, msg?: string) => void;
  signOut: () => Promise<void>;
  navigateHomepage: () => void;
};
