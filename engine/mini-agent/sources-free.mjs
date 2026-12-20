// sources-free.mjs — the $0 sources for scout.mjs: Drushim search pages (__NEXT_DATA__) and company careers boards
// (Comeet / Greenhouse / Lever / Ashby, list in ats-companies.json from discover-ats.mjs). Plain HTTP, no Apify.
// Every fetcher returns normalized jobs: { title, company, location, posted (YYYY-MM-DD), url, desc }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const iso = v => { if (!v) return ""; if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return v + "T21:59:59.000Z"; const d = new Date(typeof v === "number" ? v : String(v)); return isNaN(d) ? "" : d.toISOString(); };
const strip = h => String(h || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
// careers boards: a big board (Canonical ~5,000 jobs) can need >15 s; a timeout must count as a failure, never as "0 jobs"
async function getBoard(url) { for (let i = 0; i < 2; i++) { const t = await get(url, 40000); if (t) return t; } throw new Error("timeout or HTTP error"); }
async function get(url, ms = 15000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "he-IL,he;q=0.9,en;q=0.8" }, signal: c.signal }); return r.ok ? await r.text() : null; }
  catch { return null; } finally { clearTimeout(t); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Drushim ----------
export async function drushim(queries, { pages = 2, parallel = 3 } = {}) {
  const out = [], log = [], todo = [...new Set(queries.filter(Boolean))];
  await Promise.all(Array.from({ length: parallel }, async () => { // 3 queries at a time, each query's pages in order, ~1 s apart
    for (;;) {
      const q = todo.shift(); if (q === undefined) return;
      for (let n = 1; n <= pages; n++) {
        const html = await get(`https://www.drushim.co.il/jobs/search/${encodeURIComponent(q)}/${n > 1 ? `?page=${n}&` : "?"}sort=date`);
        const m = html && html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (!m) { log.push({ q, page: n, status: html ? "no-data" : "http-error (possible block, stopped)" }); break; }
        let jobs = [], totalPages = 1;
        for (const qr of JSON.parse(m[1])?.props?.pageProps?.dehydratedState?.queries || []) { const p = qr?.state?.data?.pages?.[0]; if (Array.isArray(p?.jobs)) { jobs = p.jobs; totalPages = p.totalPages || 1; } }
        for (const j of jobs) out.push({ title: j.title, company: /חסוי/.test(j.companyName || "") ? "(חסוי)" : j.companyName, location: j.city || (j.cities || []).join(" | "),
          posted: iso(j.publishedAtIso), url: "https://www.drushim.co.il" + j.jobUrl, desc: strip(j.description), hot: !!j.isHot });
        log.push({ q, page: n, jobs: jobs.length });
        if (n >= totalPages) break;
        await sleep(1000);
      }
    }
  }));
  return { items: out, log };
}

// ---------- careers boards ----------
const IL = /israel|ישראל|tel.?aviv|תל.?אביב|herzl|הרצלי|ramat.?gan|רמת.?גן|petah|petach|פתח.?תקו|haifa|חיפה|jerusalem|ירושלים|ra.?anana|רעננה|netanya|נתניה|rehovot|רחובות|holon|חולון|be.?er.?sheva|באר.?שבע|yokneam|יקנעם|kfar.?saba|כפר.?סבא|hod.?hasharon|bnei.?brak|givatayim|rishon|caesarea|airport.?city|modi.?in|ness.?ziona|or.?yehuda|\bIL\b|\bTLV\b/i;

async function comeet(c) {
  const html = await getBoard(`https://www.comeet.com/jobs/${c.slug}/${c.uid}`);
  const m = html.match(/COMPANY_POSITIONS_DATA\s*=\s*(\[[\s\S]*?\]);/); if (!m) return [];
  return JSON.parse(m[1]).map(p => ({ title: p.name, company: p.company_name || c.name, location: [p.location?.city, p.location?.country].filter(Boolean).join(", "),
    posted: iso(p.time_updated), url: p.url_comeet_hosted_page || p.url_active_page,
    // 19 Nov: the board data already carries the post text (custom_fields.details) — without it these jobs scored ~30 for "no description"
    desc: strip((p.custom_fields?.details || []).map(d => `${d.name}: ${d.value}`).join(" \n ")).slice(0, 12000),
    workplace: p.workplace_type || "", il: (p.location?.country || "") === "IL" }));
}
async function greenhouse(c) {
  const t = await getBoard(`https://boards-api.greenhouse.io/v1/boards/${c.slug}/jobs?content=true`);
  return (JSON.parse(t).jobs || []).map(j => ({ title: j.title, company: j.company_name || c.name, location: j.location?.name || "", posted: iso(j.first_published || j.updated_at), url: j.absolute_url, desc: strip(j.content) }));
}
async function lever(c) {
  const t = await getBoard(`https://api.lever.co/v0/postings/${c.slug}?mode=json`);
  const arr = JSON.parse(t); if (!Array.isArray(arr)) return [];
  return arr.map(j => ({ title: j.text, company: c.name, location: [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean).join(" | "), posted: iso(j.createdAt), url: j.hostedUrl, desc: j.descriptionPlain || "" }));
}
async function ashby(c) {
  const t = await getBoard(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.slug)}`); if (!t) return [];
  return (JSON.parse(t).jobs || []).map(j => ({ title: j.title, company: c.name, location: [j.location, ...(j.secondaryLocations || []).map(s => s.location), j.address?.postalAddress?.addressCountry].filter(Boolean).join(" | "),
    posted: iso(j.publishedAt), url: j.jobUrl, desc: j.descriptionPlain || "" }));
}
const FETCH = { comeet, greenhouse, lever, ashby };

// 21 Nov: EU / EEA locations (countries, main cities, "Europe"/"EMEA"/"EU") for the EEA region choice
const EEA = /europe|\bEMEA\b|\bEU\b|\bEEA\b|austria|vienna|belgium|brussels|bulgaria|sofia|croatia|zagreb|cyprus|limassol|nicosia|czech|prague|denmark|copenhagen|estonia|tallinn|finland|helsinki|france|paris|germany|berlin|munich|hamburg|frankfurt|greece|athens|hungary|budapest|ireland|dublin|italy|milan|rome|latvia|riga|lithuania|vilnius|luxembourg|malta|netherlands|amsterdam|rotterdam|poland|warsaw|krakow|wroclaw|portugal|lisbon|porto|romania|bucharest|slovakia|bratislava|slovenia|ljubljana|spain|madrid|barcelona|sweden|stockholm|norway|oslo|iceland|reykjavik|liechtenstein/i;
export async function careers({ concurrency = 16, regions = ["IL"] } = {}) {
  const extra = process.env.JOBSCOUT_ATS_EXTRA && fs.existsSync(process.env.JOBSCOUT_ATS_EXTRA) ? JSON.parse(fs.readFileSync(process.env.JOBSCOUT_ATS_EXTRA, "utf8")) : [];
  const seen = new Set(); const list = [...JSON.parse(fs.readFileSync(path.join(HERE, "ats-companies.json"), "utf8")), ...extra].filter(c => FETCH[c.ats] && !seen.has(c.ats + c.slug) && seen.add(c.ats + c.slug));
  // the boards are the same for every keyword: fetch them once per 30 minutes and reuse (a multi-keyword search pays this once)
  const cacheFile = path.join(process.env.TEMP || process.env.TMPDIR || "/tmp", `jobscout-careers-${list.length}-${[...regions].sort().join("")}.json`);
  try { const c = JSON.parse(fs.readFileSync(cacheFile, "utf8")); if (Date.now() - c.at < 30 * 60000) return { items: c.items, log: { ...c.log, cached: true } }; } catch {}
  const out = []; const log = { boards: list.length, ok: 0, failed: 0, jobsAll: 0 };
  const queue = [...list];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (;;) {
      const c = queue.shift(); if (!c) return;
      try { const jobs = await FETCH[c.ats](c); log.ok++; log.jobsAll += jobs.length;
        for (const j of jobs) {
          const inIL = j.il || IL.test(j.location), inEEA = !inIL && EEA.test(j.location || "");
          if ((inIL && regions.includes("IL")) || (inEEA && regions.includes("EEA"))) out.push({ ...j, ats: c.ats, region: inIL ? "IL" : "EEA" });
        } }
      catch { log.failed++; (log.failedBoards ||= []).push(c.name); }
    }
  }));
  log.jobsIsrael = out.length;
  if (log.ok) try { fs.writeFileSync(cacheFile, JSON.stringify({ at: Date.now(), items: out, log })); } catch {}
  return { items: out, log };
}

// ---------- grow the careers list: find the careers system of companies seen in a search ----------
const ATS_RX = [
  ["comeet", /comeet\.(?:com|co)\/jobs\/([a-z0-9_-]+)\/([0-9A-F]{2}\.[0-9A-F]{3})/i],
  ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i],
  ["lever", /jobs\.(?:eu\.)?lever\.co\/([a-z0-9_.-]+)/i],
  ["ashby", /jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i],
];
const BAD_SLUG = new Set(["embed", "jobs", "api", "v1", "j", "careers", "share"]);
export function sniffAts(text) {
  for (const [ats, rx] of ATS_RX) { const m = String(text || "").match(rx); if (m && !BAD_SLUG.has(m[1].toLowerCase())) return { ats, slug: decodeURIComponent(m[1]).toLowerCase(), uid: m[2] }; }
  return null;
}
// companies = [{ name, website?, applyUrl? }] not on the list yet. Free: the apply link first, then the website and its /careers page.
export async function discoverAts(companies, { max = 15 } = {}) {
  const found = [], queue = companies.slice(0, max);
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (;;) {
      const c = queue.shift(); if (!c) return;
      let hit = sniffAts(c.applyUrl);
      if (!hit && /^https?:/.test(c.website || "")) {
        const base = c.website.replace(/\/+$/, "");
        for (const p of ["", "/careers", "/jobs"]) { const t = await get(base + p, 8000); hit = t && sniffAts(t); if (hit) break; }
      }
      if (hit && FETCH[hit.ats]) { // keep a new board only if it has open jobs in Israel right now
        try { const jobs = await FETCH[hit.ats]({ ...hit, name: c.name }); if (jobs.some(j => j.il || IL.test(j.location))) found.push({ name: c.name, ...hit }); } catch {}
      }
    }
  }));
  return found;
}



// ---------- free remote / EEA job APIs (21 Nov): Workable, Himalayas, Remotive, RemoteOK, Arbeitnow ----------
// Only jobs a person in Israel / the EEA could take: location open to Europe / EEA / EMEA / worldwide / Israel, or not restricted.
const OPEN_TO = /worldwide|anywhere|global|europe|\bemea\b|\beu\b|\beea\b|israel|austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden|norway|iceland|liechtenstein/i;
const openTo = list => { const a = (Array.isArray(list) ? list : [list]).filter(Boolean).map(String); return !a.length || a.some(x => OPEN_TO.test(x)); };
const getJson = async (url, ms = 20000) => { const t = await get(url, ms); try { return t ? JSON.parse(t) : null; } catch { return null; } };
const tag = (o, board) => ({ ...o, region: "EEA", remoteBoard: board });

export async function workable(query, { pages = 3 } = {}) {
  const out = []; const log = { pages: 0 }; let token = "";
  for (let p = 0; p < pages; p++) {
    const j = await getJson(`https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(query)}&workplace=remote${token ? "&pageToken=" + encodeURIComponent(token) : ""}`);
    if (!j) { log.error = "request failed"; break; }
    log.pages++;
    for (const x of j.jobs || []) {
      const country = x.location?.countryName || "";
      const locs = (x.locations || []).filter(l => l !== "TELECOMMUTE");
      if (!openTo([country, ...locs].filter(Boolean))) continue;
      out.push(tag({ title: x.title, company: x.company?.title || "", location: ["Remote", x.location?.city, country].filter(Boolean).join(", "),
        posted: iso(x.created), url: x.url, desc: strip([x.description, x.requirementsSection].filter(Boolean).join(" ")), workplace: x.workplace || "remote",
        language: x.language || "" }, "workable"));
    }
    token = j.nextPageToken; if (!token) break;
  }
  return { items: out, log: { ...log, kept: out.length } };
}

// 20 Dec: Workable's public API also lists jobs by place. location=Israel returns the Israeli postings (any arrangement), $0.
export async function workableIL(query, { pages = 3 } = {}) {
  const out = []; const log = { pages: 0 }; let token = "";
  for (let p = 0; p < pages; p++) {
    const j = await getJson(`https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(query)}&location=Israel${token ? "&pageToken=" + encodeURIComponent(token) : ""}`);
    if (!j) { log.error = "request failed"; break; }
    log.pages++;
    for (const x of j.jobs || []) {
      if (!/israel/i.test(x.location?.countryName || "")) continue; // the API can pad results with other countries
      out.push({ title: x.title, company: x.company?.title || "", location: [x.location?.city, x.location?.countryName].filter(Boolean).join(", "),
        posted: iso(x.created), url: x.url, desc: strip([x.description, x.requirementsSection].filter(Boolean).join(" ")), workplace: x.workplace || "", language: x.language || "" });
    }
    token = j.nextPageToken; if (!token) break;
  }
  return { items: out, log: { ...log, kept: out.length } };
}

export async function himalayas(query, { pages = 3 } = {}) {
  const out = []; const log = { pages: 0 };
  for (let p = 0; p < pages; p++) {
    const j = await getJson(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(query)}&limit=20&offset=${p * 20}`);
    if (!j) { log.error = "request failed"; break; }
    log.pages++;
    for (const x of j.jobs || []) {
      if (!openTo(x.locationRestrictions)) continue;  // empty = anywhere
      out.push(tag({ title: x.title, company: x.companyName, location: "Remote" + ((x.locationRestrictions || []).length ? ", " + x.locationRestrictions.join(" / ") : ", anywhere"),
        posted: iso(+x.pubDate * 1000), url: x.applicationLink || x.guid, desc: strip(x.description || x.excerpt), workplace: "remote" }, "himalayas"));
    }
    if ((j.jobs || []).length < 20) break;
  }
  return { items: out, log: { ...log, kept: out.length } };
}

export async function remotive(query) {
  const j = await getJson(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=100`);
  if (!j) return { items: [], log: { error: "request failed" } };
  const out = (j.jobs || []).filter(x => openTo(x.candidate_required_location)).map(x => tag({ title: x.title, company: x.company_name,
    location: "Remote, " + (x.candidate_required_location || "anywhere"), posted: iso(x.publication_date), url: x.url, desc: strip(x.description), workplace: "remote" }, "remotive"));
  return { items: out, log: { pulled: (j.jobs || []).length, kept: out.length } };
}

export async function remoteok() {  // returns the ~100 newest remote jobs; the engine's title filter keeps the relevant ones
  const j = await getJson("https://remoteok.com/api");
  if (!Array.isArray(j)) return { items: [], log: { error: "request failed" } };
  const out = j.filter(x => x && x.position && openTo(x.location)).map(x => tag({ title: x.position, company: x.company, location: "Remote, " + (x.location || "anywhere"),
    posted: iso(x.date), url: x.url || x.apply_url, desc: strip(x.description), workplace: "remote" }, "remoteok"));
  return { items: out, log: { pulled: j.length - 1, kept: out.length } };
}

export async function arbeitnow({ pages = 5 } = {}) {  // EU board (mostly Germany); remote jobs only
  const out = []; const log = { pages: 0 };
  for (let p = 1; p <= pages; p++) {
    const j = await getJson(`https://www.arbeitnow.com/api/job-board-api?page=${p}`);
    if (!j) { log.error = "request failed"; break; }
    log.pages++;
    for (const x of j.data || []) {
      if (!x.remote) continue;
      out.push(tag({ title: x.title, company: x.company_name, location: "Remote, " + (x.location || "Germany"), posted: iso(+x.created_at * 1000), url: x.url,
        desc: strip(x.description), workplace: "remote" }, "arbeitnow"));
    }
    if (!j.links?.next) break;
  }
  return { items: out, log: { ...log, kept: out.length } };
}
