import { useEffect, useState } from "react";
import type { StaticPageProps } from "./shared";
import { PRICING, creditsPrice } from "./shared";
import { GUTTER_CSS } from "../../data/tools";

const PLANS_CSS = `
.plansOverlay { position: fixed; inset: 0; z-index: 300; background: rgba(3,4,10,0.66); display: flex; align-items: center; justify-content: center; padding: clamp(10px, 2.5vw, 34px); }
.plansModal { width: 95vw; height: 95vh; max-width: 1600px; background: #0B0B0F; border: 1px solid #232330; border-radius: 20px; box-shadow: 0 30px 80px rgba(0,0,0,0.65); display: flex; flex-direction: column; overflow: hidden; }
.plansHead { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 28px 16px; background: #0B0B0F; border-bottom: 1px solid #1B1B24; }
.plansClose { flex-shrink: 0; width: 38px; height: 38px; border-radius: 10px; border: none; background: transparent; color: #F5F5F7; font-size: 18px; line-height: 1; display: grid; place-items: center; cursor: pointer; }
.plansClose:hover { background: #1C1C25; }
.plansScroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; background: #0B0B0F; }
.plansBody { width: 100%; max-width: 1500px; margin: 0 auto; padding: 10px clamp(16px, 2.4vw, 32px) 40px; }
.plansToggle { display: inline-flex; background: #14141B; border: 1px solid #2A2A36; border-radius: 10px; padding: 3px; }
.plansToggleBtn { padding: 7px 16px; border-radius: 8px; border: none; background: transparent; color: #A1A1AA; font-size: 13px; font-weight: 600; cursor: pointer; }
.plansToggleBtn.isOn { background: #2A2A36; color: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,0.4); }
.plansSave { text-align: center; font-size: 11px; color: #8B8B98; margin-top: 6px; }
.plansLead { color: #A1A1AA; margin: 14px auto 0; font-size: 14px; line-height: 1.6; max-width: 720px; text-align: center; }
.plansLeadAccent { font-weight: 700; background: linear-gradient(90deg,#A78BFA,#60A5FA); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
.plansGrid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; align-items: stretch; margin-top: 22px; }
.planCard { min-width: 0; background: #16161D; border: 1px solid #2A2A36; border-radius: 18px; padding: 24px 22px; display: flex; flex-direction: column; box-shadow: 0 1px 3px rgba(0,0,0,0.35); }
.planCard.isFeatured { border: 2px solid #7C3AED; background: #171226; box-shadow: 0 18px 44px rgba(124,58,237,0.28); padding: 23px 21px; }
.planName { font-size: 24px; font-weight: 800; color: #F5F5F7; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; margin: 0; }
.planBadge { font-size: 9px; font-weight: 800; letter-spacing: 0.05em; color: white; background: #7C3AED; border-radius: 999px; padding: 3px 8px; }
.planPrice { margin-top: 10px; font-size: 24px; font-weight: 700; color: #FFFFFF; letter-spacing: -0.02em; line-height: 1.15; }
.planPrice small { font-size: 13px; font-weight: 500; color: #A1A1AA; letter-spacing: 0; }
.planNote { font-size: 12px; color: #9CA3AF; margin-top: 6px; min-height: 18px; }
.planCredits { margin-top: 14px; padding: 12px; border: 1px solid #2E2E3E; background: #101017; border-radius: 12px; }
.planCreditsLabel { font-size: 12px; font-weight: 700; color: #E5E7EB; }
.planCreditsRow { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.planCreditStep { flex-shrink: 0; width: 26px; height: 26px; border-radius: 8px; border: 1px solid #34344A; background: #1B1B24; color: #F5F5F7; font-size: 15px; line-height: 1; cursor: pointer; display: grid; place-items: center; padding: 0; }
.planCreditStep:hover { background: #24242F; }
.planCreditRange { flex: 1 1 auto; min-width: 0; -webkit-appearance: none; appearance: none; height: 4px; border-radius: 999px; background: #2E2E3C; accent-color: #7C3AED; cursor: pointer; }
.planCreditRange::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #7C3AED; border: 2px solid #EDE9FE; cursor: pointer; }
.planCreditRange::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #7C3AED; border: 2px solid #EDE9FE; cursor: pointer; }
.planCreditValue { margin-top: 8px; text-align: center; font-size: 13px; font-weight: 700; color: #FFFFFF; }
.planCreditHint { margin-top: 6px; font-size: 11px; line-height: 1.5; color: #9CA3AF; }
.planFeaturesLabel { font-size: 12px; font-weight: 700; color: #E5E7EB; margin-top: 22px; }
.planFeatures { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 9px; }
.planFeatures li { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.45; color: #C7C7D1; }
.planCheck { flex-shrink: 0; width: 18px; height: 18px; border-radius: 999px; display: grid; place-items: center; font-size: 10px; background: #232330; color: #A1A1AA; margin-top: 1px; }
.isFeatured .planCheck { background: #2A1B4D; color: #C4B5FD; }
.planAction { width: 100%; padding: 12px 16px; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; box-sizing: border-box; }
.planAction.starter { background: transparent; border: 1px solid #3A3A48; color: #F5F5F7; }
.planAction.core { border: none; background: linear-gradient(90deg,#7C3AED,#2563EB); color: white; box-shadow: 0 8px 20px rgba(124,58,237,0.28); }
.planAction.pro { background: #2563EB; border: none; color: white; }
.planAction.enterprise { background: transparent; border: 1px solid #6B6B7B; color: #F5F5F7; }
.planActions { margin-top: auto; padding-top: 24px; }
.plansSection { margin-top: 26px; }
.plansSectionTitle { font-size: 16px; font-weight: 800; color: #F5F5F7; text-align: center; }
.plansSectionLead { font-size: 12px; color: #9CA3AF; text-align: center; margin-top: 6px; }
.plansSteps { background: linear-gradient(135deg,#1A1430,#101828); border: 1px solid #2A2350; border-radius: 16px; padding: 20px; }
.plansStepsTitle { font-size: 14px; font-weight: 800; color: #F5F5F7; text-align: center; }
.plansStepCard { background: #16161D; border: 1px solid #2A2A36; border-radius: 12px; padding: 14px; text-align: center; }
.plansStepTitle { font-size: 12px; font-weight: 700; color: #F5F5F7; margin-top: 6px; }
.plansStepText { font-size: 11px; color: #9CA3AF; margin-top: 4px; line-height: 1.5; }
.plansStepsFoot { font-size: 11px; color: #9CA3AF; text-align: center; margin-top: 10px; }
.plansKnowCard { background: #16161D; border: 1px solid #2A2A36; border-radius: 14px; padding: 16px; display: flex; gap: 10px; align-items: flex-start; }
.plansKnowTitle { font-size: 13px; font-weight: 700; color: #F5F5F7; }
.plansKnowText { font-size: 12px; color: #9CA3AF; margin-top: 3px; line-height: 1.5; }
.plansFoot { font-size: 12px; color: #8B8B98; text-align: center; margin-top: 18px; }
.plansFootLink { cursor: pointer; text-decoration: underline; color: #E5E7EB; }
.plansFaqTitle { font-size: 20px; font-weight: 800; color: #F5F5F7; margin: 0; }
.plansFaqLead { font-size: 13px; color: #9CA3AF; margin-top: 6px; }
.plansFaq { background: #16161D; border: 1px solid #2A2A36; border-radius: 12px; overflow: hidden; }
.plansFaq.isOpen { background: #1E1E28; }
.plansFaqBtn { width: 100%; text-align: left; background: transparent; border: none; padding: 14px 16px; font-size: 13px; color: #F5F5F7; font-weight: 600; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
.plansFaqChev { font-size: 12px; color: #9CA3AF; }
.plansFaqAnswer { font-size: 12px; color: #A1A1AA; padding: 0 16px 14px; line-height: 1.6; }
.plansHelp { margin-top: 16px; background: #12213F; border: 1px solid #1E3A6E; border-radius: 12px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.plansHelpText { font-size: 12px; color: #BFD3F5; }
.plansHelpLink { font-size: 12px; font-weight: 700; color: #7EA6FF; cursor: pointer; white-space: nowrap; }
@media (max-width: 1180px) { .plansGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 700px) {
  .plansOverlay { padding: 6px; }
  .plansModal { width: calc(100vw - 12px); height: calc(100vh - 12px); border-radius: 16px; }
  .plansHead { padding: 14px 16px 10px; }
  .plansBody { padding: 4px 14px 32px; }
  .plansGrid { grid-template-columns: minmax(0, 1fr); gap: 14px; margin-top: 16px; }
  .planCard { padding: 20px 18px; }
  .planCard.isFeatured { padding: 19px 17px; }
}
`;

interface PlanCard {
  id: "starter" | "core" | "pro" | "enterprise";
  name: string;
  price: string;
  per?: string;
  note: string;
  label: string;
  features: string[];
  action: string;
  href?: string;
}

export function PlansPage(props: StaticPageProps) {
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [plansFaqOpen, setPlansFaqOpen] = useState<number | null>(0);
  const [proCredits, setProCredits] = useState(2500);
  const { navTo, setRightActive, setShowHelpPopup } = props;
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);
  const closePlans = () => {
    if (props.onClosePlans) props.onClosePlans();
    else navTo('homepage');
  };
  const coreMonthly = PRICING.pro.monthly;
  const corePrice = billingPeriod === 'monthly' ? coreMonthly : PRICING.pro.yearlyMonthly;
  const proMonthly = creditsPrice(proCredits);
  const proPrice = billingPeriod === 'monthly' ? proMonthly : Math.round(proMonthly * (1 - PRICING.yearlyDiscount));
  const proYearlyTotal = proPrice * 12;
  const proYearlySaving = proMonthly * 12 - proYearlyTotal;
  const priceNote = (yearlyTotal: number, saving: number) =>
    billingPeriod === 'monthly' ? "Billed monthly • Cancel anytime" : `Billed $${yearlyTotal} / year • Save $${saving} / year`;
  const cards: PlanCard[] = [
    {
      id: "starter",
      name: "Starter",
      price: "Free",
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
      id: "core",
      name: "Core",
      price: `$${corePrice}`,
      per: "/ month",
      note: priceNote(corePrice * 12, coreMonthly * 12 - corePrice * 12),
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
      id: "pro",
      name: "Pro",
      price: `$${proPrice}`,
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
      id: "enterprise",
      name: "Enterprise",
      price: "Custom",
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
      href: "mailto:founders@pdflexi.com",
    },
  ];
  const plansFaqs = [
    { q: "How do credits work?", a: "Free tools (Merge, Split, Compress) cost 0 credits and have no daily limit. Advanced AI tools cost credits: most cost 1 credit per use, heavy tools like Detect Forgery and Compare Contracts cost 2. Free gives you +3 credits per day for advanced tools. Pro gives you +500 credits per month. Teams and Enterprise let you choose how many tokens to buy for the month in the dropdown. Your balance is always visible." },
    { q: "Do credits expire?", a: "Yes. Unused credits expire at the end of your cycle. On Free, +3 credits reset every day, so there is always a fresh allowance tomorrow. Your balance is always visible, so you always know what is left." },
    { q: "Can I cancel?", a: "Yes, cancel anytime. You keep your paid plan until the end of your cycle, then you go back to Free (for Pro) or to Pro / Free (for Teams). No hidden fees, no lock-in. Pro has a 7-day money-back guarantee." },
    { q: "Do my files stay private on paid plans?", a: "Yes. Local is the default for all plans. Your files stay on your device. Cloud — a specialized external service — is only used if you give explicit prior consent for that task. Silence is not consent. If you refuse, no upload happens." },
    { q: "What happens when my credits run out?", a: "Advanced tools wait until your next cycle — on Free they reset every day. You can also upgrade to Pro for +500 credits per month. Free tools (Merge, Split, Compress) cost 0 credits and keep working with no daily limit. We never charge you silently." },
  ];
  return (
    <div className="plansOverlay" role="dialog" aria-modal="true" aria-label="Compare plans">
      <style>{GUTTER_CSS}{PLANS_CSS}</style>
      <div className="plansModal" style={{ fontFamily: "'Inter',sans-serif", color: "#F5F5F7" }}>
        <div className="plansHead">
          <h1 className="pageTitle" style={{ fontSize: "26px", fontWeight: 800, color: "#F5F5F7", letterSpacing: "-0.02em", margin: 0 }}>Compare plans</h1>
          <button type="button" className="plansClose" aria-label="Close plans" onClick={closePlans}>✕</button>
        </div>
        <div className="plansScroll">
          <div className="plansBody">
            <div style={{ display: "flex", justifyContent: "center" }}>
              <div className="plansToggle">
                <button onClick={() => setBillingPeriod('monthly')} className={`plansToggleBtn${billingPeriod === 'monthly' ? " isOn" : ""}`}>Monthly</button>
                <button onClick={() => setBillingPeriod('yearly')} className={`plansToggleBtn${billingPeriod === 'yearly' ? " isOn" : ""}`}>Yearly</button>
              </div>
            </div>
            <div className="plansSave">Save up to 25% with yearly</div>
            <p className="plansLead"><span className="plansLeadAccent">Pricing that is honest.</span> Start for free and pay only for the credits you use — free tools cost 0, advanced tools cost credits, and your balance is always visible.</p>
            <div className="plansGrid comparePlans">
              {cards.map((card) => (
                <div key={card.id} className={`planCard${card.id === "core" ? " isFeatured" : ""}`}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                    <h2 className="planName">{card.name}</h2>
                    {card.id === "core" && <span className="planBadge">MOST POPULAR</span>}
                  </div>
                  <div className={`planPrice${card.id === "enterprise" ? " planPriceCustom" : ""}`}>{card.price}{card.per && <small> {card.per}</small>}</div>
                  <div className="planNote">{card.note}</div>
                  {card.id === "pro" && (
                    <div className="planCredits">
                      <div className="planCreditsLabel">How many credits do you need?</div>
                      <div className="planCreditsRow">
                        <button type="button" className="planCreditStep" aria-label="Decrease credits" onClick={() => setProCredits((c) => Math.max(100, c - 100))}>−</button>
                        <input
                          className="planCreditRange"
                          type="range"
                          min={100}
                          max={30000}
                          step={100}
                          value={proCredits}
                          aria-label="Credits per month"
                          onChange={(e) => setProCredits(Number(e.target.value))}
                        />
                        <button type="button" className="planCreditStep" aria-label="Increase credits" onClick={() => setProCredits((c) => Math.min(30000, c + 100))}>+</button>
                      </div>
                      <div className="planCreditValue">{proCredits.toLocaleString("en-US")} credits</div>
                      <div className="planCreditHint">One credit covers one file to convert, merge, or compress. AI chat and summaries may use more.</div>
                    </div>
                  )}
                  <div className="planFeaturesLabel">{card.label}</div>
                  <ul className="planFeatures">
                    {card.features.map((feature) => (
                      <li key={feature}><span className="planCheck">✓</span><span>{feature}</span></li>
                    ))}
                  </ul>
                  <div className="planActions">
                    {card.href ? (
                      <a className={`planAction ${card.id}`} href={card.href}>{card.action}</a>
                    ) : card.id === "starter" ? (
                      <button className={`planAction ${card.id}`} onClick={() => navTo('homepage')}>{card.action}</button>
                    ) : (
                      <button className={`planAction ${card.id}`}>{card.action}</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="plansSection">
              <div className="plansSteps">
                <div className="plansStepsTitle">How credits work — in 3 steps</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px", marginTop: "14px" }} className="pdfGrid">
                  <div className="glowCard plansStepCard"><div style={{ fontSize: "20px" }}>🪙</div><div className="plansStepTitle">1. Buy credits</div><div className="plansStepText">Choose a plan or a token pack. Free tools cost 0.</div></div>
                  <div className="glowCard plansStepCard"><div style={{ fontSize: "20px" }}>⚡</div><div className="plansStepTitle">2. Use credits</div><div className="plansStepText">Most advanced tools = 1 credit. Heavy tools (Forgery, Contracts) = 2.</div></div>
                  <div className="glowCard plansStepCard"><div style={{ fontSize: "20px" }}>👁</div><div className="plansStepTitle">3. See your balance</div><div className="plansStepText">Balance is always visible. When it hits 0, wait or upgrade. No silent charge.</div></div>
                </div>
                <div className="plansStepsFoot">Unused credits expire at the end of your cycle. Free: +3 credits reset every day.</div>
              </div>
            </div>
            <div className="plansSection">
              <div className="plansSectionTitle">Good to know</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px", marginTop: "12px" }} className="pdfGrid">
                <div className="glowCard plansKnowCard"><span style={{ fontSize: "18px", lineHeight: 1.2 }}>🔒</span><div><div className="plansKnowTitle">100% Private</div><div className="plansKnowText">Local by default. Cloud only with your explicit consent.</div></div></div>
                <div className="glowCard plansKnowCard"><span style={{ fontSize: "18px", lineHeight: 1.2 }}>↩</span><div><div className="plansKnowTitle">Cancel anytime</div><div className="plansKnowText">Keep your plan until the end of your cycle.</div></div></div>
                <div className="glowCard plansKnowCard"><span style={{ fontSize: "18px", lineHeight: 1.2 }}>💳</span><div><div className="plansKnowTitle">No hidden fees</div><div className="plansKnowText">No auto-charge when credits run out.</div></div></div>
              </div>
              <div className="plansFoot">100% Private • No credit card for Free • Cancel anytime • 7-day money-back on Pro. By upgrading, you agree to our <span onClick={() => navTo('terms')} className="plansFootLink">Terms</span> & <span onClick={() => navTo('privacy')} className="plansFootLink">Privacy Policy</span>.</div>
            </div>
            <div className="plansSection" style={{ maxWidth: "860px", marginLeft: "auto", marginRight: "auto" }}>
              <div style={{ textAlign: "center" }}><h2 className="plansFaqTitle">Frequently asked questions</h2><p className="plansFaqLead">Everything you need to know about credits and billing.</p></div>
              <div style={{ marginTop: "18px", display: "flex", flexDirection: "column", gap: "8px" }}>{plansFaqs.map((f, i) => (
                <div key={f.q} className={`glowCard plansFaq${plansFaqOpen === i ? " isOpen" : ""}`}>
                  <button onClick={() => setPlansFaqOpen(plansFaqOpen === i ? null : i)} className="plansFaqBtn">{f.q}<span className="plansFaqChev">{plansFaqOpen === i ? "▾" : "▸"}</span></button>
                  {plansFaqOpen === i && <div className="plansFaqAnswer">{f.a}</div>}
                </div>
              ))}</div>
              <div className="plansHelp"><span className="plansHelpText">For additional information, please visit our Help Center.</span><span onClick={() => { setRightActive('help'); setShowHelpPopup(true); }} className="plansHelpLink">Help Center →</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
