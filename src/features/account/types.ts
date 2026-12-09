import type { ViewName } from "../../app/router";

export type PageProps = {
  onBack: () => void;
  onNavigate: (view: ViewName) => void;
};

export type SettingsSection = { id: string; label: string; icon: string };
