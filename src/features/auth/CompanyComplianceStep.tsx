import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabaseClient";

export type TaxonomyRow = {
  id: number;
  parent_id: number | null;
  slug: string;
  name: string;
  status: "supported" | "forbidden";
  sort_order: number;
};

export const WORK_AREAS = ["Contracts", "Invoices", "Reports", "Forms"];
export const PRODUCT_SLOTS = 3;

type Props = {
  companyName: string;
  onCompanyName: (value: string) => void;
  mainIndustry: string;
  onMainIndustry: (value: string) => void;
  subIndustry: string;
  onSubIndustry: (value: string) => void;
  otherMain: string;
  onOtherMain: (value: string) => void;
  otherSub: string;
  onOtherSub: (value: string) => void;
  products: string[];
  onProduct: (index: number, value: string) => void;
  website: string;
  onWebsite: (value: string) => void;
  phone: string;
  onPhone: (value: string) => void;
  taxId: string;
  onTaxId: (value: string) => void;
  work: string[];
  onToggleWork: (value: string) => void;
  workOther: string;
  onWorkOther: (value: string) => void;
  workOtherActive: boolean;
  onWorkOtherActive: (value: boolean) => void;
};

// The selectable list is the database's own supported taxonomy: a forbidden
// category is never rendered as an option, so it cannot be "chosen" by mistake.
export default function CompanyComplianceStep(props: Props) {
  const {
    companyName, onCompanyName,
    mainIndustry, onMainIndustry,
    subIndustry, onSubIndustry,
    otherMain, onOtherMain,
    otherSub, onOtherSub,
    products, onProduct,
    website, onWebsite,
    phone, onPhone,
    taxId, onTaxId,
    work, onToggleWork,
    workOther, onWorkOther,
    workOtherActive, onWorkOtherActive,
  } = props;

  const [rows, setRows] = useState<TaxonomyRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const otherMainRef = useRef<HTMLInputElement>(null);
  const otherSubRef = useRef<HTMLInputElement>(null);
  const workRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      setLoadError("The industry list could not load because this build has no Supabase key.");
      return;
    }
    setLoading(true);
    setLoadError(null);
    const { data, error } = await supabase
      .from("industry_taxonomy")
      .select("id,parent_id,slug,name,status,sort_order")
      .order("sort_order", { ascending: true });
    if (error) {
      setLoading(false);
      setLoadError("We could not load the industry list. Check your connection and try again.");
      return;
    }
    setRows((data ?? []) as TaxonomyRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (mainIndustry === "other") otherMainRef.current?.focus();
  }, [mainIndustry]);

  useEffect(() => {
    if (subIndustry === "other") otherSubRef.current?.focus();
  }, [subIndustry]);

  useEffect(() => {
    if (workOtherActive) workRef.current?.focus();
  }, [workOtherActive]);

  const mains = useMemo(
    () => (rows ?? []).filter((row) => row.parent_id === null && row.status === "supported" && row.slug !== "other"),
    [rows],
  );

  const subs = useMemo(() => {
    const main = (rows ?? []).find((row) => row.parent_id === null && row.slug === mainIndustry);
    if (!main) return [];
    return (rows ?? []).filter(
      (row) => row.parent_id === main.id && row.status === "supported" && row.slug !== "other",
    );
  }, [rows, mainIndustry]);

  const subChosen = subs.find((row) => row.slug === subIndustry);

  return (
    <div className="authCompanyForm">
      <label className="authField">
        <span className="authLabel">Company name</span>
        <input
          className="authInput"
          type="text"
          value={companyName}
          onChange={(event) => onCompanyName(event.target.value)}
          placeholder="Enter your company name"
          maxLength={80}
          autoComplete="organization"
          data-autofocus
        />
      </label>

      <fieldset className="authGroup">
        <legend className="authLabel">Main industry</legend>
        {loading && (
          <div className="authChipSkeleton" aria-hidden="true">
            <span /><span /><span /><span /><span />
          </div>
        )}
        {loadError && (
          <p className="authFieldError" role="alert">
            {loadError}{" "}
            <button type="button" className="authInlineLink" onClick={() => void load()}>
              Retry
            </button>
          </p>
        )}
        {!loading && !loadError && (
          <div className="authChips">
            {mains.map((row) => (
              <button
                key={row.slug}
                type="button"
                className="authChip"
                aria-pressed={mainIndustry === row.slug}
                onClick={() => {
                  onMainIndustry(mainIndustry === row.slug ? "" : row.slug);
                  onSubIndustry("");
                  onOtherSub("");
                }}
              >
                {row.name}
              </button>
            ))}
            <button
              type="button"
              className="authChip authChip--other"
              aria-pressed={mainIndustry === "other"}
              aria-expanded={mainIndustry === "other"}
              onClick={() => {
                onMainIndustry(mainIndustry === "other" ? "" : "other");
                onSubIndustry("");
                if (mainIndustry === "other") onOtherMain("");
              }}
            >
              Other
            </button>
          </div>
        )}
        {mainIndustry === "other" && (
          <label className="authField authField--tight">
            <span className="authLabel">Your main industry</span>
            <input
              ref={otherMainRef}
              className="authInput"
              type="text"
              value={otherMain}
              onChange={(event) => onOtherMain(event.target.value)}
              placeholder="e.g. Space logistics"
              maxLength={80}
            />
          </label>
        )}
      </fieldset>

      {mainIndustry && mainIndustry !== "other" && (
        <fieldset className="authGroup">
          <legend className="authLabel">
            Sub-industry
            {subChosen ? <span className="authLegendNote"> · {subChosen.name}</span> : null}
          </legend>
          {subs.length === 0 ? (
            <p className="authHint">No sub-industries are published for this main industry yet.</p>
          ) : (
            <div className="authChips">
              {subs.map((row) => (
                <button
                  key={row.slug}
                  type="button"
                  className="authChip"
                  aria-pressed={subIndustry === row.slug}
                  onClick={() => {
                    onSubIndustry(subIndustry === row.slug ? "" : row.slug);
                    onOtherSub("");
                  }}
                >
                  {row.name}
                </button>
              ))}
              <button
                type="button"
                className="authChip authChip--other"
                aria-pressed={subIndustry === "other"}
                aria-expanded={subIndustry === "other"}
                onClick={() => {
                  onSubIndustry(subIndustry === "other" ? "" : "other");
                  if (subIndustry === "other") onOtherSub("");
                }}
              >
                Other
              </button>
            </div>
          )}
          {subIndustry === "other" && (
            <label className="authField authField--tight">
              <span className="authLabel">Your exact sub-industry</span>
              <input
                ref={otherSubRef}
                className="authInput"
                type="text"
                value={otherSub}
                onChange={(event) => onOtherSub(event.target.value)}
                placeholder="e.g. Refrigerated storage"
                maxLength={80}
              />
            </label>
          )}
        </fieldset>
      )}

      {(mainIndustry === "other" || subIndustry === "other") && (
        <p className="authHint">Custom classifications are reviewed by a person before approval.</p>
      )}

      <fieldset className="authGroup">
        <legend className="authLabel">Top products or services</legend>
        <p className="authHint">Declare up to three, using the names you trade under.</p>
        <div className="authProductList">
          {Array.from({ length: PRODUCT_SLOTS }, (_, index) => (
            <label key={index} className="authField authField--tight">
              <span className="authLabel">Product or service {index + 1}</span>
              <input
                className="authInput"
                type="text"
                value={products[index] ?? ""}
                onChange={(event) => onProduct(index, event.target.value)}
                placeholder={index === 0 ? "e.g. Organic cotton shirts" : "Optional"}
                maxLength={120}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="authGroup">
        <legend className="authLabel">Verification details</legend>
        <p className="authHint">Used to verify the company before it is approved.</p>
        <label className="authField authField--tight">
          <span className="authLabel">Website</span>
          <input
            className="authInput"
            type="url"
            value={website}
            onChange={(event) => onWebsite(event.target.value)}
            placeholder="https://company.com"
            maxLength={120}
            inputMode="url"
          />
        </label>
        <label className="authField authField--tight">
          <span className="authLabel">Phone</span>
          <input
            className="authInput"
            type="tel"
            value={phone}
            onChange={(event) => onPhone(event.target.value)}
            placeholder="+1 555 0100"
            maxLength={32}
            inputMode="tel"
          />
        </label>
        <label className="authField authField--tight">
          <span className="authLabel">Commercial registration or tax ID</span>
          <input
            className="authInput"
            type="text"
            value={taxId}
            onChange={(event) => onTaxId(event.target.value)}
            placeholder="Registration number"
            maxLength={40}
          />
        </label>
      </fieldset>

      <div className="authGroup" role="group" aria-label="What do you work with most?">
        <span className="authLabel">What do you work with most?</span>
        <div className="authChips">
          {WORK_AREAS.map((item) => (
            <button
              key={item}
              type="button"
              className="authChip"
              aria-pressed={work.includes(item)}
              onClick={() => onToggleWork(item)}
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            className="authChip authChip--other"
            aria-pressed={workOtherActive}
            aria-expanded={workOtherActive}
            onClick={() => onWorkOtherActive(!workOtherActive)}
          >
            Other
          </button>
        </div>
        {workOtherActive && (
          <label className="authField authField--tight">
            <span className="authLabel">Your field</span>
            <input
              ref={workRef}
              className="authInput"
              type="text"
              value={workOther}
              onChange={(event) => onWorkOther(event.target.value)}
              placeholder="e.g. Purchase orders"
              maxLength={80}
            />
          </label>
        )}
      </div>
    </div>
  );
}
