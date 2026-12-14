"""Leaderra partners (13 Dec): signals and leads that the n8n outreach pipeline writes to leaderra.json in the private data repo.
The dashboard only reviews them: edit the draft, approve, defer, remove, block. It never sends anything itself; n8n sends approved rows
on its next run (09:00 / 16:00 / 22:00 Israel), and manual channels (Messenger, Facebook) are sent by Assaf. No Streamlit here.

leaderra.json = {"leads": [lead], "blocked": [{"company","email","domain","at"}], "runs": [{"at","source","items","status"}],
                 "costs": {"YYYY-MM-DD": {tool: ils}}, "caps": {tool: ils_per_day}}
lead = {"id","type","domain","market","company","name","role","source","url","age","quote","why","terms",
        "points": {intent, traction, sales, terms, fit, fresh, contact},
        "contacts": [{"kind","value","source","status": ok|warn|miss, "enrich": bool}],
        "channels": [email|linkedin|whatsapp|messenger|fb], "drafts": {channel: {"subject","body"}},
        "status": new|approved|manual_sent|later|removed, "later_until", "decided"}
"""
import datetime as dt
import re

TYPES = {"PARTNER_HOT": "שותף · חם", "PARTNER_COLD": "שותף · קר (עומס)", "HIRE": "מגייס", "SETTER": "סטר/קלוזר",
         "ADV_US": "מפרסם · ארה\"ב", "ADV_IL": "מפרסם · ישראל"}
DOMAINS = ["Marketing Automation", "AI צ'אטבוט", "n8n / Make", "CRM / HubSpot", "GHL"]
CHANNELS = {"email": "מייל (Smartlead)", "linkedin": "LinkedIn (HeyReach)", "whatsapp": "WhatsApp (ידני)",
            "messenger": "Messenger (ידני)", "fb": "פייסבוק (ידני)"}
MANUAL = {"messenger", "fb", "whatsapp"}  # Assaf 13 Dec: no WhatsApp automation, he sends it himself from a wa.me link
# GPT playbook scoring: max points per part, thresholds 85 hot / 70 priority / 55 review
POINTS = [("intent", "כוונה", 25), ("traction", "אחיזה", 20), ("sales", "יכולת מכירה", 15), ("terms", "תנאים", 15),
          ("fit", "התאמה", 10), ("fresh", "טריות", 10), ("contact", "קשר", 5)]
STATUS = {"new": "חדש", "approved": "אושר · בתור", "manual_sent": "נשלח ידנית", "later": "נדחה", "removed": "הוסר"}


def score(lead):
    p = lead.get("points") or {}
    return sum(max(0, min(int(p.get(k) or 0), m)) for k, _, m in POINTS)


def band(s):
    return "hot" if s >= 85 else "priority" if s >= 70 else "review" if s >= 55 else "low"


def channels_for(lead):
    """Israeli advertisers (13 Dec): one cold email + Messenger sent by Assaf. LinkedIn too only when Google Places says the
    business is not local (local is False). Never WhatsApp."""
    if lead.get("type") == "ADV_IL":
        ch = lead.get("channels") or []
        return [c for c in ch if c == "email"] + (["linkedin"] if lead.get("local") is False and "linkedin" in ch else []) + ["messenger"]
    return [c for c in lead.get("channels") or [] if c in CHANNELS]


def set_paused(data, on, at):
    """Assaf 13 Dec 'stop everything': n8n collect and send return nothing while data['paused'] is true."""
    data["paused"], data["paused_at"] = bool(on), at
    return data


def wa_link(lead, body):
    """wa.me link that opens WhatsApp with the draft filled in; None when the lead has no usable phone."""
    from urllib.parse import quote
    phone = next((c.get("value") for c in lead.get("contacts") or [] if c.get("kind") == "טלפון" and c.get("status") != "miss"), "")
    digits = re.sub(r"\D", "", str(phone or ""))
    return f"https://wa.me/{digits}?text={quote(body or '')}" if len(digits) >= 8 else None


def messenger_link(lead):
    """m.me link to the lead's Facebook page or profile; None when no Facebook contact is known.
    Messenger can't prefill text, so the dashboard shows the draft with a copy button next to it."""
    fb = next((str(c.get("value") or "") for c in lead.get("contacts") or []
               if c.get("kind") in ("Messenger", "פייסבוק") and c.get("status") != "miss"), "")
    v = fb.strip().rstrip("/")
    if m := re.search(r"[?&]id=(\d+)", v):
        handle = m.group(1)
    elif m := re.match(r"^(?:https?://)?(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.com|m\.me|messenger\.com/t)/([^/?#]+)", v):
        handle = m.group(1)
    else:
        handle = v if re.fullmatch(r"[A-Za-z0-9.\-]{3,}", v) else ""
    return f"https://m.me/{handle}" if handle and handle != "profile.php" else None


def domain_of(value):
    v = str(value or "").strip().lower()
    if "@" in v:
        v = v.split("@", 1)[1]
    v = re.sub(r"^[a-z]+://", "", v).split("/", 1)[0]
    return v[4:] if v.startswith("www.") else v


def lead_keys(lead):
    """Emails and domains that identify a lead, for the block list."""
    emails, domains = set(), set()
    for c in lead.get("contacts") or []:
        v = str(c.get("value") or "").strip().lower()
        if c.get("kind") == "מייל" and "@" in v:
            emails.add(v)
            domains.add(domain_of(v))
        elif c.get("kind") == "אתר" and "." in v:
            domains.add(domain_of(v))
    return emails, domains


def is_blocked(lead, blocked):
    emails, domains = lead_keys(lead)
    comp = str(lead.get("company") or "").strip().lower()
    for b in blocked or []:
        if (b.get("email") and b["email"].lower() in emails) or (b.get("domain") and b["domain"].lower() in domains) \
                or (b.get("company") and not b.get("email") and not b.get("domain") and b["company"].strip().lower() == comp):
            return True
    return False


def visible(data, today_iso):
    """Leads for the inbox: not removed, not blocked, and not deferred past today."""
    out = []
    for l in data.get("leads") or []:
        if l.get("status") == "removed" or is_blocked(l, data.get("blocked")):
            continue
        if l.get("status") == "later" and str(l.get("later_until") or "") > today_iso:
            continue
        out.append(l)
    return sorted(out, key=score, reverse=True)


def find(data, lid):
    return next((l for l in data.get("leads") or [] if l.get("id") == lid), None)


# ---- mutations: each takes the whole data dict and changes it in place (the caller saves) ----
def set_draft(data, lid, channel, subject, body):
    l = find(data, lid)
    l.setdefault("drafts", {})[channel] = {"subject": subject or "", "body": body}


def approve(data, lid, channel, subject, body, now_iso):
    l = find(data, lid)
    if channel not in channels_for(l):
        raise ValueError(f"channel {channel} not allowed for {l.get('type')}")
    if not str(body or "").strip():
        raise ValueError("empty draft")
    set_draft(data, lid, channel, subject, body)
    l["status"] = "manual_sent" if channel in MANUAL else "approved"
    l["approved_channel"] = channel
    l["decided"] = now_iso


def defer(data, lid, until_iso, now_iso):
    l = find(data, lid)
    l.update(status="later", later_until=until_iso, decided=now_iso)


def remove(data, lid, now_iso):
    l = find(data, lid)
    l["prev_status"] = l.get("status", "new")
    l.update(status="removed", decided=now_iso)


def restore(data, lid):
    l = find(data, lid)
    l["status"] = l.pop("prev_status", "new")


def block(data, lid, by_email, by_domain, now_iso):
    """Blocked leads never come back in any run or channel. n8n reads the same list before enrichment and before sending."""
    l = find(data, lid)
    emails, domains = lead_keys(l)
    rows = []
    if by_email:
        rows += [{"company": l.get("company"), "email": e, "domain": "", "at": now_iso} for e in sorted(emails)]
    if by_domain:
        rows += [{"company": l.get("company"), "email": "", "domain": d, "at": now_iso} for d in sorted(domains)]
    if not rows:  # no email or site known: block by company name
        rows = [{"company": l.get("company"), "email": "", "domain": "", "at": now_iso}]
    data.setdefault("blocked", []).extend(rows)
    remove(data, lid, now_iso)
    return rows


def unblock(data, idx):
    return data.setdefault("blocked", []).pop(idx)


def request_enrich(data, lid, kind):
    """Marks a missing contact for paid enrichment; n8n does it on its next run (pressing the button is Assaf's approval)."""
    for c in find(data, lid).get("contacts") or []:
        if c.get("kind") == kind and c.get("status") == "miss":
            c["enrich"] = True
            return True
    return False


def cost_today(data, day_iso):
    row = (data.get("costs") or {}).get(day_iso) or {}
    return round(sum(float(v or 0) for v in row.values()), 2), row


# Assaf 13 Dec: "My tasks" tab. data["tasks"] = [{id, kind, title, detail, cost_usd, url, status, created}], written by agents/n8n.
TASK_KINDS = {"money": "כסף", "campaign": "קמפיין", "copy": "נוסח", "code": "קוד", "hot": "חם"}
APIFY_DAILY_CAP = 6.0  # Assaf 13 Dec: Apify spend never above $6 a day (raised from $5)


def open_tasks(data):
    return [t for t in data.get("tasks") or [] if t.get("status", "open") == "open"]


def resolve_task(data, tid, status, at):
    if status not in ("approved", "rejected", "done"):
        raise ValueError(f"סטטוס לא מוכר: {status}")
    t = next((t for t in data.get("tasks") or [] if t.get("id") == tid), None)
    if not t:
        raise ValueError("המשימה לא נמצאה")
    t["status"], t["decided"] = status, at


def hot_in_queue(data, today_iso):
    return sum(1 for l in visible(data, today_iso) if l.get("status") == "new" and band(score(l)) == "hot")


# Assaf 14 Dec (approved mockup): "סקירת Outreach" page = today's HIRE/SETTER signals + campaign status + funnel per source and ICP.
SIGNAL_TYPES = ("HIRE", "SETTER")


def has_contact(lead):
    return any(c.get("status") == "ok" and c.get("kind") in ("מייל", "טלפון") for c in lead.get("contacts") or [])


def funnel(data):
    """found -> contact -> approved -> sent -> replied, one row per (source, type, market). Counts every lead, removed ones too,
    since a reply can remove a lead (replied_at stays). Fields as written by the n8n send/replies flows."""
    rows = {}
    for l in data.get("leads") or []:
        k = (l.get("source") or "—", l.get("type") or "—", l.get("market") or "—")
        r = rows.setdefault(k, {"source": k[0], "icp": TYPES.get(k[1], k[1]), "market": k[2],
                                "found": 0, "contact": 0, "approved": 0, "sent": 0, "replied": 0})
        r["found"] += 1
        r["contact"] += has_contact(l)
        r["approved"] += bool(l.get("approved_channel")) or l.get("status") in ("approved", "manual_sent")
        r["sent"] += bool(l.get("sent_at")) or l.get("status") == "manual_sent"
        r["replied"] += bool(l.get("replied_at"))
    return sorted(rows.values(), key=lambda r: -r["found"])


def apify_spent_on(usage, day_iso):
    """Spend on one UTC day from GET /v2/users/me/usage/monthly (data.dailyServiceUsages[].date / totalUsageCreditsUsd)."""
    rows = ((usage or {}).get("data") or {}).get("dailyServiceUsages") or []
    return round(sum(float(r.get("totalUsageCreditsUsd") or 0) for r in rows if str(r.get("date", ""))[:10] == day_iso), 4)


def apify_allowance(spent, cap=APIFY_DAILY_CAP):
    """What a new run may still spend today; 0 means do not start it."""
    return max(0.0, round(cap - float(spent or 0), 4))


# Assaf 14 Dec: "קמפיינים" tab = every campaign we run, per channel (email / LinkedIn / WhatsApp). Plan of record from the
# leaderra-icp-funnel skill (13 Dec) + campaign notes. Counts only, no lead data (public repo). sl / hr = Smartlead / HeyReach ids:
# when the live status loads it replaces the planned status. Edit this list when a campaign is added or changes.
PLAN_STATUS = {"live": "פעיל", "ready": "מוכן, מחכה להפעלה שלך", "draft": "טיוטה", "build": "בבנייה", "idea": "מתוכנן", "none": "—"}
CAMPAIGN_PLAN = [
    {"name": "סוכנויות AI · ספק white-label", "icp": "PARTNER", "market": "US/UK/CA/AU", "leads": 200, "status": "live",
     "email": "מייל היכרות אחד · Smartlead", "sl": 4830281,
     "linkedin": "יום 3: בקשת חיבור ← +3 שעות הודעה", "whatsapp": "—",
     "next": "בדיקה אחרי 2 ימי עסקים: יעד 2% תשובות חיוביות (4 מתוך 200)"},
    {"name": "מפרסמי Meta · ישראל", "icp": "ADVERTISER", "market": "IL", "leads": 113, "status": "live", "sl": 4834451,
     "email": "מייל אחד בעברית · Smartlead HE",
     "linkedin": "רק לעסק לא מקומי · בעברית", "whatsapp": "ידני: כפתור wa.me / מסנג'ר",
     "next": "קמפיין 4834451 טעון · 25 ליום · פעיל מ-14.12"},
    {"name": "מפרסמי Meta · ארה\"ב", "icp": "ADVERTISER", "market": "US", "leads": 191, "status": "live", "sl": 4834455,
     "email": "יום 0: מייל אחד · Smartlead",
     "linkedin": "יום 3: בקשת חיבור ← +3 שעות הודעה", "whatsapp": "—",
     "next": "קמפיין 4834455 טעון · 35 ליום · פעיל מ-14.12"},
    {"name": "מפרסמי Meta · בריטניה", "icp": "ADVERTISER", "market": "UK", "leads": 47, "status": "live", "sl": 4834456,
     "email": "יום 0: מייל אחד · Smartlead",
     "linkedin": "יום 3: בקשת חיבור ← +3 שעות הודעה", "whatsapp": "—",
     "next": "קמפיין 4834456 טעון · 15 ליום · פעיל מ-14.12"},
    {"name": "סוכנויות שיווק · ישראל", "icp": "PARTNER", "market": "IL", "leads": 27, "status": "live",
     "email": "2 מיילים (יום 0, יום 7) · Smartlead", "sl": 4779287,
     "linkedin": "בעברית, אחרי המייל", "whatsapp": "—", "next": ""},
    {"name": "סוכנויות שיווק · ארה\"ב", "icp": "PARTNER", "market": "US", "leads": 17, "status": "live",
     "email": "2 מיילים (יום 0, יום 7) · Smartlead", "sl": 4779288,
     "linkedin": "יום 3: בקשת חיבור ← +3 שעות הודעה", "whatsapp": "—", "next": ""},
    {"name": "יועצי משכנתאות · ישראל", "icp": "PARTNER", "market": "IL", "leads": 0, "status": "draft",
     "email": "מייל היכרות · Smartlead", "sl": 4779290,
     "linkedin": "—", "whatsapp": "—", "next": "אין לידים טעונים"},
    {"name": "מגייסי SDR / סטרים (HIRE)", "icp": "HIRE", "market": "US + IL", "leads": 10, "status": "build",
     "email": "תבנית HIRING-SDR · Smartlead", "linkedin": "יום 3: בקשת חיבור ← +3 שעות הודעה", "whatsapp": "—",
     "next": "התבנית מחכה לאישור שלך · ישראל: 48 חברות מדרושים"},
    {"name": "סטרים וקלוזרים (SETTER)", "icp": "SETTER", "market": "US", "leads": 0, "status": "idea",
     "email": "—", "linkedin": "חיבור עם הערה \"same field\" ← הודעה", "whatsapp": "—",
     "next": "מקורות מ-Skool, איסוף ידני בלבד"},
    {"name": "לידים מהאתר (popup)", "icp": "INBOUND", "market": "EN + HE", "leads": 0, "status": "live",
     "email": "רצף E0–E4 (ימים 0/2/5/9/14) · Smartlead", "sl": (4761251, 4761252),
     "linkedin": "—", "whatsapp": "—", "next": "רק לידים שנרשמו בעצמם"},
]


def plan_rows(plan, sl=(), hr=()):
    """One row per planned campaign. A live Smartlead status (by id) replaces the planned one; channels stay as planned."""
    live = {c.get("id"): c for c in list(sl) + list(hr)}
    out = []
    for c in plan:
        ids = c.get("sl") if isinstance(c.get("sl"), tuple) else (c.get("sl"),)
        hits = [live[i] for i in ids if i in live]
        status = " / ".join(h.get("status_he") or h.get("status") for h in hits) if hits else PLAN_STATUS.get(c["status"], c["status"])
        leads = sum(int(h.get("leads") or 0) for h in hits) if hits else c.get("leads", 0)
        out.append({**c, "status_text": status, "leads_now": leads, "from_live": bool(hits),
                    "sl_text": " / ".join(str(i) for i in ids if i) or "—"})
    return out


def channel_counts(plan):
    """How many planned campaigns use each channel (anything but '—')."""
    return {ch: sum((c.get(ch) or "—") != "—" for c in plan) for ch in ("email", "linkedin", "whatsapp")}


# Assaf 14 Dec: LinkedIn day 3 for the Meta advertiser campaigns. A Run button, never a schedule; HeyReach campaign 817222 stays
# DRAFT until Assaf starts it in HeyReach.
LI_DAY3 = {"heyreach_campaign": 817222, "sender": 251747, "smartlead": (4834455, 4834456), "days": 3}


def day3_leads(stats, leads, now, days=3):
    """Leads due for the LinkedIn step: emailed at least `days` ago, no reply, bounce or unsubscribe, a LinkedIn URL, not sent yet.
    stats = Smartlead /statistics rows; leads = Smartlead lead objects (custom_fields hold linkedin_url and li_pushed)."""
    sent = {}
    for s in stats:
        e = (s.get("lead_email") or "").lower()
        if s.get("reply_time") or s.get("is_unsubscribed") or s.get("is_bounced"):
            sent[e] = None  # stopped by email: never goes to LinkedIn
        elif s.get("sent_time") and e not in sent:
            sent[e] = s["sent_time"]
    cutoff = now - dt.timedelta(days=days)
    out = []
    for l in leads:
        cf = l.get("custom_fields") or {}
        t = sent.get((l.get("email") or "").lower())
        if cf.get("linkedin_url") and not cf.get("li_pushed") and t and dt.datetime.fromisoformat(t.replace("Z", "+00:00")) <= cutoff:
            out.append(l)
    return out


def heyreach_pair(lead, sender):
    cf = lead.get("custom_fields") or {}
    company = lead.get("company_name") or ""
    return {"linkedInAccountId": sender, "lead": {"firstName": lead.get("first_name") or "", "companyName": company,
            "emailAddress": lead.get("email"), "profileUrl": cf["linkedin_url"], "position": cf.get("li_title") or "",
            "customUserFields": [{"name": "company", "value": company}]}}
