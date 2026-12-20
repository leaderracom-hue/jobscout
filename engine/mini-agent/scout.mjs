// scout.mjs — Israel job scout: one keyword + location -> LinkedIn, Indeed, Drushim, AllJobs (+ JobMaster) via Apify -> one filtered list.
// Every live run spends Apify money: run it only with Assaf's OK for that run. --dry and --replay spend nothing.
//
//   node mini-agent/scout.mjs "marketing automation" [--loc all|tlv|center|north|south|jerusalem|remote] [--days 1|3|7|14]
//        [--boards linkedin,indeed,drushim,alljobs,careers,jobmaster,drushimapify] [--free] [--rows 30] [--he "אוטומציה שיווקית"] [--all-titles] [--match] [--dry]
//   drushim + careers are FREE (plain HTTP: Drushim search pages, Comeet/Greenhouse/Lever/Ashby boards from ats-companies.json).
//   --free = only the free sources ($0, no Apify). drushimapify = the old paid Drushim actor, kept as a fallback.
//   node mini-agent/scout.mjs "marketing automation" --replay runs/il-boards-test-2026-11-11     (re-filter saved raw files, $0)
//
// Output: runs/scout/<stamp>-<slug>/  raw/<board>.json · results.json · results.csv (Excel-ready, Hebrew safe)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env, RUNS_DIR } from "../env.mjs";
import { drushim as drushimFree, careers as careersFree, discoverAts, workable as workableFree, workableIL as workableILFree, himalayas as himalayasFree, remotive as remotiveFree, remoteok as remoteokFree, arbeitnow as arbeitnowFree } from "./sources-free.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DICT = JSON.parse(fs.readFileSync(path.join(HERE, "dictionary.json"), "utf8"));

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const KW = argv.find(a => !a.startsWith("--") && argv[argv.indexOf(a) - 1]?.startsWith("--") !== true) || argv[0];
if (!KW || KW.startsWith("--")) { console.log('usage: node mini-agent/scout.mjs "marketing automation" [--loc center] [--days 7] [--dry]'); process.exit(1); }
const kwKey = KW.trim().toLowerCase();
const EN_FLAG = flag("en", ""); // 22 Nov: the app passes an English term when the keyword is Hebrew, so LinkedIn is always searched in English
const SEARCH = (typeof EN_FLAG === "string" && EN_FLAG) || (JSON.parse(fs.readFileSync(path.join(HERE, "dictionary.json"), "utf8"))[kwKey] || {}).en || KW; // what the boards get ("product ai" → "AI product manager")
const entry = DICT[kwKey] || {};
const HE = flag("he", entry.he || "");
const LOC = flag("loc", "all");
const DAYS = +flag("days", 7);
const ROWS = +flag("rows", 30);
const ROWS_DEFAULT = { linkedin: 70, alljobs: 25, jobmaster: 35, indeed: 70 }; // 29 Nov (cost): 91% of pulled jobs were already known (35.6 found vs 3.2 new per keyword); newest-first, so the cut drops old rows // 19 Nov: JobMaster 40 -> 70 (79% of its 40+ jobs get sent) // Assaf 12 Nov: 70 per board; 18 Nov: AllJobs 40 (70 + full details never finished), JobMaster 40
const R = b => (flag("rows", false) ? ROWS : ROWS_DEFAULT[b] || ROWS);
const BOARDS_ASKED = String(flag("free", false) ? "drushim,careers" : flag("boards", "linkedin,drushim,alljobs,jobmaster,careers")).split(",").map(s => s.trim()).filter(Boolean);
const BOARDS = BOARDS_ASKED.filter(b => !["drushim", "alljobs", "jobmaster", "drushimapify", "indeed"].includes(b) || String(flag("regions", "IL")).toUpperCase().includes("IL")) // Israeli boards only when Israel is selected
  .filter(b => !["himalayas", "remotive", "remoteok", "arbeitnow", "gofractional", "remoteagg"].includes(b) || String(flag("regions", "IL")).toUpperCase().includes("EEA")); // remote / EEA boards only when EEA is selected
const DRY = !!flag("dry", false), MATCH = !!flag("match", false), ALL_TITLES = !!flag("all-titles", false);
const REPLAY = flag("replay", "");
// 21 Nov: where (IL / EEA), how (remote / hybrid / onsite) and what contract (full / part / contract / freelance) — terms, not keywords
const REGIONS_SEL = String(flag("regions", "IL")).split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
const WT = String(flag("wt", "") || "").split(",").map(s => s.trim()).filter(Boolean);
const JT = String(flag("jt", "") || "").split(",").map(s => s.trim()).filter(Boolean);
const LI_GEO = { IL: { location: "Israel", geoId: "101620260" }, EEA: { location: "European Union", geoId: "91000000" } }; // 91000000 verified 21 Nov (EU jobs)
const WT_CODE = { remote: "2", hybrid: "3", onsite: "1" }, JT_CODE = { full: "F", part: "P", contract: "C", freelance: "C,T" };
// 22 Nov: measured - the actor returns 0 items (4 s, no error) whenever f_WT is in the URL, and 70 without filters. Filters are NOT sent to LinkedIn; the app's scoring reads the arrangement / type from the post.
const liFilters = () => ""; const liFiltersOff = () => (WT.length ? `&f_WT=${encodeURIComponent(WT.map(w => WT_CODE[w]).filter(Boolean).join(","))}` : "")
  + (JT.length ? `&f_JT=${encodeURIComponent([...new Set(JT.flatMap(t => (JT_CODE[t] || "").split(",")).filter(Boolean))].join(","))}` : "");
const IL_ONLY = new Set(["drushim", "alljobs", "jobmaster", "drushimapify", "indeed"]); // Israeli boards: skipped when Israel is not selected

// ---------- actors ----------
const PUB = d => d <= 1 ? "r86400" : d <= 7 ? "r604800" : "r2592000";
const NEAR = d => String([1, 3, 7, 14].find(x => x >= d) || 14);
const half = Math.ceil(ROWS / 2);
const ACTORS = {
  // LinkedIn's own keyword search URL (title + description, Israel geoId, exact hours) so results match what the site shows;
  // the old "titles" input searched job titles only and missed ~60% of what LinkedIn lists (11 Nov check: 12/30).
  linkedin: { id: "bebity/linkedin-jobs-scraper", perItem: 0.0015, runs: () => REGIONS_SEL.filter(r => LI_GEO[r]).map(r => ({ startUrls: [{ url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(SEARCH)}&location=${encodeURIComponent(LI_GEO[r].location)}&geoId=${LI_GEO[r].geoId}&f_TPR=r${DAYS * 86400}&sortBy=DD${liFilters()}` }], maxRowsPerUrl: R("linkedin"), rows: R("linkedin") })) },
  indeed:   { id: "valig/indeed-jobs-scraper", perItem: 0.0001, start: 0.001, runs: () => [{ country: "il", title: SEARCH, limit: R("indeed"), datePosted: NEAR(DAYS) }] },
  drushimapify: { id: "blackfalcondata/drushim-scraper", perItem: 0.002, start: 0.01, runs: () => [{ query: SEARCH, maxResults: HE ? half : ROWS, maxPages: 3 }, ...(HE ? [{ query: HE, maxResults: half, maxPages: 3 }] : [])] },
  alljobs:  { id: "getascraper/alljobs-scraper", perItem: 0.0018, runs: () => [{ keywords: [SEARCH, HE].filter(Boolean), maxItems: R("alljobs"), postedWithinDays: DAYS, detailMode: "always" }] },
  // 21 Nov (Assaf OK): paid remote / project sources, only with EEA (Upwork removed 21 Nov by Assaf)
  gofractional: { id: "getascraper/gofractional-scraper", perItem: 0.002, start: 0.001, runs: () => [{ scrapeMode: "jobs", searchQuery: "product", vertical: "product", enrichDetails: true, maxItems: 10, proxyConfiguration: { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" } }] },
  remoteagg: { id: "memo23/remote-jobs-aggregator", perItem: 0.002, start: 0.0001, runs: () => [{ searchKeyword: SEARCH, timeFilter: DAYS <= 1 ? "24h" : DAYS <= 7 ? "7d" : "30d", includeDescription: true, maxItems: 50 }] },
  jobmaster:{ id: "getascraper/jobmaster-scraper", perItem: 0.0015, runs: () => [{ searchQueries: [SEARCH, HE].filter(Boolean), maxItems: R("jobmaster"), maxItemsPerQuery: HE ? Math.ceil(R("jobmaster") / 2) : R("jobmaster"), sortBy: "newest" }] },
};
const FREE = {
  drushim: () => drushimFree([...new Set([SEARCH, HE, ...(entry.drushimQueries || [])].filter(Boolean))], { pages: 5 }), // 19 Nov: 3 -> 5 pages (75% of its 40+ jobs get sent). Drushim ranks by relevance, so breadth = freshness
  careers: () => careersFree({ regions: REGIONS_SEL }),
  // 21 Nov: free remote / EEA APIs - run only when EEA is selected (see BOARDS)
  workable: async () => { // 20 Dec: Israeli postings when IL is selected, remote-for-EEA postings when EEA is selected
    const parts = [];
    if (REGIONS_SEL.includes("IL")) for (const q of [...new Set([SEARCH, HE].filter(Boolean))]) parts.push(await workableILFree(q));
    if (REGIONS_SEL.includes("EEA")) parts.push(await workableFree(SEARCH));
    return { items: parts.flatMap(p => p.items), log: { parts: parts.map(p => p.log) } };
  },
  himalayas: () => himalayasFree(SEARCH),
  remotive: () => remotiveFree(SEARCH),
  remoteok: () => remoteokFree(),
  arbeitnow: () => arbeitnowFree(),
};
for (const b of BOARDS) if (!ACTORS[b] && !FREE[b]) { console.log("unknown board:", b, "— use", [...Object.keys(ACTORS), ...Object.keys(FREE)].join(",")); process.exit(1); }
const PAID = BOARDS.filter(b => ACTORS[b]), FREEB = BOARDS.filter(b => FREE[b]);
const estimate = () => PAID.reduce((s, b) => { const a = ACTORS[b]; const n = a.runs().length; return s + n * (a.start || 0) + R(b) * a.perItem; }, 0);

// ---------- normalize ----------
const iso = v => { if (!v) return ""; if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return v + "T21:59:59.000Z"; const d = new Date(v); return isNaN(d) ? "" : d.toISOString(); }; // full time; a bare date = end of that Israeli day ("dayOnly")
const relDays = s => { // "פורסם לפני 4 שעות" / "לפני 2 ימים" / "5 hours ago" -> ISO time
  if (!s) return ""; const m = String(s).match(/(\d+)\s*(דקות|דקה|שעות|שעה|ימים|יום|minutes?|hours?|days?|weeks?)/); if (!m) return "";
  const n = +m[1], unit = /דק|minute/.test(m[2]) ? 6e4 : /שע|hour/.test(m[2]) ? 36e5 : /week/.test(m[2]) ? 6048e5 : 864e5;
  return new Date(Date.now() - n * unit).toISOString();
};
const NORM = {
  linkedin: j => ({ applyUrl: j.applyUrl && !/linkedin.com/.test(j.applyUrl) ? j.applyUrl : "", title: j.title, company: j.companyName, location: j.location, posted: relDays(j.postedTime) || iso(j.publishedAt), url: j.jobUrl, easyApply: j.applyType === "EASY_APPLY", poster: j.posterFullName || "", applicants: j.applicationsCount || "", desc: j.description }),
  indeed:   j => ({ applyUrl: j.jobUrl && !/indeed./.test(j.jobUrl) ? j.jobUrl : "", title: j.title, company: j.employer?.name, location: j.location?.city || j.location?.formatted?.long || "", posted: iso(j.datePublished), url: j.url, desc: j.description?.text || "" }),
  drushimapify: j => ({ title: j.title, company: j.company, location: j.location || j.locationEnglish, posted: iso(j.postedAt || j.postedDate), url: j.portalUrl || j.applyUrl, desc: [j.description, j.requirements].filter(Boolean).join("\n") }),
  drushim:  j => j.jobCode ? NORM.drushimapify(j) : j,   // free fetcher already normalized; old Apify raw files still replay
  careers:  j => j,
  workable: j => j, himalayas: j => j, remotive: j => j, remoteok: j => j, arbeitnow: j => j,
  alljobs:  j => { // detailMode "always" fills companyName; on confidential posts it sometimes carries the breadcrumb/title instead
    const crumb = s => String(s || "").replace(/^.*»\s*/, "").trim();
    const title = crumb(j.title), co = String(j.companyName || j.company || "");
    const company = j.isConfidentialCompany || co.includes("»") || crumb(co) === title ? "(חסוי)" : co;
    return { title, company, location: j.location, posted: iso(j.postedAt), url: j.url, desc: [j.description, j.requirements].filter(Boolean).join("\n") }; },
  gofractional: j => ({ title: j.title, company: j.companyName, location: "Remote" + (j.country ? ", " + j.country : ""), posted: iso(j.createdAt), url: j.url, desc: String(j.jobDescription || ""), workplace: j.remote ? "remote" : "", region: "EEA", project: true }),
  remoteagg: j => ({ title: j.title, company: j.companyName, location: "Remote, " + ((j.applicantCountries || []).join(" / ") || j.location || "anywhere"), posted: iso(j.postedDate), url: j.applyUrl || j.url, desc: String(j.descriptionText || j.description || "").replace(/<[^>]+>/g, " "), workplace: "remote", region: "EEA", _countries: j.applicantCountries || [] }),
  jobmaster:j => ({ title: j.title, company: j.companyName, location: j.location, posted: relDays(j.postedRelative), url: j.url, desc: [j.descriptionText, j.requirementsText].filter(Boolean).join("\n") }),
};

// ---------- filters ----------
const REGIONS = {
  tlv: /tel.?aviv|תל.?אביב|יפו/i,
  center: /tel.?aviv|תל.?אביב|יפו|petah|petach|פתח.?תקו|herzl|הרצלי|ramat.?gan|רמת.?גן|givat|גבעתיים|holon|חולון|bat.?yam|בת.?ים|rishon|ראשון|rehovot|רחובות|ness.?ziona|נס.?ציונה|ra.?anana|רעננה|kfar.?saba|כפר.?סבא|hod.?hasharon|הוד.?השרון|netanya|נתניה|bnei.?brak|בני.?ברק|airport|איירפורט|lod|לוד|modi.?in|מודיעין|ramla|רמלה|yavne|יבנה|rosh.?ha.?ayin|ראש.?העין|or.?yehuda|אור.?יהודה|kiryat.?ono|קרית.?אונו|center|מרכז|shoham|שוהם|be.?er.?yaakov|באר.?יעקב/i,
  north: /haifa|חיפה|north|צפון|yokneam|יקנעם|nazareth|נצרת|karmiel|כרמיאל|akko|acre|עכו|nahariya|נהריה|caesarea|קיסריה|hadera|חדרה|tiberias|טבריה|migdal|מגדל.?העמק|afula|עפולה|harish|חריש|kiryat.?(ata|bialik|motzkin|yam)|קרית.?(אתא|ביאליק|מוצקין|ים)/i,
  south: /be.?er.?sheva|באר.?שבע|ashdod|אשדוד|ashkelon|אשקלון|eilat|אילת|south|דרום|kiryat.?gat|קרית.?גת|dimona|דימונה/i,
  jerusalem: /jerusalem|ירושלים|beit.?shemesh|בית.?שמש|mevaseret|מבשרת/i,
  remote: /remote|מהבית|היברידי|hybrid|from home/i,
};
const vague = l => !l || /^\s*(israel|ישראל|—|-)?\s*$/i.test(l);
const locOk = j => LOC === "all" || vague(j.location) || REGIONS[LOC]?.test(j.location) || (LOC === "remote" && REGIONS.remote.test(j.desc || ""));
const daysOk = j => !j.posted || (Date.now() - new Date(j.posted)) / 36e5 <= DAYS * 24 + 1;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\//g, "\\/?").replace(/\s+/g, "[\\s/-]*");
const rx = s => new RegExp(/^[\x00-\x7f]+$/.test(s) ? `\\b${esc(s)}\\b` : esc(s), "i"); // Latin terms on word edges ("unica" must not hit "Communications")
const includes = [KW, SEARCH, HE, ...(entry.include || [])].filter(Boolean).map(rx);
const requireAlso = (entry.requireAlso || []).map(rx);
const blockTitles = (entry.blockTitles || []).map(rx), keepIfTitle = (entry.keepIfTitle || []).map(rx), hardBlock = (entry.hardBlockTitles || []).map(rx);
const kwWords = kwKey.split(/\s+/).filter(w => w.length > 2);
const EXCLUDE = /\bqa\b|בודק|בדיקות|לוגיסט|תעשייתי|מכשור|בקרה|הדרכה|נהג|מחסן|טכנאי|qa automation|test automation/i;
const EXCLUDE_DEV = /מפתח|פיתוח|developer|engineer/i;           // off for keywords that want builders (allowDev)
const exclusionApplies = !entry.noExclude && !EXCLUDE.test(KW);
function titleVerdict(t) {
  t = String(t || "");
  if (exclusionApplies && EXCLUDE.test(t)) return "out";
  if (exclusionApplies && !entry.allowDev && EXCLUDE_DEV.test(t)) return "out";
  if (requireAlso.length && !requireAlso.some(r => r.test(t))) return "out";
  if (hardBlock.some(r => r.test(t))) return "out";
  if (blockTitles.some(r => r.test(t)) && !keepIfTitle.some(r => r.test(t))) return "out"; // e.g. AI Builder: pure engineering roles, dropped before paying to score them
  if (includes.some(r => r.test(t))) return "in";
  if (kwWords.length > 1 && kwWords.every(w => t.toLowerCase().includes(w))) return "in";
  return "maybe"; // not excluded, just not named in the title
}
// cyber / security: title words, company names, LinkedIn industry (lists in dictionary.json _exclude)
const EXC = DICT._exclude || { titles: [], industries: [], companies: [] };
const reEsc = w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRx = list => list.length ? new RegExp(list.map(w => /^[\x00-\x7f]+$/.test(w) ? `\\b${reEsc(w)}\\b` : reEsc(w)).join("|"), "i") : /$^/; // Latin words on word edges
const CYBER_T = wordRx(EXC.titles), CYBER_C = wordRx(EXC.companies), CYBER_I = wordRx(EXC.industries);
const MED = DICT._exclude_medical || { titles: [], industries: [], companies: [] }; // Assaf 24 Nov: no medical jobs
const MED_T = wordRx(MED.titles), MED_C = wordRx(MED.companies), MED_I = wordRx(MED.industries);
const isCyber = (j, it = {}) => CYBER_T.test(j.title || "") || CYBER_C.test(j.company || "") || CYBER_I.test([it.sector, ...(it.companyIndustries ? [].concat(it.companyIndustries) : [])].join(" "))
  || MED_T.test(j.title || "") || MED_C.test(j.company || "") || MED_I.test([it.sector, ...(it.companyIndustries ? [].concat(it.companyIndustries) : [])].join(" "));
// Hebrew boards write vague titles ("מנהל/ת E-commerce") and put the substance in the description:
// there a "maybe" title passes when the description names at least 2 different terms from the keyword's list.
const DESC_BOARDS = new Set(["linkedin", "drushim", "drushimapify", "alljobs", "jobmaster", "gofractional", "remoteagg"]); // linkedin too: its search matches descriptions
const FAMILY = /שיווק|marketing|דיגיט|digital|crm|מוצר|product|לקוחות|customer|e-?commerce|growth|אוטומצ|automation|מערכות|\bai\b|בינה מלאכותית|gtm|revops|פרויקט|project|מאמן|trainer|תיוג/i;
const core = [KW, SEARCH, HE].filter(Boolean).map(rx);
const descOk = d => { d = String(d || ""); return core.some(r => r.test(d)) || includes.filter(r => r.test(d)).length >= 3; };
const relevant = (b, j) => { const v = titleVerdict(j.title); return v === "in" || (v === "maybe" && DESC_BOARDS.has(b) && FAMILY.test(j.title || "") && descOk(j.desc)); };
const GTM_RX = /\bgtm\b/i;
const normKey = j => (String(j.company || "").toLowerCase().replace(/[^a-z֐-׿0-9]/g, "").slice(0, 10)) + "|" + String(j.title || "").toLowerCase().replace(/[^a-z֐-׿0-9]/g, "").slice(0, 24);

// ---------- apify ----------
const T = env.APIFY_API_TOKEN;
async function apify(pathname, init = {}) { const r = await fetch("https://api.apify.com/v2" + pathname, { ...init, headers: { ...(init.headers || {}), Authorization: "Bearer " + T } }); return r.json(); } // Assaf 25 Nov: token in a header, never in the URL
// timeoutSecs: Apify stops the run there and keeps every job already saved (pay-per-result → you pay only for those).
// AllJobs fetches each job page and was the slowest source (~2 min); LinkedIn ~40–65 s. Capping both halves a search.
const TIMEOUT = { "getascraper/alljobs-scraper": 180, "bebity/linkedin-jobs-scraper": 90 }; // 18 Nov: AllJobs 75s timed out with nothing saved -> 40 rows, 180s
async function runActor(id, input) {
  const start = await apify(`/acts/${id.replace("/", "~")}/runs?waitForFinish=60&maxTotalChargeUsd=0.25${TIMEOUT[id] ? "&timeout=" + TIMEOUT[id] : ""}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  let run = start.data; if (!run) throw new Error("start failed: " + JSON.stringify(start.error || start).slice(0, 200));
  const t0 = Date.now();
  while (!["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(run.status) && Date.now() - t0 < 420000) run = (await apify(`/actor-runs/${run.id}?waitForFinish=60`)).data;
  const items = await apify(`/datasets/${run.defaultDatasetId}/items?clean=1`);
  return { status: run.status, items: Array.isArray(items) ? items : [] };
}

// ---------- main ----------
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const OUT = flag("out", "") ? path.resolve(flag("out")) : path.join(RUNS_DIR, "scout", `${stamp}-${kwKey.replace(/[^a-z0-9א-ת]+/g, "-")}${REPLAY ? "-replay" : ""}`);
console.log(`\nscout: "${KW}"${HE ? ` + "${HE}"` : ""} · loc ${LOC} · ${DAYS} days · boards ${BOARDS.join(", ")} · rows ${BOARDS.filter(b => ACTORS[b]).map(b => b + " " + R(b)).join(", ")}`);
console.log(`estimated Apify cost: $${estimate().toFixed(3)}${REPLAY ? " (replay: $0)" : ""}`);
if (DRY) { for (const b of PAID) console.log(" ", b.padEnd(9), ACTORS[b].id, JSON.stringify(ACTORS[b].runs())); for (const b of FREEB) console.log(" ", b.padEnd(9), "free (plain HTTP)"); process.exit(0); }

const raw = {}; const runLog = [];
if (REPLAY) {
  const dir = path.resolve(REPLAY);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".json") && !f.startsWith("_") && !/borderline|gotfriends/.test(f))) {
    const b = f.split(/[_.]/)[0]; if (!BOARDS.includes(b)) continue;
    (raw[b] ||= []).push(...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  }
} else {
  let lim = null;
  if (PAID.length) {
    if (!T) { console.log("APIFY_API_TOKEN missing"); process.exit(1); }
    lim = (await apify("/users/me/limits")).data;
    const left = lim.limits.maxMonthlyUsageUsd - lim.current.monthlyUsageUsd;
    console.log(`Apify budget left: $${left.toFixed(2)}`);
    if (left < estimate() * 2) { console.log("not enough Apify budget for a safe run — stopping"); process.exit(2); }
  }
  fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });
  await Promise.all([
    ...PAID.flatMap(b => ACTORS[b].runs().map(async (input, i) => {
      const t0 = Date.now();
      try { const r = await runActor(ACTORS[b].id, input); (raw[b] ||= []).push(...r.items); runLog.push({ board: b, run: i, status: r.status, items: r.items.length, sec: Math.round((Date.now() - t0) / 1000) }); }
      catch (e) { runLog.push({ board: b, run: i, error: e.message }); }
    })),
    ...FREEB.map(async b => {
      const t0 = Date.now();
      try { const r = await FREE[b](); (raw[b] ||= []).push(...r.items); runLog.push({ board: b, free: true, items: r.items.length, sec: Math.round((Date.now() - t0) / 1000), detail: r.log }); }
      catch (e) { runLog.push({ board: b, free: true, error: e.message }); }
    }),
  ]);
  for (const [b, items] of Object.entries(raw)) fs.writeFileSync(path.join(OUT, "raw", `${b}.json`), JSON.stringify(items, null, 1));
  if (lim) { const after = (await apify("/users/me/limits")).data.current.monthlyUsageUsd; runLog.push({ spentUsd: +(after - lim.current.monthlyUsageUsd).toFixed(3) }); }
}
fs.mkdirSync(OUT, { recursive: true });

// normalize + filter + dedupe
const stats = {}; const byKey = new Map();
for (const b of BOARDS) {
  const items = raw[b] || []; const s = stats[b] = { pulled: items.length, title: 0, cyber: 0, loc: 0, days: 0, kept: 0 };
  const seenUrl = new Set();
  for (const it of items) {
    const j = { board: b, ...NORM[b](it) }; j.dayOnly = /T21:59:59\.000Z$/.test(j.posted || "");
    if (!j.url || seenUrl.has(j.url)) continue; seenUrl.add(j.url);
    if (isCyber(j, it)) { s.cyber++; if (process.env.SCOUT_WHY) console.log(`  dropped(cyber/medical) ${b}: ${j.title} · ${j.company} · ${[it.sector, ...[].concat(it.companyIndustries || [])].join("/")}`); continue; }                       // Assaf: never cyber / security
    // Assaf 19 Nov: a job with "GTM" in the title or the description always stays (any keyword, no title/dev/QA filter); cyber, location and age still apply
    if (GTM_RX.test(j.title || "") || GTM_RX.test(j.desc || "")) j.gtm = true;
    if (!ALL_TITLES && !j.gtm && !relevant(b, j)) { s.title++; continue; }
    if (j._countries?.length && !/worldwide|anywhere|global|europe|emea|eu|eea|israel|austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden|norway|iceland/i.test(j._countries.join(" "))) { s.loc++; continue; } // memo23: applicant countries must include Europe / worldwide
    if (!locOk(j)) { s.loc++; continue; }
    if (!daysOk(j)) { s.days++; continue; }
    s.kept++;
    const k = normKey(j);
    if (byKey.has(k)) { const o = byKey.get(k); if (!o.boards.includes(b)) o.boards.push(b); o.links[b] = j.url; if (j.applyUrl && !o.links.apply) o.links.apply = j.applyUrl; if (!o.company || o.company === "(חסוי)") o.company = j.company; continue; }
    byKey.set(k, { ...j, boards: [b], links: { [b]: j.url, ...(j.applyUrl ? { apply: j.applyUrl } : {}) } }); // apply = the company's own application page (for the send agent)
  }
}
let results = [...byKey.values()].sort((a, b) => (b.posted || "").localeCompare(a.posted || ""));

if (MATCH && results.length) {
  const { assess } = await import("../match.mjs");
  console.log(`match brain on ${results.length} jobs (~$${(results.length * 0.0055).toFixed(2)})…`);
  for (const j of results) { try { const a = await assess({ title: j.title, company: j.company, countries: ["Israel"], desc: j.desc }); j.fit = a.fit; j.verdict = a.verdict || ""; } catch (e) { j.fit = null; j.verdict = "error"; } }
  results.sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1));
}

// grow the careers list: companies LinkedIn/Indeed showed that are not on it yet (free, up to 15 per search)
{
  const extraPath = process.env.JOBSCOUT_ATS_EXTRA;
  const known = new Set([...JSON.parse(fs.readFileSync(path.join(HERE, "ats-companies.json"), "utf8")),
    ...(extraPath && fs.existsSync(extraPath) ? JSON.parse(fs.readFileSync(extraPath, "utf8")) : [])].map(c => String(c.name).toLowerCase()));
  const cand = new Map();
  for (const it of raw.linkedin || []) { const n = it.companyName; if (n && !known.has(n.toLowerCase()) && !cand.has(n) && !CYBER_C.test(n)) cand.set(n, { name: n, website: it.companyWebsite, applyUrl: it.applyUrl }); }
  for (const it of raw.indeed || []) { const n = it.employer?.name; if (n && !known.has(n.toLowerCase()) && !cand.has(n) && !CYBER_C.test(n)) cand.set(n, { name: n, applyUrl: it.jobUrl }); }
  const found = cand.size ? await discoverAts([...cand.values()], { max: 15 }) : [];
  fs.writeFileSync(path.join(OUT, "ats-new.json"), JSON.stringify(found, null, 1));
  if (found.length && process.env.JOBENGINE_SERVER !== "1") { // on the PC: add straight to the list
    const list = JSON.parse(fs.readFileSync(path.join(HERE, "ats-companies.json"), "utf8"));
    fs.writeFileSync(path.join(HERE, "ats-companies.json"), JSON.stringify([...list, ...found.filter(f => !list.some(l => l.ats === f.ats && l.slug === f.slug))], null, 1));
  }
  if (found.length) console.log(`careers list: +${found.length} companies (${found.map(f => f.name).join(", ")})`);
}

// write
const slim = results.map(({ desc, ...r }) => ({ ...r, descStart: String(desc || "").replace(/\s+/g, " ").slice(0, 300) }));
fs.writeFileSync(path.join(OUT, "results-full.json"), JSON.stringify(results)); // with full descriptions, for the app's scorer
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ keyword: KW, he: HE, loc: LOC, days: DAYS, boards: BOARDS, runLog, stats, results: slim }, null, 1));
const csvCell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
const cols = ["posted", "title", "company", "location", "boards", "easyApply", "poster", ...(MATCH ? ["fit", "verdict"] : []), "url"];
fs.writeFileSync(path.join(OUT, "results.csv"), "﻿" + [cols.join(","), ...slim.map(r => cols.map(c => csvCell(c === "boards" ? r.boards.join("+") : r[c])).join(","))].join("\n"));

// report
console.log("\nper board (pulled → dropped by title / location / age → kept):");
for (const [b, s] of Object.entries(stats)) console.log(`  ${b.padEnd(9)} ${String(s.pulled).padStart(3)} → -${s.title} / -${s.loc} / -${s.days} → ${s.kept}`);
if (runLog.length) console.log("runs:", JSON.stringify(runLog));
console.log(`\n${results.length} jobs after dedupe:\n`);
for (const r of results) console.log(`  ${r.posted || "  ?       "} ${MATCH ? String(r.fit ?? "-").padStart(3) + " " : ""}${r.boards.join("+").padEnd(16)} ${String(r.title).slice(0, 60).padEnd(60)} · ${String(r.company || "").slice(0, 28)} · ${String(r.location || "").slice(0, 24)}${r.easyApply ? " · Easy Apply" : ""}`);
console.log(`\nsaved: ${OUT}`);
