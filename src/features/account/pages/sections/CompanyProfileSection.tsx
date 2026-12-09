import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Field } from "../../components/AccountField";
import {
  SaveBar,
  SectionHeading,
  settingsError,
} from "../../components/SettingsLayout";
import {
  BORDER,
  MUTED,
  ghostButtonStyle,
  inputStyle,
} from "../../components/accountStyles";

const FALLBACK_TIMEZONES = [
  "UTC",
  "Africa/Casablanca",
  "Africa/Cairo",
  "Europe/Paris",
  "Europe/London",
  "America/New_York",
  "Asia/Dubai",
  "Asia/Riyadh",
];

const TIMEZONE_OPTIONS: string[] = (() => {
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  try {
    const list = intl.supportedValuesOf?.("timeZone");
    if (list && list.length > 0) return list;
  } catch {
    /* older engines fall through to the short list */
  }
  return FALLBACK_TIMEZONES;
})();

export function CompanyProfileSection() {
  const { session, profile, updateProfileFields } = useAuth();
  const [name, setName] = useState(profile?.company_name ?? "");
  const [website, setWebsite] = useState(profile?.company_website ?? "");
  const [country, setCountry] = useState(profile?.company_country ?? "");
  const [timezone, setTimezone] = useState(profile?.timezone ?? "");
  const [logoVersion, setLogoVersion] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.company_name ?? "");
    setWebsite(profile?.company_website ?? "");
    setCountry(profile?.company_country ?? "");
    setTimezone(profile?.timezone ?? "");
  }, [
    profile?.id,
    profile?.company_name,
    profile?.company_website,
    profile?.company_country,
    profile?.timezone,
  ]);

  const timezoneChoices =
    timezone && !TIMEZONE_OPTIONS.includes(timezone)
      ? [timezone, ...TIMEZONE_OPTIONS]
      : TIMEZONE_OPTIONS;

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const cleanWebsite = website.trim();
      await updateProfileFields({
        company_name: name.trim() || null,
        company_website: cleanWebsite
          ? /^https?:\/\//i.test(cleanWebsite)
            ? cleanWebsite
            : `https://${cleanWebsite}`
          : null,
        company_country: country.trim() || null,
        timezone: timezone || null,
      });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!supabase || !session) {
      setError("Sign in again to change the logo.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Choose a PNG, JPG, WebP or SVG image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Keep the logo under 2 MB.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const extension = (file.name.split(".").pop() || "png").toLowerCase();
      const path = `${session.user.id}/logo.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("company-logos")
        .upload(path, file, { upsert: true, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage
        .from("company-logos")
        .getPublicUrl(path);
      await updateProfileFields({ company_logo_url: data.publicUrl });
      setLogoVersion((value) => value + 1);
    } catch (err) {
      setError(settingsError(err));
    }
    setUploading(false);
  };

  const logoUrl = profile?.company_logo_url
    ? `${profile.company_logo_url}${profile.company_logo_url.includes("?") ? "&" : "?"}v=${logoVersion}`
    : null;
  const initials = (name || profile?.email || "C")
    .trim()
    .slice(0, 1)
    .toUpperCase();

  return (
    <Card>
      <SectionHeading
        title="Company profile"
        hint="Shown on invoices and across your workspace."
      />
      <div style={{ display: "grid", gap: "16px" }}>
        <div
          style={{
            display: "flex",
            gap: "14px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              width: "64px",
              height: "64px",
              borderRadius: "14px",
              border: `1px solid ${BORDER}`,
              background: "#0F0F14",
              display: "grid",
              placeItems: "center",
              overflow: "hidden",
              fontSize: "24px",
              fontWeight: 700,
              color: "#C4B5FD",
            }}
          >
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Company logo"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              initials
            )}
          </span>
          <div style={{ display: "grid", gap: "6px" }}>
            <label
              style={{
                ...ghostButtonStyle,
                display: "inline-flex",
                cursor: uploading ? "wait" : "pointer",
                opacity: uploading ? 0.7 : 1,
              }}
            >
              {uploading ? "Uploading…" : "Upload logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                disabled={uploading}
                onChange={(event) => {
                  void uploadLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
                style={{ display: "none" }}
              />
            </label>
            <span style={{ fontSize: "11.5px", color: MUTED }}>
              Square PNG, JPG, WebP or SVG, up to 2 MB.
            </span>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gap: "14px",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <Field label="Company name">
            <input
              style={inputStyle}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              placeholder="Acme Ltd."
            />
          </Field>
          <Field label="Website">
            <input
              style={inputStyle}
              value={website}
              onChange={(event) => {
                setWebsite(event.target.value);
                setSaved(false);
              }}
              placeholder="acme.com"
              inputMode="url"
            />
          </Field>
          <Field label="Country">
            <input
              style={inputStyle}
              value={country}
              onChange={(event) => {
                setCountry(event.target.value);
                setSaved(false);
              }}
              placeholder="Morocco"
            />
          </Field>
          <Field label="Timezone">
            <select
              style={inputStyle}
              value={timezone}
              onChange={(event) => {
                setTimezone(event.target.value);
                setSaved(false);
              }}
            >
              <option value="">Not set</option>
              {timezoneChoices.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <SaveBar
          busy={busy}
          saved={saved}
          error={error}
          onSave={() => void save()}
        />
      </div>
    </Card>
  );
}
