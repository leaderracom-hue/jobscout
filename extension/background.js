// background.js — opens a queued job's application page, fills it (content/fill.js, every frame), watches for the
// "thank you" page and records the job as sent. It NEVER clicks Submit: Assaf does.
import { loadState, updateState, loadProfile, loadCv } from "./lib/data.js";
import { door, decide, autoQueueKeys, blockedQueueKeys, linkedinWait, LINKEDIN_GAP_MS, contactPlan, DAILY_CAP, VIEW_GAP_MS, alertJobs } from "./lib/plan.js";

const tracked = new Map(); // tabId → { key, filled, sent }

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

const norm = s => String(s || "").toLowerCase().replace(/[^a-z֐-׿0-9]/g, "");
const notify = () => chrome.runtime.sendMessage({ type: "changed" }).catch(() => {});

async function setQueue(key, status, note = "") {
  await updateState(s => { (s.queue ||= {})[key] = { ...(s.queue[key] || {}), status, note, at: new Date().toISOString() }; }, `extension ${status}: ${key}`);
  notify();
}

const sentTodayOf = s => { const today = new Date().toISOString().slice(0, 10); return Object.values(s.archive).filter(a => a.status === "sent" && String(a.at).startsWith(today)).length; };

// LinkedIn Easy Apply: one job, then the next only after 45 min (chrome.alarms survives the worker sleeping)
async function openEasyApply(key) {
  const { s } = await loadState();
  const j = s.jobs[key];
  if (!j) throw new Error("המשרה לא נמצאה במאגר");
  if (sentTodayOf(s) >= DAILY_CAP) throw new Error(`הגעת לתקרה היומית (${DAILY_CAP} הגשות)`);
  const plan = decide(j, { archive: s.archive });
  if (plan.blocked) { await updateState(st => { if (st.queue) delete st.queue[key]; }, `extension blocked company: ${key}`); notify(); throw new Error(plan.reason); }
  if (plan.route !== "easy_apply") throw new Error(plan.reason || "המשרה לא Easy Apply");
  const wait = linkedinWait({ lastLinkedInAt: s.linkedinLastAt });
  if (wait > 0) throw new Error(`פער 45 דק׳ בלינקדאין: עוד ${Math.ceil(wait / 60e3)} דק׳`);
  const [profile, cvB64] = await Promise.all([loadProfile(), j.cv ? loadCv(j.lang === "he" ? "he" : "en", j.cv) : Promise.resolve(null)]);
  await updateState(st => { st.linkedinLastAt = new Date().toISOString(); }, `linkedin action: ${key}`);
  const tab = await chrome.tabs.create({ url: j.url, active: false });
  tracked.set(tab.id, { key, easy: true, filled: false, sent: false, payload: { profile, cv: cvB64 ? { name: j.cv, b64: cvB64 } : null, lang: j.lang || "en" } });
  return { kind: "easy_apply", url: j.url };
}

async function runEasyTab(tabId) {
  const t = tracked.get(tabId); if (!t || t.filled) return;
  t.filled = true;
  const { mode } = await chrome.storage.local.get("mode");
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/fill.js", "content/linkedin.js"] });
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: p => window.JobScoutEasyApply(p), args: [{ ...t.payload, mode: mode || "dry" }] });
  const res = r?.result || { status: "needs_you", note: "הסקריפט לא החזיר תשובה" };
  if (res.status === "submitted") { t.sent = true; await markSent(t.key); setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 4000); }
  else await setQueue(t.key, res.status === "dry_ready" ? "ready" : "needs_you", res.note || "");
}

// ── Outreach to the job poster, only after a send (Assaf 02 Dec): find → invite with note → after accept, one message ──
async function setOutreach(key, patch) {
  await updateState(s => { (s.outreach ||= {})[key] = { ...(s.outreach[key] || {}), ...patch, at: new Date().toISOString() }; }, `outreach ${patch.status || ""}: ${key}`);
  notify();
}
async function openOutreach(key, kind) {
  const { s } = await loadState();
  const o = s.outreach[key];
  await updateState(st => { st.linkedinLastAt = new Date().toISOString(); }, `linkedin ${kind}: ${key}`);
  const url = kind === "find" ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${o.name} ${o.company || ""}`)}` : `https://www.linkedin.com${o.path}`;
  const tab = await chrome.tabs.create({ url, active: false });
  tracked.set(tab.id, { key, outreach: kind, filled: false, sent: false });
}
async function runOutreachTab(tabId) {
  const t = tracked.get(tabId); if (!t || t.filled) return;
  t.filled = true;
  const { s } = await loadState(); const o = s.outreach[t.key];
  const { mode } = await chrome.storage.local.get("mode");
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/connect.js"] });
  const call = (func, arg) => chrome.scripting.executeScript({ target: { tabId }, func, args: [arg] }).then(([r]) => r?.result || { status: "needs_you", note: "אין תשובה" });
  const close = () => setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 3000);
  if (t.outreach === "find") {
    const r = await call(a => window.JobScoutFindPerson(a), { name: o.name, company: o.company });
    if (r.none) { await setOutreach(t.key, { status: "none", note: "לא נמצא פרופיל עם שם + חברה תואמים" }); close(); return; }
    await setOutreach(t.key, { path: r.path });
    t.outreach = "connect"; t.filled = false; t.sent = true; // same tab moves on to the profile; not a new LinkedIn action
    await chrome.tabs.update(tabId, { url: `https://www.linkedin.com${r.path}` });
    return;
  }
  if (t.outreach === "connect") {
    const r = await call(a => window.JobScoutConnect(a), { name: o.name, note: o.connect, mode: mode || "dry" });
    const status = r.status === "sent" || r.status === "already" ? "invited" : r.status === "dry_ready" ? "dry_ready" : "needs_you";
    await setOutreach(t.key, { status, note: r.note || "", invitedAt: status === "invited" ? new Date().toISOString() : undefined });
  } else {
    const r = await call(a => window.JobScoutFollowUp(a), { name: o.name, text: o.followUp, mode: mode || "dry" });
    if (r.status === "not_connected") await setOutreach(t.key, { status: "invited", checkedAt: new Date().toISOString() });
    else await setOutreach(t.key, { status: r.status === "sent" ? "done" : r.status === "dry_ready" ? "dry_ready" : "needs_you", note: r.note || "" });
  }
  close();
}

async function nextEasy() {
  return; // Assaf 02 Dec: auto-apply agent STOPPED until he re-enables it
  const { running } = await chrome.storage.local.get("running");
  if (!running) return;
  const { s } = await loadState();
  const wait = linkedinWait({ lastLinkedInAt: s.linkedinLastAt });
  if (wait > 0) { chrome.alarms.create("li-next", { when: Date.now() + wait + 5000 }); return; }
  const day = Date.now() - 864e5, O = Object.entries(s.outreach || {});
  // order: follow-up to an accepted invite → new invite → next Easy Apply. All share the one 45-min LinkedIn gap.
  const follow = O.find(([, o]) => o.status === "invited" && new Date(o.invitedAt) < day && !(new Date(o.checkedAt) > day));
  const invite = O.find(([, o]) => o.status === "find");
  const next = Object.entries(s.queue || {}).filter(([k, q]) => q.route === "easy_apply" && q.status === "queued" && s.jobs[k] && !s.archive[k])
    .sort(([a], [b]) => (s.jobs[b].fit ?? 0) - (s.jobs[a].fit ?? 0))[0];
  if (!follow && !invite && !next) { await chrome.storage.local.set({ running: false }); notify(); return; }
  try {
    if (follow) await openOutreach(follow[0], "followup");
    else if (invite) await openOutreach(invite[0], "find");
    else await openEasyApply(next[0]);
  } catch (e) { if (!follow && !invite) await setQueue(next[0], "failed", String(e.message).slice(0, 120)); }
  chrome.alarms.create("li-next", { when: Date.now() + LINKEDIN_GAP_MS + 5000 });
}
chrome.alarms.clearAll(); chrome.storage.local.set({ running: false }); // 02 Dec: agent stopped, no alarms fire

// ── LinkedIn Job Alerts (Assaf 02 Dec): Gmail (Apps Script) → new Israel jobs of the last 48h → dashboard → one passive page view each ──
async function scanAlerts() {
  const { alertsUrl } = await chrome.storage.local.get("alertsUrl");
  if (!alertsUrl) throw new Error("חסר קישור Apps Script בהגדרות");
  const r = await fetch(alertsUrl, { credentials: "include" });
  if (!r.ok) throw new Error(`Apps Script ${r.status}`);
  const { emails = [] } = await r.json().catch(() => { throw new Error("Apps Script לא החזיר JSON (בדוק שהפריסה היא Web app, Only myself)"); });
  const { s } = await loadState();
  const fresh = alertJobs(emails, s);
  const now = new Date().toISOString();
  if (fresh.length) await updateState(st => {
    for (const j of fresh) st.jobs[j.key] ||= { key: j.key, title: j.title, company: j.company, location: j.location, url: j.url, boards: ["linkedin"],
      kws: ["job-alert"], foundAt: now, alertAt: j.alertAt, easyApply: false, needsView: true };
  }, `job alerts: +${fresh.length}`);
  await nextView();
  notify();
  return { emails: emails.length, added: fresh.length };
}
async function nextView() {
  return; // Assaf 02 Dec: Job Alerts feature on hold, no page views
  const { s } = await loadState();
  const k = Object.keys(s.jobs).find(k => s.jobs[k].needsView && !s.archive[k]);
  if (!k) return;
  const { lastViewAt = 0 } = await chrome.storage.local.get("lastViewAt");
  const wait = lastViewAt + VIEW_GAP_MS - Date.now();
  if (wait > 0) { chrome.alarms.create("li-view", { when: Date.now() + wait + 2000 }); return; }
  await chrome.storage.local.set({ lastViewAt: Date.now() });
  const tab = await chrome.tabs.create({ url: s.jobs[k].url, active: false });
  tracked.set(tab.id, { key: k, view: true, filled: false, sent: true });
  chrome.alarms.create("li-view", { when: Date.now() + VIEW_GAP_MS + 2000 });
}
async function runViewTab(tabId) {
  const t = tracked.get(tabId); if (!t || t.filled) return;
  t.filled = true;
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/jobview.js"] });
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.JobScoutReadJob() });
  const v = r?.result || {};
  const now = new Date().toISOString();
  await updateState(st => {
    const j = st.jobs[t.key]; if (!j) return;
    delete j.needsView;
    Object.assign(j, { desc: v.desc || "", easyApply: !!v.easyApply, viewedAt: now }, v.poster ? { poster: v.poster.slice(0, 80) } : {},
      v.hoursAgo != null ? { posted: new Date(Date.now() - v.hoursAgo * 3600e3).toISOString().slice(0, 10), postedAgo: v.postedAgo } : {});
    // Assaf 02 Dec: only jobs from the last 48h, and never a closed one
    if (v.closed || (v.hoursAgo != null && v.hoursAgo > 48))
      st.archive[t.key] = { status: "auto", reason: v.closed ? "closed" : "old", note: v.closed ? "לא מקבלים מועמדויות" : `פורסם לפני ${v.postedAgo}`, at: now, title: j.title, company: j.company };
  }, `job alert viewed: ${t.key}`);
  notify();
  setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 1500);
}

async function openAndFill(key) {
  const { s } = await loadState();
  const j = s.jobs[key];
  if (!j) throw new Error("המשרה לא נמצאה במאגר");
  if (s.queue?.[key]?.route === "easy_apply" || (j.easyApply && !door(j))) return openEasyApply(key);
  if (sentTodayOf(s) >= DAILY_CAP) throw new Error(`הגעת לתקרה היומית (${DAILY_CAP} הגשות)`);
  const plan = decide(j, { archive: s.archive });
  if (plan.blocked) { await updateState(st => { if (st.queue) delete st.queue[key]; }, `extension blocked company: ${key}`); notify(); throw new Error(plan.reason); }
  const d = door(j);
  if (!d) { await setQueue(key, "unsupported", "אין טופס הגשה שלא דורש הרשמה (LinkedIn / דרושים / AllJobs בשלבים הבאים)"); throw new Error("אין דף הגשה של החברה עדיין"); }
  const [profile, cvB64] = await Promise.all([loadProfile(), j.cv ? loadCv(j.lang === "he" ? "he" : "en", j.cv) : Promise.resolve(null)]);
  const tab = await chrome.tabs.create({ url: d.url, active: true });
  tracked.set(tab.id, { key, filled: false, sent: false, payload: { profile, cv: cvB64 ? { name: j.cv, b64: cvB64 } : null, lang: j.lang || "en", job: { title: j.title, company: j.company } } });
  return { kind: d.kind, url: d.url };
}

// 02 Dec: semi-manual — Assaf opens the page himself, the panel fills it; never submits.
async function fillHere() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.url?.startsWith("http")) throw new Error("פתח קודם את דף ההגשה");
  const { s } = await loadState();
  const host = u => { try { return new URL(u).host + new URL(u).pathname.replace(/\/$/, ""); } catch { return ""; } };
  const here = host(tab.url);
  const [key, j] = Object.entries(s.jobs).find(([, j]) => [j.url, j.applyUrl, ...Object.values(j.links || {})].some(u => u && host(u) === here)) || [];
  const profile = await loadProfile();
  const cvB64 = j?.cv ? await loadCv(j.lang === "he" ? "he" : "en", j.cv) : null;
  tracked.set(tab.id, { key, manual: true, filled: false, sent: false, payload: { profile, cv: cvB64 ? { name: j.cv, b64: cvB64 } : null, lang: j?.lang || "en", job: { title: j?.title || "", company: j?.company || "" } } });
  await fillTab(tab.id);
  const r = tracked.get(tab.id).result;
  return { job: j ? `${j.title} · ${j.company}` : "", cv: !!cvB64, done: r.done.length, needs: r.needs };
}

async function fillTab(tabId) {
  const t = tracked.get(tabId); if (!t || t.filled) return;
  t.filled = true;
  await new Promise(r => setTimeout(r, 2000)); // let the page's own scripts build the form
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content/fill.js"] });
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: p => window.JobScoutFill(p), args: [t.payload] });
  const done = results.flatMap(r => r.result?.done || []), needs = results.flatMap(r => r.result?.needs || []);
  t.result = { done, needs };
  if (t.manual) return;
  if (!done.length) await setQueue(t.key, "needs_you", "לא מצאתי טופס בדף. מלא ידנית או דלג");
  else if (!needs.length && (await chrome.storage.local.get("mode")).mode === "live") {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => window.JobScoutSubmit?.() });
    await setQueue(t.key, "submitting", "מצב מלא: נלחץ שלח, מחכה לדף תודה");
  }
  else await setQueue(t.key, "ready", needs.length ? `חסר: ${needs.slice(0, 4).join(" · ")}` : "הכל מולא. מצב יבש: בדוק ולחץ שלח");
}

async function watch(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/watch.js"] }).catch(() => {});
}

async function markSent(key, by = "extension") {
  const now = new Date().toISOString();
  await updateState(s => {
    const j = s.jobs[key] || {};
    s.archive[key] = { status: "sent", by, at: now, route: s.queue?.[key]?.route || decide(j, {}).route, title: j.title, company: j.company, urls: Object.values(j.links || { x: j.url }) };
    const route = s.archive[key].route, c = contactPlan(j);
    if (c && ["easy_apply", "career"].includes(route) && !s.outreach?.[key]) (s.outreach ||= {})[key] = { ...c, company: j.company, status: "find", at: now };
    if (s.queue) delete s.queue[key];
  }, `${by} sent: ${key}`);
  notify();
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== "complete" || !tracked.has(tabId)) return;
  const t = tracked.get(tabId);
  if (t.view) { if (!t.filled) runViewTab(tabId).catch(() => {}); return; }
  if (t.outreach) { if (!t.filled) runOutreachTab(tabId).catch(e => setOutreach(t.key, { status: "needs_you", note: String(e.message).slice(0, 120) })); return; }
  if (t.easy) { if (!t.filled) runEasyTab(tabId).catch(e => setQueue(t.key, "failed", String(e.message).slice(0, 120))); return; }
  if (!t.filled) fillTab(tabId).then(() => watch(tabId)).catch(e => setQueue(t.key, "failed", String(e.message).slice(0, 120)));
  else watch(tabId); // after a navigation (often the thank-you page)
});

chrome.tabs.onRemoved.addListener(tabId => {
  const t = tracked.get(tabId); if (!t) return;
  tracked.delete(tabId);
  if (!t.sent && !t.outreach && !t.view) setQueue(t.key, "skipped", "נסגר בלי שליחה").catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === "confirmed" && sender.tab && tracked.has(sender.tab.id)) {
      const t = tracked.get(sender.tab.id);
      if (!t.sent && t.key) { t.sent = true; await markSent(t.key); }
      return { ok: true };
    }
    if (msg.type === "queue") { return { ok: false, error: "הסוכן עצור" };
      let { s } = await loadState();
      const add = autoQueueKeys(s), drop = blockedQueueKeys(s);
      if (add.length || drop.length) s = await updateState(st => {
        for (const [k, route] of add) (st.queue ||= {})[k] ||= { status: "queued", auto: true, route, at: new Date().toISOString() };
        for (const k of drop) delete st.queue[k];
      }, `extension auto-queue +${add.length} / blocked -${drop.length}`);
      const q = s.queue || {};
      const jobs = Object.entries(q).filter(([k]) => !s.archive[k] && s.jobs[k]).map(([k, v]) => ({ ...s.jobs[k], key: k, q: v, door: door(s.jobs[k])?.kind || null }));
      const { running } = await chrome.storage.local.get("running");
      return { jobs, sentToday: sentTodayOf(s), cap: DAILY_CAP, running: !!running, toView: Object.keys(s.jobs).filter(k => s.jobs[k].needsView && !s.archive[k]).length, linkedinWaitMin: Math.ceil(linkedinWait({ lastLinkedInAt: s.linkedinLastAt }) / 60e3) };
    }
    if (msg.type === "run") { await chrome.storage.local.set({ running: true }); await nextEasy(); notify(); return { ok: true }; }
    if (msg.type === "stop") { await chrome.storage.local.set({ running: false }); await chrome.alarms.clear("li-next"); notify(); return { ok: true }; }
    if (msg.type === "open") return await openAndFill(msg.key);
    if (msg.type === "fillHere") return await fillHere();
    if (msg.type === "alerts") return await scanAlerts();
    if (msg.type === "remove") { await updateState(s => { if (s.queue) delete s.queue[msg.key]; }, `extension remove from queue: ${msg.key}`); notify(); return { ok: true }; }
    if (msg.type === "sentByHand") { await markSent(msg.key, "assaf"); return { ok: true }; }
    return { error: "unknown message" };
  })().then(reply, e => reply({ error: String(e.message || e) }));
  return true; // async reply
});
