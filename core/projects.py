"""Projects & contracts page helpers (28 Nov). Pure functions, no Streamlit, so pytest can cover them."""
import datetime as dt

# key -> (label, on by default, tab). Keys match SOURCES in engine/projects/find-projects.mjs. tab: "proj" or "buy".
SOURCES = {
    "n8n": ("n8n Community · Jobs", True, "proj"),
    "make": ("Make Community · Hire a Pro", True, "proj"),
    "clay": ("Clay Community · #share-jobs (GTM)", True, "proj"),
    "hn": ("Hacker News · Who is hiring / Freelancer", True, "proj"),
    "himalayas": ("Himalayas · Contractor", True, "proj"),
    "ajb": ("Automation Job Board", True, "proj"),
    "justjoin": ("JustJoin.it · חוזה B2B מרחוק (פולין)", False, "proj"),
    "linkedin": ("LinkedIn Posts · מגייסים", False, "proj"),
    "reddit": ("Reddit · מגייסים", False, "proj"),
    "li_intent": ("LinkedIn Buy Intent", True, "buy"),
    "reddit_intent": ("Reddit Buy Intent", True, "buy"),
}
# Apify sources (prices checked 28 Nov, FREE tier): unit $ per item, start $ per run, default and cap on items, default queries.
PAID = {
    "justjoin": {"unit": 0.001, "start": 0, "max": 200, "cap": 500, "qlabel": "מילות חיפוש", "queries": ["automation", "n8n", "AI agent", "CRM"]},
    "linkedin": {"unit": 0.002, "start": 0, "max": 100, "cap": 300, "qlabel": "שאילתות חיפוש", "queries": [  # quoted: the actor ranks exact-phrase posts first (pilot 28 Nov: 6/40 on-topic vs 0 unquoted)
        '"looking for an n8n"', '"looking for a Make.com"', '"need a Zapier expert"', '"n8n expert needed"', '"recommend an n8n developer"',
        '"hiring freelance automation engineer"', '"contract AI agent developer"', '"automation specialists needed"',
        '"ISO n8n consultant"', '"help setting up HubSpot automation"']},
    "reddit": {"unit": 0.004, "start": 0, "max": 100, "cap": 300, "qlabel": "subreddits", "queries": ["forhire", "freelance_forhire", "n8n", "automation"]},
    "li_intent": {"unit": 0.002, "start": 0, "max": 100, "cap": 300, "qlabel": "שאילתות חיפוש", "queries": [
        "looking for automation agency", "can anyone recommend n8n expert", "need help automating our CRM", "looking for AI agent agency"]},
    "reddit_intent": {"unit": 0.002, "start": 0.02, "max": 50, "cap": 300, "qlabel": "שאילתות חיפוש", "queries": [
        '"automation agency" looking for', '"n8n" recommend expert', '"need help" automating workflow', '"AI agent" agency recommend']},
}


def cost(key, n):
    """Most a paid source can charge for n items (the engine never asks for more)."""
    c = PAID[key]
    return round(c["start"] + c["unit"] * n, 3)


def tab_of(p):
    """Which search tab a stored row belongs to."""
    return "buy" if p.get("engagement") == "Buy intent" else "proj"
KEEP_DAYS = 30
RETIRED = {"GTM Engineer Jobs", "Braintrust"}  # sources removed 28 Nov; their stored rows are dropped on load and on merge
COLUMNS = ["fit", "title", "company", "source", "posted", "budget", "eligibility", "poster", "poster_profile", "url", "why"]


def _ts(iso):
    try:
        t = dt.datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


def merge(stored, items, now=None):
    """New engine items join the stored ones by id; a stored score, status and contact survive a re-run. Older than KEEP_DAYS is dropped."""
    now = now or dt.datetime.now(dt.timezone.utc)
    out = dict(stored or {})
    for it in items:
        old = out.get(it["id"]) or {}
        it = {**it, "desc": str(it.get("desc") or "")[:3000], "first_seen": old.get("first_seen") or now.isoformat()}  # scorer reads 3,000
        keep = ("fit", "why", "kind", "status") + (("poster",) if not (it.get("poster") or {}).get("name") else ())
        out[it["id"]] = {**it, **{k: old[k] for k in keep if k in old}}
    cutoff = now - dt.timedelta(days=KEEP_DAYS)
    return {k: v for k, v in out.items() if (_ts(v.get("posted")) or _ts(v.get("first_seen")) or now) >= cutoff and v.get("source") not in RETIRED}


STATUSES = {"new": "חדש", "saved": "שמור", "contacted": "פניתי", "dismissed": "נדחה"}
# shortcut: hand-set from the 11-28 pilots; re-tune when a source's hit rate is measured
SOURCE_Q = {"n8n Community": 1.0, "Make Hire Help": 0.9, "Clay Community": 0.8, "JustJoin.it": 0.7, "Hacker News": 0.6,
            "Automation Job Board": 0.6, "Reddit": 0.5, "LinkedIn Posts": 0.4, "Himalayas": 0.4}


def rank(p, now=None):
    """0-100 order key: fit leads, then freshness (halves every 7 days), budget, direct post, source quality; residency doubt costs 30."""
    now = now or dt.datetime.now(dt.timezone.utc)
    fit = p.get("fit") if p.get("fit") is not None else 40  # unscored sits mid-pack, not at the bottom
    ts = _ts(p.get("posted")) or _ts(p.get("first_seen")) or now
    fresh = 0.5 ** (max(0.0, (now - ts).total_seconds()) / 86400 / 7)
    r = (0.55 * fit + 20 * fresh + 10 * bool(p.get("budget")) + 8 * bool(p.get("direct"))
         + 7 * SOURCE_Q.get(p.get("source") or "", 0.5) - 30 * (p.get("eligibility") == "flag"))
    return round(max(0.0, r))


def rows(projects):
    """Flat rows for the table and the CSV / Excel export. Missing data stays "לא נמצא", never guessed."""
    res = []
    for p in projects:
        po = p.get("poster") or {}
        res.append({"fit": p.get("fit"), "title": p.get("title") or "", "company": p.get("company") or "לא נמצא",
                    "source": p.get("source") or "", "posted": str(p.get("posted") or "")[:10], "budget": p.get("budget") or "לא צוין",
                    "eligibility": p.get("eligibility") or "", "poster": po.get("name") or "לא נמצא",
                    "poster_profile": po.get("profile") or "לא נמצא", "url": p.get("url") or "", "why": p.get("why") or ""})
    bad = ("=", "+", "-", "@", "\t", "\r")  # a cell starting with these runs as a formula in Excel
    return [{k: "'" + v if isinstance(v, str) and v.startswith(bad) else v for k, v in x.items()} for x in res]


def contact_today(p, now=None):
    """0-3: posted in the last 48h, a person to answer (direct post or poster), rank 55+. Unknown date counts by first_seen."""
    now = now or dt.datetime.now(dt.timezone.utc)
    ts = _ts(p.get("posted")) or _ts(p.get("first_seen"))
    fresh = bool(ts) and (now - ts).total_seconds() <= 48 * 3600
    return int(fresh) + int(bool(p.get("direct") or (p.get("poster") or {}).get("name"))) + int(rank(p, now) >= 55)
