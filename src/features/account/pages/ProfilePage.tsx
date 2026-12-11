import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  Mail,
  ShieldAlert,
  Upload,
  UserRound,
} from "lucide-react";
import {
  PLAN_LABEL,
  deleteAccount,
  loadUserFiles,
  planOf,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Scrim } from "../components/AccountDialog";
import { Notice } from "../components/AccountNotice";
import { SettingsCard } from "../components/SettingsCard";
import { S, SettingsFrame } from "../components/SettingsFrame";

const AVATAR_BUCKET = "avatars";

const handleFrom = (email: string | null | undefined) =>
  (email ?? "").split("@")[0]?.replace(/[^a-z0-9._-]/gi, "") ?? "";

export function ProfilePage({ onBack, onNavigate }: PageProps) {
  const { session, profile, displayName, updateProfileFields } = useAuth();
  const email = profile?.email ?? session?.user.email ?? "";
  const initial = (displayName || email || "P").trim().charAt(0).toUpperCase();
  const plan = planOf(profile?.plan);

  const [name, setName] = useState(profile?.full_name ?? displayName ?? "");
  const [username, setUsername] = useState(
    profile?.username ?? handleFrom(email),
  );
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [fileCount, setFileCount] = useState<number | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.full_name ?? displayName ?? "");
    setUsername(profile?.username ?? handleFrom(profile?.email ?? email));
    setAvatarUrl(profile?.avatar_url ?? "");
  }, [
    profile?.full_name,
    profile?.username,
    profile?.avatar_url,
    profile?.email,
    displayName,
    email,
  ]);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadUserFiles(supabase, session.user.id)
      .then((rows) => {
        if (alive) setFileCount(rows.length);
      })
      .catch((err: unknown) => {
        if (alive)
          setStatsError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await updateProfileFields({
        full_name: name.trim() || null,
        username: username.trim() || null,
      });
      setState("saved");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/username/i.test(message)) {
        // Migration 0023 not applied yet: keep the name editable instead of failing whole.
        try {
          await updateProfileFields({ full_name: name.trim() || null });
          setState("saved");
          setError(
            "Name saved. Run migration 0023 to save the username and photo.",
          );
          return;
        } catch {
          /* fall through to the original error */
        }
      }
      setState("idle");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const pickAvatar = (withCamera: boolean) => {
    const input = fileInput.current;
    if (!input) return;
    if (withCamera) input.setAttribute("capture", "user");
    else input.removeAttribute("capture");
    input.click();
  };

  const uploadAvatar = async (file: File) => {
    if (!supabase || !session) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("That image is larger than 5 MB.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const ext =
        file.type === "image/png"
          ? "png"
          : file.type === "image/webp"
            ? "webp"
            : "jpg";
      const path = `${session.user.id}/avatar-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw new Error(uploadError.message);
      const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
      await updateProfileFields({ avatar_url: data.publicUrl });
      setAvatarUrl(data.publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const runDelete = async () => {
    if (!supabase || deleteWord !== "DELETE") return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteAccount(supabase);
      await supabase.auth.signOut();
      window.location.assign("/");
    } catch (err) {
      setDeleteBusy(false);
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <SettingsFrame
      active="Account"
      initial={initial}
      teamTarget={
        profile?.account_type === "enterprise" ? "company-settings" : null
      }
      onBack={onBack}
      onNavigate={onNavigate}
    >
      <header style={{ marginBottom: "22px" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "23px",
            fontWeight: 700,
            letterSpacing: "-0.01em",
          }}
        >
          Account
        </h1>
        <p style={{ margin: "6px 0 0", fontSize: "13px", color: S.muted }}>
          Your profile, sign-in email and account status.
        </p>
      </header>

      <SettingsCard
        icon={<UserRound size={16} strokeWidth={1.8} />}
        title="Profile"
        description="How you appear to your team and on shared work."
        footer={
          <>
            <span style={{ fontSize: "12.5px", color: S.muted }}>
              {state === "saved"
                ? "Saved."
                : "Your name shows on shared projects and comments."}
            </span>
            <button
              type="button"
              onClick={save}
              disabled={state === "saving"}
              style={{
                ...primaryButton,
                opacity: state === "saving" ? 0.6 : 1,
              }}
            >
              <Check size={14} />{" "}
              {state === "saving" ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <div
          style={{
            display: "flex",
            gap: "16px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div style={{ position: "relative", flex: "0 0 auto" }}>
            <div
              aria-hidden="true"
              style={{
                width: "72px",
                height: "72px",
                borderRadius: "50%",
                background: "#E8622C",
                color: "#FFFFFF",
                display: "grid",
                placeItems: "center",
                fontSize: "28px",
                fontWeight: 700,
                overflow: "hidden",
              }}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                initial
              )}
            </div>
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                right: "-2px",
                bottom: "2px",
                width: "22px",
                height: "22px",
                borderRadius: "50%",
                background: S.accent,
                border: `2px solid ${S.card}`,
                display: "grid",
                placeItems: "center",
                color: "#FFFFFF",
              }}
            >
              <Camera size={11} />
            </span>
          </div>

          <div style={{ flex: 1, minWidth: "180px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: "15px", fontWeight: 600 }}>
                {name.trim() || displayName || "Your name"}
              </span>
              <span style={pill}>{PLAN_LABEL[plan]}</span>
            </div>
            <p
              style={{ margin: "4px 0 0", fontSize: "12.5px", color: S.muted }}
            >
              @{username.trim() || handleFrom(email)}
              {email ? ` · ${email}` : ""}
            </p>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: S.faint }}>
              JPG, PNG or WebP, up to 5 MB.
            </p>
          </div>

          <div style={{ display: "flex", gap: "8px", marginLeft: "auto" }}>
            <button
              type="button"
              onClick={() => pickAvatar(false)}
              disabled={uploading}
              style={outlineButton}
            >
              <Upload size={14} /> {uploading ? "Uploading…" : "Upload"}
            </button>
            <button
              type="button"
              onClick={() => pickAvatar(true)}
              disabled={uploading}
              style={outlineButton}
            >
              <Camera size={14} /> Camera
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose a profile image"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadAvatar(file);
            }}
            style={{ display: "none" }}
          />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "16px",
            marginTop: "18px",
            paddingTop: "18px",
            borderTop: `1px solid ${S.divider}`,
          }}
        >
          <label style={{ display: "grid", gap: "6px" }}>
            <span style={fieldLabel}>Display name</span>
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setState("idle");
              }}
              style={textInput}
              placeholder="Your name"
            />
          </label>
          <label style={{ display: "grid", gap: "6px" }}>
            <span style={fieldLabel}>Username</span>
            <span
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: S.input,
                border: `1px solid ${S.border}`,
                borderRadius: "9px",
                padding: "0 10px",
                height: "38px",
              }}
            >
              <span
                aria-hidden="true"
                style={{ color: S.faint, fontSize: "13px" }}
              >
                @
              </span>
              <input
                value={username}
                onChange={(event) => {
                  setUsername(
                    event.target.value
                      .replace(/[^a-z0-9._-]/gi, "")
                      .toLowerCase(),
                  );
                  setState("idle");
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: S.text,
                  fontFamily: "inherit",
                  fontSize: "13px",
                }}
                placeholder="username"
              />
            </span>
          </label>
        </div>
        {error && (
          <div style={{ marginTop: "14px" }}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        icon={<Mail size={16} strokeWidth={1.8} />}
        title="Email"
        description="Used to sign in, for receipts and for account alerts."
        action={
          <button
            type="button"
            onClick={() => onNavigate("account-settings")}
            style={outlineButton}
          >
            Change email
          </button>
        }
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: "13px", flex: 1, minWidth: "180px" }}>
            {email || "—"}
          </span>
          <span style={okPill}>Sign-in email</span>
        </div>
      </SettingsCard>

      <SettingsCard
        icon={<ShieldAlert size={16} strokeWidth={1.8} />}
        title="Account status"
        description="Your usage on this account."
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: "16px",
          }}
        >
          <Stat
            label="Files processed"
            value={fileCount === null ? "…" : String(fileCount)}
          />
          <Stat
            label="Credits used this month"
            value={String(profile?.credits_used ?? 0)}
          />
          <Stat
            label="Account type"
            value={
              profile?.account_type
                ? profile.account_type === "enterprise"
                  ? "Company account"
                  : "Personal account"
                : "—"
            }
          />
        </div>
        {statsError && (
          <div style={{ marginTop: "12px" }}>
            <Notice tone="error">{statsError}</Notice>
          </div>
        )}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            justifyContent: "space-between",
            flexWrap: "wrap",
            marginTop: "18px",
            paddingTop: "16px",
            borderTop: `1px solid ${S.divider}`,
          }}
        >
          <span style={{ fontSize: "12.5px", color: S.muted }}>
            Deleting your account removes your profile, files and billing
            history for good.
          </span>
          <button
            type="button"
            onClick={() => {
              setDeleteOpen(true);
              setDeleteWord("");
              setDeleteError(null);
            }}
            style={{
              ...outlineButton,
              color: "#FCA5A5",
              borderColor: "rgba(248,113,113,0.4)",
            }}
          >
            Delete account
          </button>
        </div>
      </SettingsCard>

      {deleteOpen && (
        <Scrim onClose={() => setDeleteOpen(false)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
            Delete your account?
          </p>
          <p style={{ margin: 0, fontSize: "12.5px", color: S.muted }}>
            This permanently deletes your account and all of your data. Type
            DELETE to confirm.
          </p>
          <input
            value={deleteWord}
            onChange={(event) => setDeleteWord(event.target.value)}
            placeholder="DELETE"
            aria-label="Type DELETE to confirm"
            autoFocus
            style={textInput}
          />
          {deleteError && <Notice tone="error">{deleteError}</Notice>}
          <div
            style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}
          >
            <button
              type="button"
              style={{ ...outlineButton, height: "36px" }}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteWord !== "DELETE" || deleteBusy}
              onClick={runDelete}
              style={{
                ...primaryButton,
                background: "#B91C1C",
                opacity: deleteWord !== "DELETE" || deleteBusy ? 0.5 : 1,
              }}
            >
              {deleteBusy ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </Scrim>
      )}
    </SettingsFrame>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p style={{ margin: 0, fontSize: "12px", color: S.muted }}>{label}</p>
      <p style={{ margin: "4px 0 0", fontSize: "17px", fontWeight: 600 }}>
        {value}
      </p>
    </div>
  );
}

const fieldLabel = { fontSize: "12.5px", color: S.muted } as const;

const textInput = {
  height: "38px",
  borderRadius: "9px",
  border: `1px solid ${S.border}`,
  background: S.input,
  color: S.text,
  padding: "0 10px",
  fontFamily: "inherit",
  fontSize: "13px",
  outline: "none",
  width: "100%",
} as const;

const outlineButton = {
  display: "inline-flex",
  alignItems: "center",
  gap: "7px",
  height: "34px",
  padding: "0 12px",
  borderRadius: "9px",
  border: `1px solid ${S.border}`,
  background: "transparent",
  color: S.text,
  fontFamily: "inherit",
  fontSize: "12.5px",
  fontWeight: 500,
  cursor: "pointer",
} as const;

const primaryButton = {
  display: "inline-flex",
  alignItems: "center",
  gap: "7px",
  height: "36px",
  padding: "0 16px",
  borderRadius: "9px",
  border: "none",
  background: S.accent,
  color: "#FFFFFF",
  fontFamily: "inherit",
  fontSize: "12.5px",
  fontWeight: 600,
  cursor: "pointer",
} as const;

const pill = {
  padding: "2px 8px",
  borderRadius: "999px",
  background: "rgba(255,255,255,0.07)",
  color: "#C9C9D2",
  fontSize: "11px",
  fontWeight: 600,
} as const;

const okPill = {
  padding: "3px 9px",
  borderRadius: "999px",
  background: S.okBg,
  color: S.okText,
  fontSize: "11px",
  fontWeight: 600,
  border: "1px solid rgba(61,220,151,0.35)",
} as const;
