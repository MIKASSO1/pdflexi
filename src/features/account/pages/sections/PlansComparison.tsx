import { useState } from "react";
import type { ViewName } from "../../../../app/router";
import type { PlanId } from "../../../../lib/accountData";
import { PRICING, creditsPrice, usd } from "../../../pages/shared";

const PRO_CREDIT_OPTIONS = [
  1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000, 15000, 20000, 25000, 30000,
];

const FAQS = [
  {
    q: "How do credits work?",
    a: "Free tools (Merge, Split, Compress) cost 0 credits and have no daily limit. Advanced AI tools cost credits: most cost 1 credit per use, heavy tools like Detect Forgery and Compare Contracts cost 2. Free gives you +3 credits per day for advanced tools. Pro gives you +500 credits per month. Teams and Enterprise let you choose how many tokens to buy for the month in the dropdown. Your balance is always visible.",
  },
  {
    q: "Do credits expire?",
    a: "Yes. Unused credits expire at the end of your cycle. On Free, +3 credits reset every day, so there is always a fresh allowance tomorrow. Your balance is always visible, so you always know what is left.",
  },
  {
    q: "Can I cancel?",
    a: "Yes, cancel anytime. You keep your paid plan until the end of your cycle, then you go back to Free (for Pro) or to Pro / Free (for Teams). No hidden fees, no lock-in. Pro has a 7-day money-back guarantee.",
  },
  {
    q: "Do my files stay private on paid plans?",
    a: "Yes. Local is the default for all plans. Your files stay on your device. Cloud — a specialized external service — is only used if you give explicit prior consent for that task. Silence is not consent. If you refuse, no upload happens.",
  },
  {
    q: "What happens when my credits run out?",
    a: "Advanced tools wait until your next cycle — on Free they reset every day. You can also upgrade to Pro for +500 credits per month. Free tools (Merge, Split, Compress) cost 0 credits and keep working with no daily limit. We never charge you silently.",
  },
];

const CSS = `
.billPlanToggle { display: inline-flex; background: #14141B; border: 1px solid #2A2A36; border-radius: 10px; padding: 3px; }
.billPlanToggleBtn { padding: 7px 16px; border-radius: 8px; border: none; background: transparent; color: #A1A1AA; font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; }
.billPlanToggleBtn.isOn { background: #2A2A36; color: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,0.4); }
.billPlanToggleBtn:focus-visible, .billPlanAction:focus-visible, .billPlanFaqBtn:focus-visible, .billPlanFootLink:focus-visible, .billPlanCreditSelect:focus-visible { outline: 2px solid #7C3AED; outline-offset: 2px; }
.billPlanSave { text-align: center; font-size: 11px; color: #C7C7D1; margin-top: 6px; }
.billPlanGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: stretch; margin-top: 18px; }
.billPlanCard { min-width: 0; background: #16161D; border: 1px solid #2A2A36; border-radius: 18px; padding: 22px 20px; display: flex; flex-direction: column; }
.billPlanCard.isFeatured { border: 2px solid #7C3AED; background: #171226; box-shadow: 0 18px 44px rgba(124,58,237,0.22); padding: 21px 19px; }
.billPlanName { font-size: 22px; font-weight: 800; color: #F5F5F7; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; margin: 0; }
.billPlanBadge { font-size: 9px; font-weight: 800; letter-spacing: 0.05em; color: #FFFFFF; background: #7C3AED; border-radius: 999px; padding: 3px 8px; }
.billPlanPrice { margin-top: 10px; font-size: 24px; font-weight: 700; color: #FFFFFF; letter-spacing: -0.02em; line-height: 1.15; }
.billPlanPrice small { font-size: 13px; font-weight: 500; color: #A1A1AA; letter-spacing: 0; }
.billPlanNote { font-size: 12px; color: #A1A1AA; margin-top: 6px; min-height: 18px; }
.billPlanCreditPick { position: relative; margin-bottom: 10px; }
.billPlanCreditSelect { width: 100%; box-sizing: border-box; appearance: none; -webkit-appearance: none; border: 1px solid #2E2E3E; background: #101017; border-radius: 10px; color: #F5F5F7; font-family: inherit; font-size: 12px; font-weight: 600; padding: 9px 30px 9px 11px; cursor: pointer; }
.billPlanCreditSelect:hover { border-color: #3E3E52; }
.billPlanCreditChev { position: absolute; right: 11px; top: 15px; font-size: 11px; color: #A1A1AA; pointer-events: none; }
.billPlanCreditNote { margin-top: 6px; font-size: 11px; color: #A1A1B2; text-align: center; letter-spacing: 0.01em; }
.billPlanFeaturesLabel { font-size: 12px; font-weight: 700; color: #E5E7EB; margin-top: 16px; }
.billPlanFeatures { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.billPlanFeatures li { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.45; color: #C7C7D1; }
.billPlanCheck { flex-shrink: 0; width: 18px; height: 18px; border-radius: 999px; display: grid; place-items: center; font-size: 10px; background: #232330; color: #A1A1AA; margin-top: 1px; }
.isFeatured .billPlanCheck { background: #2A1B4D; color: #C4B5FD; }
.billPlanActions { margin-top: auto; padding-top: 18px; }
.billPlanAction { width: 100%; height: 42px; padding: 0 16px; display: flex; align-items: center; justify-content: center; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; box-sizing: border-box; font-family: inherit; }
.billPlanAction.starter { background: transparent; border: 1px solid #3A3A48; color: #F5F5F7; }
.billPlanAction.core { border: none; background: linear-gradient(90deg,#7C3AED,#2563EB); color: #FFFFFF; box-shadow: 0 8px 20px rgba(124,58,237,0.28); }
.billPlanAction.pro { background: #2563EB; border: none; color: #FFFFFF; }
.billPlanAction.enterprise { background: transparent; border: 1px solid #6B6B7B; color: #F5F5F7; }
.billPlanAction:disabled { background: transparent; border: 1px solid #2A2A36; color: #A1A1AA; box-shadow: none; cursor: default; }
.billPlanSection { margin-top: 26px; }
.billPlanSteps { background: linear-gradient(135deg,#1A1430,#101828); border: 1px solid #2A2350; border-radius: 16px; padding: 20px; }
.billPlanStepsTitle { font-size: 14px; font-weight: 800; color: #F5F5F7; text-align: center; }
.billPlanStepsGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
.billPlanStepCard { background: #16161D; border: 1px solid #2A2A36; border-radius: 12px; padding: 14px; text-align: center; }
.billPlanStepTitle { font-size: 12px; font-weight: 700; color: #F5F5F7; margin-top: 6px; }
.billPlanStepText { font-size: 11px; color: #A1A1AA; margin-top: 4px; line-height: 1.5; }
.billPlanStepsFoot { font-size: 11px; color: #A1A1AA; text-align: center; margin-top: 10px; }
.billPlanKnowTitle { font-size: 16px; font-weight: 800; color: #F5F5F7; text-align: center; }
.billPlanKnowGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.billPlanKnowCard { background: #16161D; border: 1px solid #2A2A36; border-radius: 14px; padding: 16px; display: flex; gap: 10px; align-items: flex-start; }
.billPlanKnowLabel { font-size: 13px; font-weight: 700; color: #F5F5F7; }
.billPlanKnowText { font-size: 12px; color: #A1A1AA; margin-top: 3px; line-height: 1.5; }
.billPlanFoot { font-size: 12px; color: #A1A1AA; text-align: center; margin-top: 18px; line-height: 1.6; }
.billPlanFootLink { cursor: pointer; text-decoration: underline; color: #E5E7EB; background: none; border: none; padding: 0; font: inherit; }
.billPlanFaqTitle { font-size: 20px; font-weight: 800; color: #F5F5F7; margin: 0; }
.billPlanFaqLead { font-size: 13px; color: #A1A1AA; margin-top: 6px; }
.billPlanFaqList { margin-top: 18px; display: flex; flex-direction: column; gap: 8px; }
.billPlanFaq { background: #16161D; border: 1px solid #2A2A36; border-radius: 12px; overflow: hidden; }
.billPlanFaq.isOpen { background: #1E1E28; }
.billPlanFaqBtn { width: 100%; text-align: left; background: transparent; border: none; padding: 14px 16px; font-size: 13px; color: #F5F5F7; font-weight: 600; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 12px; font-family: inherit; }
.billPlanFaqChev { font-size: 12px; color: #A1A1AA; flex-shrink: 0; }
.billPlanFaqAnswer { font-size: 12px; color: #C7C7D1; padding: 0 16px 14px; line-height: 1.6; }
@media (max-width: 760px) {
  .billPlanGrid, .billPlanStepsGrid, .billPlanKnowGrid { grid-template-columns: minmax(0, 1fr); }
  .billPlanName { font-size: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .billPlanAction, .billPlanCreditSelect { transition: none; }
}
`;

export function PlansComparison({
  currentPlan,
  onNavigate,
}: {
  currentPlan: PlanId;
  onNavigate: (view: ViewName) => void;
}) {
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">(
    "monthly",
  );
  const [proCredits, setProCredits] = useState<number>(PRO_CREDIT_OPTIONS[0]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const monthly = billingPeriod === "monthly";
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const coreMonthly = PRICING.pro.monthly;
  const corePrice = monthly ? coreMonthly : PRICING.pro.yearlyMonthly;
  const creditsFor = (credits: number) =>
    monthly
      ? creditsPrice(credits)
      : round2(creditsPrice(credits) * (1 - PRICING.yearlyDiscount));
  const proMonthly = creditsPrice(proCredits);
  const proPrice = creditsFor(proCredits);
  const proYearlyTotal = round2(proPrice * 12);
  const proYearlySaving = round2(proMonthly * 12 - proYearlyTotal);
  const coreYearlyTotal = round2(corePrice * 12);
  const coreYearlySaving = round2(coreMonthly * 12 - corePrice * 12);
  const priceNote = (yearlyTotal: number, saving: number) =>
    monthly
      ? "Billed monthly • Cancel anytime"
      : `Billed ${usd(yearlyTotal)} / year • Save ${usd(saving)} / year`;

  const cards = [
    {
      id: "starter" as const,
      plan: "free" as PlanId,
      name: "Starter",
      price: "Free",
      per: "",
      note: "",
      label: "What is included",
      features: [
        "200 credits/month",
        "All tools unlocked",
        "Up to 100 MB per file",
        "10 files at a time",
        "AI chat & summaries",
        "No card required",
      ],
      action: "Your Current Plan",
    },
    {
      id: "core" as const,
      plan: "core" as PlanId,
      name: "Core",
      price: usd(corePrice),
      per: "/ month",
      note: priceNote(coreYearlyTotal, coreYearlySaving),
      label: "Everything in Starter, plus:",
      features: [
        "500 credits/month + 1,000 bonus once",
        "Up to 250 MB per file",
        "50 files at a time",
        "Priority processing",
        "Larger AI chat limits",
      ],
      action: "Upgrade to Core",
    },
    {
      id: "pro" as const,
      plan: "professional" as PlanId,
      name: "Pro",
      price: usd(proPrice),
      per: "/ month",
      note: priceNote(proYearlyTotal, proYearlySaving),
      label: "Everything in Core, plus:",
      features: [
        `${proCredits.toLocaleString("en-US")} credits/month, shared by the team`,
        "Up to 1 GB per file",
        "200 files at a time",
        "Team workspace",
        "Priority support",
      ],
      action: "Upgrade to Pro",
    },
    {
      id: "enterprise" as const,
      plan: "enterprise" as PlanId,
      name: "Enterprise",
      price: "Custom",
      per: "",
      note: "Custom credits & limits",
      label: "What is included",
      features: [
        "Custom credits & limits",
        "SSO & advanced security",
        "Private deployment options",
        "Dedicated support",
        "Custom contracts & invoicing",
        "and much more",
      ],
      action: "Contact sales",
    },
  ];

  return (
    <section aria-label="Plans" lang="en" dir="ltr">
      <style>{CSS}</style>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div
          className="billPlanToggle"
          role="group"
          aria-label="Billing period"
        >
          <button
            type="button"
            aria-pressed={monthly}
            onClick={() => setBillingPeriod("monthly")}
            className={`billPlanToggleBtn${monthly ? " isOn" : ""}`}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={!monthly}
            onClick={() => setBillingPeriod("yearly")}
            className={`billPlanToggleBtn${!monthly ? " isOn" : ""}`}
          >
            Yearly
          </button>
        </div>
      </div>
      <div className="billPlanSave">Save up to 20% with yearly</div>
      <div className="billPlanGrid">
        {cards.map((card) => {
          const isCurrent = card.plan === currentPlan;
          return (
            <div
              key={card.id}
              className={`billPlanCard${card.id === "core" ? " isFeatured" : ""}`}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <h2 className="billPlanName">{card.name}</h2>
                {card.id === "core" && (
                  <span className="billPlanBadge">MOST POPULAR</span>
                )}
              </div>
              <div className="billPlanPrice">
                {card.price}
                {card.per && <small> {card.per}</small>}
              </div>
              <div className="billPlanNote">{card.note}</div>
              <div className="billPlanFeaturesLabel">{card.label}</div>
              <ul className="billPlanFeatures">
                {card.features.map((feature) => (
                  <li key={feature}>
                    <span className="billPlanCheck" aria-hidden="true">
                      ✓
                    </span>
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <div className="billPlanActions">
                {card.id === "pro" && (
                  <div className="billPlanCreditPick">
                    <select
                      className="billPlanCreditSelect"
                      aria-label="How many credits do you need?"
                      value={proCredits}
                      onChange={(e) => setProCredits(Number(e.target.value))}
                    >
                      {PRO_CREDIT_OPTIONS.map((credits) => (
                        <option key={credits} value={credits}>
                          {credits.toLocaleString("en-US")} credits
                        </option>
                      ))}
                    </select>
                    <span className="billPlanCreditChev" aria-hidden="true">
                      ▾
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  className={`billPlanAction ${card.id}`}
                  disabled={isCurrent}
                  aria-current={isCurrent ? "true" : undefined}
                  onClick={() => {
                    if (card.id === "enterprise") {
                      window.location.href = "mailto:founders@pdflexi.com";
                    } else {
                      onNavigate("plans");
                    }
                  }}
                >
                  {isCurrent ? "Your Current Plan" : card.action}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="billPlanSection">
        <div className="billPlanSteps">
          <div className="billPlanStepsTitle">
            How credits work — in 3 steps
          </div>
          <div className="billPlanStepsGrid">
            <div className="billPlanStepCard">
              <div style={{ fontSize: "20px" }}>🪙</div>
              <div className="billPlanStepTitle">1. Buy credits</div>
              <div className="billPlanStepText">
                Choose a plan or a token pack. Free tools cost 0.
              </div>
            </div>
            <div className="billPlanStepCard">
              <div style={{ fontSize: "20px" }}>⚡</div>
              <div className="billPlanStepTitle">2. Use credits</div>
              <div className="billPlanStepText">
                Most advanced tools = 1 credit. Heavy tools (Forgery, Contracts)
                = 2.
              </div>
            </div>
            <div className="billPlanStepCard">
              <div style={{ fontSize: "20px" }}>👁</div>
              <div className="billPlanStepTitle">3. See your balance</div>
              <div className="billPlanStepText">
                Balance is always visible. When it hits 0, wait or upgrade. No
                silent charge.
              </div>
            </div>
          </div>
          <div className="billPlanStepsFoot">
            Unused credits expire at the end of your cycle. Free: +3 credits
            reset every day.
          </div>
        </div>
      </div>

      <div className="billPlanSection">
        <div className="billPlanKnowTitle">Good to know</div>
        <div className="billPlanKnowGrid">
          <div className="billPlanKnowCard">
            <span style={{ fontSize: "18px", lineHeight: 1.2 }}>🔒</span>
            <div>
              <div className="billPlanKnowLabel">100% Private</div>
              <div className="billPlanKnowText">
                Local by default. Cloud only with your explicit consent.
              </div>
            </div>
          </div>
          <div className="billPlanKnowCard">
            <span style={{ fontSize: "18px", lineHeight: 1.2 }}>↩</span>
            <div>
              <div className="billPlanKnowLabel">Cancel anytime</div>
              <div className="billPlanKnowText">
                Keep your plan until the end of your cycle.
              </div>
            </div>
          </div>
          <div className="billPlanKnowCard">
            <span style={{ fontSize: "18px", lineHeight: 1.2 }}>💳</span>
            <div>
              <div className="billPlanKnowLabel">No hidden fees</div>
              <div className="billPlanKnowText">
                No auto-charge when credits run out.
              </div>
            </div>
          </div>
        </div>
        <div className="billPlanFoot">
          100% Private • No credit card for Free • Cancel anytime • 7-day
          money-back on Pro. By upgrading, you agree to our{" "}
          <button
            type="button"
            onClick={() => onNavigate("terms")}
            className="billPlanFootLink"
          >
            Terms
          </button>{" "}
          &{" "}
          <button
            type="button"
            onClick={() => onNavigate("privacy")}
            className="billPlanFootLink"
          >
            Privacy Policy
          </button>
          .
        </div>
      </div>

      <div className="billPlanSection">
        <div style={{ textAlign: "center" }}>
          <h2 className="billPlanFaqTitle">Frequently asked questions</h2>
          <p className="billPlanFaqLead">
            Everything you need to know about credits and billing.
          </p>
        </div>
        <div className="billPlanFaqList">
          {FAQS.map((faq, index) => (
            <div
              key={faq.q}
              className={`billPlanFaq${openFaq === index ? " isOpen" : ""}`}
            >
              <button
                type="button"
                className="billPlanFaqBtn"
                aria-expanded={openFaq === index}
                onClick={() => setOpenFaq(openFaq === index ? null : index)}
              >
                {faq.q}
                <span className="billPlanFaqChev" aria-hidden="true">
                  {openFaq === index ? "▾" : "▸"}
                </span>
              </button>
              {openFaq === index && (
                <div className="billPlanFaqAnswer">{faq.a}</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
