import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const plans = read("src/features/pages/PlansPage.tsx");
const cards = plans.slice(plans.indexOf("const cards: PlanCard[]"), plans.indexOf("const plansFaqs"));

// The request renamed the plans and asked for four cards in one row, with no
// Personal / Professionals toggle and no "1 of 2" arrows.
test("all four plans render in one comparison grid", () => {
  assert.match(plans, /<div className="plansGrid comparePlans">/);
  assert.doesNotMatch(plans, /plansGrid2/);
  assert.doesNotMatch(plans, /plansView/);
  assert.doesNotMatch(plans, /1 of 2/);
  assert.doesNotMatch(plans, /Personal|Professionals/);
  for (const plan of ["Starter", "Core", "Pro", "Enterprise"]) {
    assert.match(cards, new RegExp(`name: "${plan}"`), `${plan} card is defined`);
  }
  for (const action of ["Your Current Plan", "Upgrade to Core", "Upgrade to Pro", "Contact sales"]) {
    assert.match(cards, new RegExp(`action: "${action}"`), `${action} button is inside the comparison grid`);
  }
});

// Card content is the summarized six-feature maximum the request listed.
test("cards keep the summarized feature lists and the Core / Enterprise rules", () => {
  const starter = cards.slice(cards.indexOf('name: "Starter"'), cards.indexOf('name: "Core"'));
  const core = cards.slice(cards.indexOf('name: "Core"'), cards.indexOf('name: "Pro"'));
  const pro = cards.slice(cards.indexOf('name: "Pro"'), cards.indexOf('name: "Enterprise"'));
  const enterprise = cards.slice(cards.indexOf('name: "Enterprise"'));
  assert.ok(starter.includes('"200 credits/month"'));
  assert.ok(starter.includes('"No card required"'));
  assert.ok(core.includes('"500 credits/month + 1,000 bonus once"'));
  assert.ok(core.includes('price: usd(corePrice)'));
  // The Pro card now carries a credit dropdown above its button that drives the
  // monthly credit line, so the line is built from the chosen credit count.
  assert.ok(pro.includes("credits/month, shared by the team"));
  assert.match(plans, /const \[proCredits, setProCredits\] = useState\(2500\)/);
  assert.match(plans, /const PRO_CREDIT_OPTIONS = \[1000,/);
  assert.match(plans, /<select[\s\S]*?className="planCreditSelect"/);
  assert.doesNotMatch(plans, /type="range"/);
  assert.ok(pro.includes('price: usd(proPrice)'));
  assert.ok(enterprise.includes('price: "Custom"'));
  assert.ok(enterprise.includes('"Custom contracts & invoicing"'));
  assert.doesNotMatch(enterprise, /credits\/month|\$\{/);
  for (const section of [starter, core, pro, enterprise]) {
    assert.ok((section.match(/^        "/gm) ?? []).length <= 6, "six features at most");
  }
});

// The page keeps its copy and its billing logic; only the layout and labels changed.
test("pricing copy and billing toggle are kept", () => {
  assert.match(plans, /Compare plans/);
  assert.doesNotMatch(plans, /Pricing that is honest\./);
  assert.match(plans, /setBillingPeriod\('monthly'\)/);
  assert.match(plans, /setBillingPeriod\('yearly'\)/);
  assert.match(plans, /Save up to 20% with yearly/);
  assert.match(plans, /How credits work — in 3 steps/);
  assert.doesNotMatch(plans, /rightBar/);
});

// Plans is a modal over the site: 95% wide/tall, rounded, with the site visible at the edges.
test("plans is a modal with margins over the site", () => {
  assert.match(plans, /\.plansOverlay \{ position: fixed; inset: 0;/);
  assert.match(plans, /\.plansModal \{ width: 95vw; height: 95vh;/);
  assert.match(plans, /\.plansScroll \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  assert.match(plans, /className="plansClose"/);
});

test("faq keeps the five billing questions only", () => {
  const faq = plans.slice(plans.indexOf("const plansFaqs"));
  const questions = faq.match(/\{ q: "/g) ?? [];
  assert.equal(questions.length, 5);
  for (const q of ["How do credits work?", "Do credits expire?", "Can I cancel?", "Do my files stay private on paid plans?", "What happens when my credits run out?"]) {
    assert.ok(faq.includes(`{ q: "${q}"`), `${q} is present`);
  }
});

// The credit dropdown must start at 1,000 credits = $20 and use a 20% yearly discount,
// and every card action (button or mailto link) must share one box so they line up.
test("credit tiers start at 1,000 = $20 with a 20% yearly discount, and actions align", () => {
  const shared = read("src/features/pages/shared.ts");
  assert.match(shared, /tiers: \{ 1000: 20, 2500: 45,/);
  assert.match(shared, /yearlyDiscount: 0\.2/);
  assert.match(plans, /\.planAction \{ width: 100%; height: 42px; padding: 0 16px; display: flex;/);
  assert.match(plans, /className="planCreditNote"[\s\S]*?credits · \{usd\(proPrice\)\}\/month/);
});

// Four across on desktop, one per line on a phone, with no fixed width to overflow.
test("comparison grid is four columns that collapse to one on a phone", () => {
  assert.match(plans, /\.plansGrid \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(plans, /@media \(max-width: 700px\) \{[\s\S]*?\.plansGrid \{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(plans, /\.planActions \{ margin-top: auto;/);
});
