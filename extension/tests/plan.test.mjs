// node --test extension/tests  — the 3 modes Assaf asked for on 02 Dec, on demo jobs (nothing is sent).
import test from "node:test";
import assert from "node:assert/strict";
import { decide, linkedinWait, LINKEDIN_GAP_MS } from "../lib/plan.js";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const base = { title: "Product Manager AI", company: "Demo Co", location: "Tel Aviv, Israel", fit: 82, url: "https://www.linkedin.com/jobs/view/1" };

test("1. Easy Apply: CV only, no cover/portfolio/note, 45-min LinkedIn gap, contact after send", () => {
  const r = decide({ ...base, easyApply: true, poster: "Dana Cohen" }, { now: NOW, lastLinkedInAt: new Date(NOW - 10 * 60e3).toISOString() });
  assert.equal(r.route, "easy_apply");
  assert.deepEqual(r.attach, { cv: true, cover: false, portfolio: false, note: false });
  assert.equal(r.waitMs, 35 * 60e3);                       // 10 min passed → 35 more
  assert.match(r.contact.connect, /Hi Dana.*applied/);
  assert.ok(r.contact.connect.length <= 300);
  assert.doesNotMatch(r.contact.followUp, /attach/i);       // never sends the CV in outreach
  assert.equal(linkedinWait({ now: NOW, lastLinkedInAt: new Date(NOW - LINKEDIN_GAP_MS).toISOString() }), 0);
});

test("2. LinkedIn → company career page: full pack, no LinkedIn wait", () => {
  const r = decide({ ...base, applyUrl: "https://boards.greenhouse.io/demo/jobs/123" }, { now: NOW, lastLinkedInAt: new Date(NOW).toISOString() });
  assert.equal(r.route, "career");
  assert.equal(r.door.kind, "greenhouse");
  assert.deepEqual(r.attach, { cv: true, cover: true, portfolio: true, note: true });
  assert.equal(r.waitMs, 0);
  const b = decide({ ...base, url: "https://www.alljobs.co.il/Search/UploadSingle.aspx?JobID=9" }, { now: NOW });
  assert.equal(b.route, "board");
  assert.equal(b.attach.cover, true);
});

test("3. Conditions: below 70, Jerusalem, abroad, Workday, same company in 30 days, no poster", () => {
  assert.equal(decide({ ...base, fit: 69 }, { now: NOW }).route, "approval");
  assert.equal(decide({ ...base, fit: null }, { now: NOW }).route, "approval");
  assert.equal(decide({ ...base, location: "Jerusalem, Israel" }, { now: NOW }).reason, "ירושלים");
  assert.equal(decide({ ...base, location: "Berlin, Germany" }, { now: NOW }).route, "skip");
  assert.equal(decide({ ...base, applyUrl: "https://demo.wd3.myworkdayjobs.com/x" }, { now: NOW }).route, "manual");
  const archive = { k: { status: "sent", company: "Demo Co", route: "career", at: new Date(NOW - 5 * 864e5).toISOString() } };
  assert.equal(decide({ ...base, easyApply: true }, { now: NOW, archive }).route, "skip");
  assert.equal(decide({ ...base, easyApply: true }, { now: NOW }).contact, null);
  assert.equal(decide({ ...base, fit: 70, easyApply: true }, { now: NOW }).route, "easy_apply"); // 70 itself passes
});

test("auto-queue: only 70+ with an auto route, never twice, never Jerusalem", async () => {
  const { autoQueueKeys } = await import("../lib/plan.js");
  const s = { archive: { sent: {} }, queue: { q: {} }, jobs: {
    a: { ...base, easyApply: true }, low: { ...base, fit: 50, easyApply: true }, jlm: { ...base, location: "Jerusalem", easyApply: true },
    q: { ...base, easyApply: true }, sent: { ...base, easyApply: true } } };
  assert.deepEqual(autoQueueKeys(s, NOW), [["a", "easy_apply"]]);
});

test("company block: LinkedIn/career sent → blocked forever and removed from queue; boards never block", async () => {
  const { blockedQueueKeys } = await import("../lib/plan.js");
  const old = { k: { status: "sent", company: "Demo Co", route: "easy_apply", at: "2025-01-01T00:00:00Z" } };
  assert.equal(decide({ ...base, easyApply: true }, { now: NOW, archive: old }).blocked, true);         // a year ago still blocks
  assert.equal(decide({ ...base, applyUrl: "https://jobs.lever.co/demo/1" }, { now: NOW, archive: old }).blocked, true);
  const board = { url: "https://www.alljobs.co.il/x?JobID=1" };
  assert.equal(decide({ ...base, ...board }, { now: NOW, archive: old }).route, "board");               // boards: no block
  const viaBoard = { k: { status: "sent", company: "Demo Co", route: "board", at: "2026-12-01T00:00:00Z" } };
  assert.equal(decide({ ...base, easyApply: true }, { now: NOW, archive: viaBoard }).route, "easy_apply"); // board send doesn't block LinkedIn
  const s = { archive: old, queue: { a: {}, b: {} }, jobs: { a: { ...base, easyApply: true }, b: { ...base, company: "Other", easyApply: true } } };
  assert.deepEqual(blockedQueueKeys(s, NOW), ["a"]);
});

test("role filter: no VP; people management is judged from the JD, not the title", () => {
  const r = x => decide({ ...base, easyApply: true, ...x }, { now: NOW }).route;
  const pad = " Work with sales and R&D on AI automation flows.".repeat(6);
  assert.equal(r({ title: "VP AI" }), "skip");
  assert.equal(r({ title: "סמנכ\"ל מוצר", description: pad }), "skip");
  assert.equal(r({ title: "Head of Automation", description: pad }), "easy_apply");             // title says head, JD has no team → goes
  assert.equal(r({ title: "Product Manager AI", description: pad + " You will manage a team of 4 PMs." }), "skip");
  assert.equal(r({ title: "Head of Product" }), "approval");                                      // no JD → Assaf decides
  assert.equal(r({ title: "Product Manager AI" }), "easy_apply");
  assert.equal(r({ title: "Marketing Automation Manager", description: pad }), "easy_apply");
});

test("job alerts email: parse, Israel only, 48h, never twice", async () => {
  const { parseAlertEmail, alertJobs } = await import("../lib/plan.js");
  const body = `Your job alert for ai builder in Tel Aviv-Yafo
12 new jobs match your preferences.

AI Data Lead
OurRitual
Tel Aviv-Yafo
Fast growing
View job: https://www.linkedin.com/comm/jobs/view/4471487124/?trackingId=x

---------------------------------------------------------

Sr. AI Engineer
PayPal
Tel Aviv-Yafo

1 connection
View job: https://www.linkedin.com/comm/jobs/view/4480168028/?x

---------------------------------------------------------

AI Builder
Antidote
New York, NY
View job: https://www.linkedin.com/comm/jobs/view/111/?x

---------------------------------------------------------

Data PM
Gov
Jerusalem, Israel
View job: https://www.linkedin.com/comm/jobs/view/222/?x

See all jobs on LinkedIn: https://x
New jobs from your other alerts

<strong class="font-bold">marketing automation</strong>

PMM - Lifecycle & GTM
airSlate
Tel Aviv-Yafo

This company is actively hiring
View job: https://www.linkedin.com/comm/jobs/view/4471948161/?x`;
  const p = parseAlertEmail(body);
  assert.deepEqual(p.map(j => j.title), ["AI Data Lead", "Sr. AI Engineer", "AI Builder", "Data PM", "PMM - Lifecycle & GTM"]);
  assert.deepEqual(p[4], { liId: "4471948161", title: "PMM - Lifecycle & GTM", company: "airSlate", location: "Tel Aviv-Yafo" });
  const fresh = new Date(NOW - 3600e3).toISOString(), old = new Date(NOW - 50 * 3600e3).toISOString();
  const s = { jobs: { k: { url: "https://www.linkedin.com/jobs/view/4480168028/" } }, archive: {} };
  const got = alertJobs([{ date: fresh, body }, { date: fresh, body }], s, NOW);
  assert.deepEqual(got.map(j => j.title), ["AI Data Lead", "PMM - Lifecycle & GTM"]); // PayPal seen, NY abroad, Jerusalem, dup email
  assert.equal(got[0].url, "https://www.linkedin.com/jobs/view/4471487124/");
  assert.equal(alertJobs([{ date: old, body }], { jobs: {}, archive: {} }, NOW).length, 0);           // older than 48h
});
