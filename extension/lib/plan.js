// plan.js — the auto-apply brain (Assaf 02 Dec). Pure: no chrome.*, so node --test can run it.
// decide(job, ctx) says which route a job takes, what goes with it, and when LinkedIn may be touched again.

export const THRESHOLD = 70;                 // fit >= 70 → auto; below → waits for Assaf
export const LINKEDIN_GAP_MS = 45 * 60e3;    // LinkedIn only: 45 min between any two actions
export const KEYWORDS = ["product ai", "automation", "gtm engineer", "marketing automation", "מנהל מוצר אוטומציות"];

// Assaf 18 Nov: only systems where you apply WITHOUT creating an account.
const NEEDS_ACCOUNT = /myworkdayjobs\.com|workday\.com|icims\.com|taleo\.net|successfactors|sapsf\.|oraclecloud\.com|brassring|kenexa|avature/i;
export function door(j) {
  const links = { ...(j.links || {}) };
  const urls = [links.apply, links.careers, ...Object.values(links), j.applyUrl, j.url].filter(Boolean);
  if (urls.some(u => NEEDS_ACCOUNT.test(u))) return null;
  for (const u of urls) {
    if (/greenhouse\.io/.test(u)) return { kind: "greenhouse", url: u };
    if (/jobs\.(eu\.)?lever\.co\//.test(u)) return { kind: "lever", url: u.replace(/\/(apply)?\/?(\?.*)?$/, "") + "/apply" };
    if (/jobs\.ashbyhq\.com\//.test(u)) return { kind: "ashby", url: u.replace(/\/(application)?\/?(\?.*)?$/, "") + "/application" };
    if (/comeet\.(com|co)\/jobs\//.test(u)) return { kind: "comeet", url: u };
    if (/apply\.workable\.com\//.test(u)) return { kind: "workable", url: u };
    if (/jobs\.smartrecruiters\.com\//.test(u)) return { kind: "smartrecruiters", url: u };
    if (/\.careers\.hibob\.com|\.teamtailor\.com|\.recruitee\.com|\.bamboohr\.com\/careers|\.breezy\.hr|\.jobs\.personio\./.test(u)) return { kind: "no-account-ats", url: u };
  }
  for (const u of [links.careers, links.apply].filter(Boolean))
    if (/[?&]coref=|comeet/i.test(u)) return { kind: "comeet", url: u };
    else if (/[?&]gh_jid=/.test(u)) return { kind: "greenhouse", url: u };
  return null;
}

const JERUSALEM = /jerusalem|ירושלים|beit\s*shemesh|בית\s*שמש|mevaseret|מבשרת/i;
const ISRAEL = /israel|ישראל|tel\s*aviv|תל\s*אביב|herzliya|הרצליה|haifa|חיפה|ramat\s*gan|רמת\s*גן|petah|פתח\s*תקו|ra'?anana|רעננה|netanya|נתניה|rehovot|רחובות|kfar\s*saba|כפר\s*סבא|hod\s*hasharon|הוד\s*השרון|yokneam|יקנעם|be'?er\s*sheva|באר\s*שבע|rishon|ראשון|holon|חולון|modi'?in|מודיעין|caesarea|קיסריה|or\s*yehuda|אור\s*יהודה|airport\s*city|remote/i;
const BOARD = /alljobs\.co\.il|jobmaster\.co\.il|drushim\.co\.il/i;

// Assaf 02 Dec: never apply to VP roles or roles that manage people.
// The JD decides, not the title: a "Head of" with no team in the JD may go; a JD that asks to manage people is skipped.
const NO_VP = /\bvp\b|vice\s*president|סמנכ"?ל|סגן\s*נשיא/i;
const MGMT_TITLE = /\bdirector\b|head of|team lead|tech lead|group (manager|lead)|engineering manager|ראש צוות|ראש קבוצה|ראש תחום|מנהל(ת)? (צוות|קבוצה|מחלקה)|דירקטור/i;
const MGMT_JD = /people manag|direct reports|manag(e|ing) (a|the|our)? ?team|lead(ing)? (a|the)? ?team of|build and lead|hire and (lead|manage)|mentor and manage|managing managers|ניהול (צוות|עובדים|אנשים)|ניסיון בניהול|הובלת צוות|ניהול ישיר/i;
export function excludedRole(j) {
  const t = String(j.title || ""), jd = String(j.desc || j.description || "");
  if (NO_VP.test(t)) return { route: "skip", reason: "תפקיד VP" };
  if (jd.length > 200) return MGMT_JD.test(jd) ? { route: "skip", reason: "התיאור דורש ניהול אנשים" } : null;
  // no JD to read: a management title waits for Assaf instead of going out or being dropped
  return MGMT_TITLE.test(t) ? { route: "approval", reason: "כותרת ניהולית, אין תיאור לבדוק" } : null;
}

// ctx: { now, lastLinkedInAt (ISO|null), archive (state.archive) }
export function decide(j, ctx = {}) {
  const loc = String(j.location || "");
  if (JERUSALEM.test(loc)) return { route: "skip", reason: "ירושלים" };
  if (!ISRAEL.test(loc)) return { route: "skip", reason: "מחוץ לישראל" };
  const ex = excludedRole(j); if (ex) return ex;
  if (j.fit == null || j.fit < THRESHOLD) return { route: "approval", reason: `ציון ${j.fit ?? "—"} מתחת ל-${THRESHOLD}` };

  // Assaf 02 Dec: Easy Apply = CV only. Career pages and other boards = CV + cover + portfolio + note.
  const full = { cv: true, cover: true, portfolio: true, note: true };
  // Assaf 02 Dec: LinkedIn + company pages only — a company that already got a CV is blocked for good. Other boards: no block.
  const blocked = companyBlocked(j, ctx.archive);
  const B = { route: "skip", reason: "חברה חסומה – כבר נשלחו קו״ח", blocked: true };
  if (j.easyApply) return blocked ? B : { route: "easy_apply", attach: { cv: true, cover: false, portfolio: false, note: false }, waitMs: linkedinWait(ctx), contact: contactPlan(j) };
  const d = door(j);
  if (d) return blocked ? B : { route: "career", door: d, attach: full, waitMs: 0, contact: contactPlan(j) };
  const board = [j.url, j.applyUrl].find(u => BOARD.test(u || ""));
  if (board) return { route: "board", url: board, attach: full, waitMs: 0, contact: contactPlan(j) };
  return { route: "manual", reason: "אין טופס בלי הרשמה (Workday / חשבון)" };
}

export function linkedinWait({ now = Date.now(), lastLinkedInAt = null } = {}) {
  if (!lastLinkedInAt) return 0;
  return Math.max(0, new Date(lastLinkedInAt).getTime() + LINKEDIN_GAP_MS - now);
}

// Runs only after the application is sent (Assaf 02 Dec). Two LinkedIn actions, each paced by the 45-min gap.
// Never attaches the CV (standing rule): the message only says it was sent through the official channel.
export function contactPlan(j) {
  const name = String(j.poster || "").trim();
  if (!name) return null;
  const first = name.split(/\s+/)[0];
  const he = j.lang === "he";
  const connect = (he
    ? `היי ${first}, ראיתי שפרסמת את משרת ${j.title} ב-${j.company}. הגשתי מועמדות ואשמח להתחבר.`
    : `Hi ${first}, I saw your post for the ${j.title} role at ${j.company}. I just applied and would love to connect.`).slice(0, 300);
  const followUp = he
    ? `תודה על החיבור ${first}. הגשתי קורות חיים למשרת ${j.title} דרך האתר, ואשמח לשמוע אם יש התאמה.`
    : `Thanks for connecting, ${first}. I sent my CV for the ${j.title} role through your site and would be glad to hear if there's a fit.`;
  return { name, connect, followUp };
}

// Jobs that go into the send queue by themselves: fit >= 70 and an auto route. Below 70 stays manual ("לשליחה ←").
export function autoQueueKeys(s, now = Date.now()) {
  const out = [];
  for (const [k, j] of Object.entries(s.jobs || {})) {
    if (s.archive?.[k] || s.queue?.[k]) continue;
    const r = decide(j, { now, archive: s.archive });
    if (["easy_apply", "career", "board"].includes(r.route)) out.push([k, r.route]);
  }
  return out;
}

const cnorm = s => String(s || "").toLowerCase().replace(/[^a-z֐-׿0-9]/g, "");
export function companyBlocked(j, archive = {}) {
  const c = cnorm(j.company);
  if (!c || c === cnorm("(חסוי)")) return false;
  return Object.values(archive).some(a => a.status === "sent" && a.route !== "board" && cnorm(a.company) === c);
}

// Queued jobs whose company is now blocked → take them out of the queue.
export function blockedQueueKeys(s, now = Date.now()) {
  return Object.keys(s.queue || {}).filter(k => s.jobs?.[k] && !s.archive?.[k] && decide(s.jobs[k], { now, archive: s.archive }).blocked);
}

// ---- LinkedIn Job Alerts by email (Assaf 02 Dec) ----
// The email gives title, company, city and the job id; no JD, no post date. Discovery only:
// new jobs then get one passive LinkedIn page view (VIEW_GAP_MS apart) to read the JD, date, Easy Apply, poster.
export const DAILY_CAP = 25;              // Assaf 02 Dec: max 25 CVs a day, all routes together
export const VIEW_GAP_MS = 5 * 60e3;      // page views only (no apply, no invite); actions keep the 45-min gap
export const ALERT_WINDOW_MS = 48 * 3600e3;

const TAG = /^(this company is actively hiring|actively recruiting|fast growing|\d+ (connections?|school alumn?i?)|be an early applicant|easy apply|promoted|.*starting at \$)/i;
export function parseAlertEmail(text) {
  const out = [], parts = String(text || "").split(/View job: https:\/\/www\.linkedin\.com\/comm\/jobs\/view\/(\d+)/);
  for (let i = 1; i < parts.length; i += 2) {
    let seg = parts[i - 1].split(/-{10,}/).pop();
    seg = seg.split(/\n(?=[^\n]*(new jobs? match|job alert for|<strong|Edit alert|See all jobs))[^\n]*\n/i).pop();
    const lines = seg.split("\n").map(l => l.replace(/<[^>]+>/g, "").trim()).filter(l => l && !TAG.test(l) && !/^(see all jobs|edit alert|new jobs from|your job alert|\d+ new jobs?)/i.test(l) && !/^https?:/.test(l));
    if (lines.length >= 3) out.push({ liId: parts[i], title: lines[0], company: lines[1], location: lines[2] });
  }
  return out;
}

export const jobKey = j => cnorm(j.company).slice(0, 10) + "|" + cnorm(j.title).slice(0, 24); // = core/rules.py key_of

// emails: [{ date (ISO), body }] → new Israel jobs from the last 48h that the dashboard has never seen
export function alertJobs(emails, s, now = Date.now()) {
  const seenIds = new Set(Object.values(s.jobs || {}).map(j => String(j.url || "").match(/jobs\/view\/(\d+)/)?.[1]).filter(Boolean));
  const seenKeys = new Set([...Object.keys(s.jobs || {}), ...Object.keys(s.archive || {})]);
  const out = new Map();
  for (const e of emails) {
    if (now - new Date(e.date).getTime() > ALERT_WINDOW_MS) continue;
    for (const j of parseAlertEmail(e.body)) {
      const key = jobKey(j);
      if (seenIds.has(j.liId) || seenKeys.has(key) || out.has(key)) continue;
      if (JERUSALEM.test(j.location) || !ISRAEL.test(j.location)) continue;
      out.set(key, { key, ...j, url: `https://www.linkedin.com/jobs/view/${j.liId}/`, alertAt: e.date });
    }
  }
  return [...out.values()];
}
