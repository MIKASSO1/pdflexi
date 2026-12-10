export type WorkspaceHandle = {
  goWorkspace: (name: string, msg?: string) => void;
  loadFileForEdit: (f: File) => void;
};

export type WorkspaceProps = {
  activeTool: string | null;
  fileName: string;
  setFileName: (n: string) => void;
  setView: (v: string) => void;
  initialFile?: File | null;
  initialMsg?: string;
  onConsumed?: () => void;
  onLogout?: () => void;
  /** False for a signed-out visitor using the free tools in a guest session. */
  signedIn?: boolean;
  /** Guests: PRO tools, saving and history open the sign-in sheet over the editor. */
  onRequireSignIn?: (reason: "pro" | "save") => void;
};
