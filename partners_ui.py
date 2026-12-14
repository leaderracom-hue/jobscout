"""Leaderra · partners section (13 Dec): Streamlit pages over core/partners.py. app.py passes in the store (load / update) and the
Claude rewrite helper, so this file has no GitHub or API code of its own. Approved design: the 13 Dec prototype artifact."""
import datetime as dt
import html
from zoneinfo import ZoneInfo

import streamlit as st

from core import partners as P

IL = ZoneInfo("Asia/Jerusalem")
AD_TYPES = {"lead_form": "טופס לידים", "landing_page": "דף נחיתה"}
ST_CLS = {"approved": "t-ok", "manual_sent": "t-ok", "later": "t-warn", "removed": "t-no", "new": "t-new"}
SAMPLE = {  # shown only while leaderra.json does not exist yet; actions on it stay in this browser session
    "leads": [
        {"id": "s1", "type": "PARTNER_HOT", "domain": "n8n / Make", "market": "US", "company": "Northbeam Ops", "name": "Dana Reyes", "role": "Founder",
         "source": "Skool · AI Automation Society", "url": "", "age": "3 שע׳", "terms": "white-label",
         "quote": "We have 4 clients waiting for n8n builds and only one dev. Looking for a white-label partner who can deliver.",
         "why": "סוכנות מוכרת ומחפשת מבצע white-label. מסלול A.",
         "points": {"intent": 25, "traction": 18, "sales": 14, "terms": 12, "fit": 9, "fresh": 10, "contact": 3},
         "contacts": [{"kind": "מייל", "value": "dana@example.com", "source": "Prospeo → MillionVerifier", "status": "ok"},
                      {"kind": "טלפון", "value": "—", "source": "לא נמצא", "status": "miss"},
                      {"kind": "אתר", "value": "example.com", "source": "מהפרופיל", "status": "ok"}],
         "channels": ["email", "linkedin"], "status": "new",
         "drafts": {"email": {"subject": "4 n8n builds waiting", "body": "Hi Dana,\n\nSaw your post about 4 n8n builds waiting on one dev. We build white-label for agencies: you keep the client, we deliver under your brand.\n\nWorth 15 minutes to see if the scope fits?\n\nAssaf"},
                    "linkedin": {"subject": "", "body": "Hi Dana, saw your post about the n8n backlog. We do white-label delivery for agencies. Happy to connect."}}},
        {"id": "s2", "type": "PARTNER_COLD", "domain": "Marketing Automation", "market": "US", "company": "Pixel&Flow Agency", "name": "Rachel Kim", "role": "COO",
         "source": "HubSpot Solutions + 3 משרות פתוחות", "url": "", "age": "מדריך", "terms": "",
         "quote": "Hiring: Marketing Automation Specialist (HubSpot), Klaviyo Flow Builder. Site: \"Booked until February.\"",
         "why": "סוכנות Marketing Automation בעומס. זווית overflow.",
         "points": {"intent": 15, "traction": 20, "sales": 12, "terms": 5, "fit": 10, "fresh": 9, "contact": 5},
         "contacts": [{"kind": "מייל", "value": "rachel@example.org", "source": "Findymail → MillionVerifier", "status": "ok"}],
         "channels": ["email"], "status": "new",
         "drafts": {"email": {"subject": "overflow on HubSpot & Klaviyo flows", "body": "Hi Rachel,\n\nNoticed you're hiring three automation roles and are booked until February. When work piles up, we take HubSpot and Klaviyo builds white-label.\n\nOpen to a quick fit check?\n\nAssaf"}}},
        {"id": "s3", "type": "ADV_IL", "domain": "Marketing Automation", "market": "IL", "company": "סטודיו פילאטיס לדוגמה", "name": "גל", "role": "בעלים",
         "source": "Meta Ad Library", "url": "", "age": "מודעה פעילה 6 ימים", "terms": "",
         "quote": "\"שיעור ניסיון ב-₪29 – השאירו פרטים ונחזור אליכם\"", "why": "מבטיחים חזרה ידנית. הצעה: אוטומציה שקובעת שיעור ניסיון.",
         "points": {"intent": 15, "traction": 18, "sales": 8, "terms": 5, "fit": 10, "fresh": 10, "contact": 4},
         "contacts": [{"kind": "Messenger", "value": "עמוד הפייסבוק", "source": "Meta Ad Library", "status": "ok"}],
         "channels": ["messenger"], "status": "new",
         "drafts": {"messenger": {"subject": "", "body": "היי גל, ראיתי את המודעה על שיעור ניסיון ב-₪29. אוטומציה במסנג'ר יכולה לקבוע שיעור על המקום ולשלוח תזכורת. רוצה לראות איך זה ייראה אצלכם?"}}},
    ],
    "blocked": [], "runs": [], "costs": {}, "caps": {},
    "tasks": [
        {"id": "t1", "kind": "money", "title": "הרצת Apify: Skool AI Automation Society", "detail": "סריקת פוסטים מ-7 ימים אחרונים, עד 200 פריטים", "cost_usd": 1.2, "status": "open"},
        {"id": "t2", "kind": "campaign", "title": "הפעלת קמפיין Smartlead עברית (טיוטה)", "detail": "ההפעלה ידנית: פתח, בדוק, הפעל, וסמן בוצע", "url": "https://app.smartlead.ai/app/email-campaigns", "status": "open"},
        {"id": "t3", "kind": "copy", "title": "נוסח מייל ראשון למפרסמים בארה\"ב", "detail": "3 גרסאות מחכות לבחירה בתיבת הסיגנלים", "status": "open"},
    ],
}


def _now():
    return dt.datetime.now(IL)


def _e(s):
    return html.escape(str(s or ""))


class Store:
    """load() -> (data, sha|None); update(fn, message) -> bool. Falls back to SAMPLE (session only) while the file is missing."""

    def __init__(self, load, update):
        self._load, self._update = load, update

    def get(self):
        data, sha = self._load()
        self.sample = sha is None and not data.get("leads")
        if self.sample:
            return st.session_state.setdefault("ldr_sample", __import__("copy").deepcopy(SAMPLE))
        return data

    def apply(self, fn, message):
        if getattr(self, "sample", False):
            fn(st.session_state["ldr_sample"])
            return True
        return self._update(fn, message)


def _banner(store, data=None):
    if store.sample:
        st.info("נתוני דוגמה: הקובץ leaderra.json עדיין לא קיים בריפו הנתונים. n8n ייצור אותו בסבב הראשון. פעולות כאן לא נשמרות.", icon="🧪")
    if (data or {}).get("paused"):
        st.error(f"הכל עצור מאז {(data or {}).get('paused_at') or ''}. n8n לא אוסף ולא שולח. מחדשים בעמוד מקורות ועלויות.", icon="⏸️")


def _do(store, fn, message, ok):
    try:
        saved = store.apply(fn, message)
    except ValueError as ex:
        st.warning(str(ex))
        return
    if saved:
        st.toast(ok)
        st.rerun()
    st.info("השמירה נכשלה. נסה שוב בעוד דקה.", icon="⚠️")


CHANNEL_HINT = {"US": "מייל ← LinkedIn", "UK": "מייל ← LinkedIn", "IL": "עברית · מייל + LinkedIn"}
LIVE = ("IN_PROGRESS", "SCHEDULED", "ACTIVE")


def page_overview(store, campaigns):
    """Assaf 14 Dec (approved mockup): all Leaderra outreach on one page. campaigns() -> {"hr": [bdr.card], "sl": [sl row], "errors": {name: text}}.
    Read only: starting or pausing a campaign stays in Smartlead / HeyReach."""
    data = store.get()
    st.title("סקירת Outreach")
    st.caption("כל ה-Outreach של Leaderra במסך אחד. הרצה ידנית בלבד, כל שליחה רק אחרי אישור שלך.")
    _banner(store, data)
    today = _now().date().isoformat()
    sig = [l for l in P.visible(data, today) if l.get("type") in P.SIGNAL_TYPES]
    world = [l for l in sig if l.get("market") != "IL"]
    il = [l for l in sig if l.get("market") == "IL"]
    camp = campaigns()
    waiting = sum(1 for l in P.visible(data, today) if l.get("status") == "new")
    c = st.columns(4)
    c[0].metric("סיגנלים HIRE/SETTER", len(sig), help=f"{len(world)} עולמי · {len(il)} ישראל")
    c[1].metric("עם מייל/טלפון מאומת", f"{sum(map(P.has_contact, sig))}/{len(sig)}")
    c[2].metric("קמפיינים פעילים", sum(x.get("status") in LIVE for x in camp["hr"] + camp["sl"]))
    c[3].metric("מחכים לאישור שלך", waiting)

    st.subheader("סיגנלים של היום · HIRE / SETTER")
    st.caption("חברות שמגייסות SDR או מתאמי פגישות. איש הקשר: מי שפרסם את הפוסט, או המנכ\"ל/VP של החברה שפרסמה את המשרה.")
    market = st.segmented_control("שוק", ["world", "il"], format_func={"world": f"עולמי · {len(world)}", "il": f"ישראל · {len(il)}"}.get,
                                  default="world", key="ovr_market", label_visibility="collapsed")
    rows = il if market == "il" else world
    if not rows:
        st.info("אין סיגנלים HIRE/SETTER בשוק הזה עדיין.")
    else:
        st.dataframe([{"חברה": l.get("company"), "איש קשר": l.get("name"), "תפקיד": l.get("role"), "סיגנל": l.get("quote"),
                       "מקור": l.get("source"), "שוק": l.get("market"), "מייל/טלפון": "מאומת" if P.has_contact(l) else "חסר",
                       "ערוץ": CHANNEL_HINT.get(l.get("market"), "LinkedIn בלבד"), "סטטוס": P.STATUS.get(l.get("status"), l.get("status"))}
                      for l in rows], hide_index=True, width="stretch")
        st.caption("פתיחת הכרטיס, הטיוטה ו\"אשר ושלח לתור\" נשארים בתיבת הסיגנלים.")
        missing = sum(not P.has_contact(l) for l in rows)
        if missing:
            st.warning(f"ל-{missing} מהם אין עדיין מייל או טלפון מאומת. ההעשרה מתבצעת מהכרטיס בתיבת הסיגנלים.")

    st.subheader("סטטוס קמפיינים")
    st.caption("קריאה בלבד. הפעלה והשהיה נשארות אצלך בתוך Smartlead ו-HeyReach.")
    a, b = st.columns(2)
    with a.container(border=True):
        st.markdown("**Smartlead · מייל**")
        if "sl" in camp["errors"]:
            st.warning(f"Smartlead לא זמין: {_e(camp['errors']['sl'])}")
        for x in camp["sl"]:
            live = x.get("status") in LIVE
            cls = "t-ok" if live else "t-no" if x.get("status") == "PAUSED" else "tag"
            st.markdown(f"<span class='tag {cls}'>{_e(x.get('status_he'))}</span> **{x['id']} · {_e(x['name'])}**<br>"
                        f"<span class='sub'>{x['leads']} לידים · נשלחו {x['sent_count']} · ענו {x['reply_count']} · חזרו {x['bounce_count']}</span>",
                        unsafe_allow_html=True)
        if not camp["sl"] and "sl" not in camp["errors"]:
            st.caption("אין קמפיינים פעילים, מושהים או בטיוטה.")
    with b.container(border=True):
        st.markdown("**HeyReach · LinkedIn**")
        if "hr" in camp["errors"]:
            st.warning(f"HeyReach לא זמין: {_e(camp['errors']['hr'])}")
        shown = [x for x in camp["hr"] if x.get("status") in LIVE + ("PAUSED",)]
        for x in shown:
            cls = "t-ok" if x.get("status") in LIVE else "t-no"
            st.markdown(f"<span class='tag {cls}'>{_e(x['status_he'])}</span> **{x['id']} · {_e(x['name'])}**<br>"
                        f"<span class='sub'>{x['leads']} לידים · בתהליך {x['in_progress']} · הסתיימו {x['finished']}</span>",
                        unsafe_allow_html=True)
        rest = len(camp["hr"]) - len(shown)
        if rest:
            st.caption(f"עוד {rest} קמפיינים בטיוטה או שהסתיימו.")
        elif not shown and "hr" not in camp["errors"]:
            st.caption("אין קמפיינים.")

    st.subheader("משפך לפי מקור ו-ICP")
    st.caption("נמצא ← איש קשר ← אושר ← נשלח ← השיב. נספר מתוך leaderra.json, כולל לידים שהוסרו.")
    f = P.funnel(data)
    if not f:
        st.info("עוד אין לידים.")
        return
    st.dataframe([{"מקור": r["source"], "שוק": r["market"], "ICP": r["icp"], "נמצא": r["found"], "איש קשר": r["contact"],
                   "אושר": r["approved"], "נשלח": r["sent"], "השיב": r["replied"], "המרה לאיש קשר": r["contact"] / r["found"]} for r in f],
                 hide_index=True, width="stretch",
                 column_config={"המרה לאיש קשר": st.column_config.ProgressColumn("המרה לאיש קשר", format="percent", min_value=0, max_value=1)})


def page_campaigns(campaigns, day3=None):
    """Assaf 14 Dec: every campaign we run, one row each, by channel: email, LinkedIn, WhatsApp. Plan = P.CAMPAIGN_PLAN; Smartlead
    status is live when it loads. Read only: starting a campaign stays in Smartlead / HeyReach."""
    st.title("קמפיינים")
    st.caption("כל הקמפיינים לפי ערוץ: מייל, LinkedIn, WhatsApp. קריאה בלבד, ההפעלה נשארת אצלך.")
    camp = campaigns()
    rows = P.plan_rows(P.CAMPAIGN_PLAN, camp["sl"], camp["hr"])
    if "sl" in camp["errors"]:
        st.warning(f"Smartlead לא זמין ({_e(camp['errors']['sl'])}), אז הסטטוס מוצג לפי התוכנית.")
    n = P.channel_counts(P.CAMPAIGN_PLAN)
    c = st.columns(4)
    c[0].metric("קמפיינים", len(rows), help=f"{sum(r['status'] == 'live' for r in rows)} פעילים · "
                                             f"{sum(r['status'] == 'ready' for r in rows)} מוכנים להפעלה")
    c[1].metric("עם מייל", n["email"])
    c[2].metric("עם LinkedIn", n["linkedin"])
    c[3].metric("עם WhatsApp", n["whatsapp"], help="WhatsApp ידני בלבד: אתה שולח מכפתור wa.me")
    pick = st.segmented_control("ערוץ", ["all", "email", "linkedin", "whatsapp"], default="all", key="cmp_ch", label_visibility="collapsed",
                                format_func={"all": "הכל", "email": "מייל", "linkedin": "LinkedIn", "whatsapp": "WhatsApp"}.get)
    shown = [r for r in rows if pick in (None, "all") or (r.get(pick) or "—") != "—"]
    st.dataframe([{"קמפיין": r["name"], "ICP": r["icp"], "שוק": r["market"], "סטטוס": r["status_text"], "לידים": r["leads_now"],
                   "מייל": r["email"], "LinkedIn": r["linkedin"], "WhatsApp": r["whatsapp"], "Smartlead": r["sl_text"],
                   "הצעד הבא": r["next"]} for r in shown], hide_index=True, width="stretch")
    st.caption("סדר המגע באנגלית: מייל ביום 0, אם אין תשובה בקשת חיבור ב-LinkedIn ביום 3, והודעה 3 שעות אחרי שאישרו. "
               "בישראל: מייל אחד בעברית, ו-WhatsApp או מסנג'ר רק ידנית. לעורכי דין לא פונים בשום ערוץ.")
    if day3:
        _day3_box(day3)


def _day3_box(day3):
    st.subheader("LinkedIn ביום 3 · מפרסמי Meta בארה\"ב ובריטניה")
    st.caption("לחיצה אחת ביום. מעביר לקמפיין HeyReach רק לידים שקיבלו מייל לפני 3 ימים ולא ענו, ויש להם פרופיל LinkedIn. "
               "מי שכבר הועבר לא יועבר שוב. הקמפיין ב-HeyReach מתחיל רק כשאתה מפעיל אותו שם.")
    c = st.columns(2)
    for col, dry, label in ((c[0], True, "מי מוכן היום"), (c[1], False, "Run: להעביר ל-HeyReach")):
        if col.button(label, key=f"day3_{dry}", type="secondary" if dry else "primary"):
            try:
                due, res = day3(dry)
            except Exception as e:  # noqa: BLE001 - shown to Assaf, never swallowed
                st.error(f"נכשל: {_e(str(e)[:200])}")
                continue
            if not due:
                st.info("אין היום לידים מוכנים לשלב LinkedIn.")
            else:
                st.success(f"{'מוכנים' if dry else 'הועברו ל-HeyReach'}: {len(due)}")
                st.dataframe([{"עסק": l.get("company_name"), "שם": l.get("first_name"), "LinkedIn": (l.get("custom_fields") or {}).get("linkedin_url")}
                              for l in due], hide_index=True, width="stretch")


def page_inbox(store, rewrite):
    data = store.get()
    st.title("תיבת סיגנלים")
    st.caption("הרצה ידנית בלבד (כפתור בעמוד מקורות ועלויות) · כל שליחה רק אחרי אישור שלך")
    _banner(store, data)
    today = _now().date().isoformat()
    leads = P.visible(data, today)
    scores = [P.score(l) for l in leads]
    reach = sum(map(P.has_contact, leads))
    c = st.columns(5)
    c[0].metric("חמים (85+)", sum(s >= 85 for s in scores))
    c[1].metric("עדיפות (70–84)", sum(70 <= s < 85 for s in scores))
    c[2].metric("לסקירה (55–69)", sum(55 <= s < 70 for s in scores))
    c[3].metric("עם מייל/טלפון מאומת", f"{reach}/{len(leads)}")
    c[4].metric("עלות היום", f"₪{P.cost_today(data, today)[0]:g}")

    f1, f2, f3 = st.columns([3, 2, 2])
    types = f1.segmented_control("סוג", list(P.TYPES), format_func=P.TYPES.get, selection_mode="multi", key="ldr_types")
    dom = f2.selectbox("תחום", ["כל התחומים"] + P.DOMAINS, key="ldr_dom")
    q = f3.text_input("חיפוש", placeholder="חברה, שם או ציטוט", key="ldr_q")
    rows = [l for l in leads if (not types or l.get("type") in types) and (dom == "כל התחומים" or l.get("domain") == dom)
            and (not q or q.lower() in f"{l.get('company')} {l.get('name')} {l.get('quote')}".lower())]
    if not rows:
        st.info("אין סיגנלים בסינון הזה.")
        return
    left, right = st.columns([2, 3], gap="medium")
    sel = st.session_state.get("ldr_sel")
    if sel not in [l["id"] for l in rows]:
        sel = rows[0]["id"]
    with left:
        for l in rows:
            s = P.score(l)
            with st.container(border=True):
                st.markdown(f"<div class='jt'><bdi>{_e(l.get('company'))}</bdi> · <bdi>{_e(l.get('name'))}</bdi></div>"
                            f"<div class='sub'>{_e(l.get('source'))} · {_e(l.get('age'))}</div>"
                            f"<span class='tag t-kw'>{s}</span> <span class='tag'>{P.TYPES.get(l.get('type'), '')}</span> "
                            f"<span class='tag'>{_e(l.get('domain'))}</span> <span class='tag'>{_e(l.get('market'))}</span>"
                            + (f" <span class='tag {ST_CLS.get(l.get('status'), '')}'>{P.STATUS.get(l.get('status'), '')}</span>" if l.get("status") != "new" else ""),
                            unsafe_allow_html=True)
                if st.button("פתח", key=f"ldr_open_{l['id']}", type="primary" if l["id"] == sel else "secondary", width="stretch"):
                    st.session_state.ldr_sel = l["id"]
                    st.rerun()
    with right:
        _card(store, data, next(l for l in rows if l["id"] == sel), rewrite)


def _card(store, data, l, rewrite):
    lid = l["id"]
    with st.container(border=True):
        st.subheader(f"{l.get('name') or ''} · {l.get('role') or ''}")
        st.caption(f"{l.get('company')} · {P.TYPES.get(l.get('type'), '')} · {l.get('domain') or ''} · {l.get('market') or ''} · ציון {P.score(l)}"
                   + (f" · מודעה: {AD_TYPES.get(l['ad_type'], l['ad_type'])}" if l.get("ad_type") else "")
                   + {True: " · עסק מקומי", False: " · לא מקומי"}.get(l.get("local"), ""))

        st.markdown("**פרטי קשר**")
        for i, ct in enumerate(l.get("contacts") or []):
            badge = {"ok": ("t-ok", "מאומת"), "warn": ("t-warn", "לא ודאי")}.get(ct.get("status"), ("t-no", "חסר"))
            st.markdown(f"<b>{_e(ct.get('kind'))}</b> <span class='tag {badge[0]}'>{badge[1]}</span> "
                        f"<span class='sub'>{_e(ct.get('source'))}</span>", unsafe_allow_html=True)
            if ct.get("status") != "miss":
                st.code(ct.get("value") or "", language=None)  # Streamlit's code block has a copy button
            elif ct.get("enrich"):
                st.caption("ממתין להעשרה בסבב הבא")
            elif st.button(f"העשר {ct.get('kind')}", key=f"ldr_en_{lid}_{i}", help="העשרה בתשלום. n8n מריץ אותה בסבב הבא; הלחיצה היא האישור שלך."):
                _do(store, lambda d: P.request_enrich(d, lid, ct.get("kind")), f"enrich {lid}", "סומן להעשרה בסבב הבא")

        st.markdown("**הסיגנל**")
        st.markdown(f"<div class='ai-a'><bdi>{_e(l.get('quote'))}</bdi></div>", unsafe_allow_html=True)
        st.caption(f"{l.get('source')} · {l.get('age') or ''}" + (f" · תנאים: {l['terms']}" if l.get("terms") else ""))
        if l.get("url"):
            st.link_button("פתח את המקור", l["url"])
        st.markdown(f"**למה זה ליד:** {l.get('why') or ''}")
        with st.expander("פירוק הציון"):
            for k, name, m in P.POINTS:
                v = int((l.get("points") or {}).get(k) or 0)
                st.progress(min(1.0, v / m), text=f"{name} {min(v, m)}/{m}")

        st.markdown("**טיוטת פנייה**")
        chans = P.channels_for(l)
        if not chans:
            st.warning("אין ערוץ מותר לליד הזה.")
        else:
            ch = st.radio("ערוץ", chans, format_func=P.CHANNELS.get, horizontal=True, key=f"ldr_ch_{lid}")
            dr = (l.get("drafts") or {}).get(ch) or {}
            subj = st.text_input("נושא", dr.get("subject", ""), key=f"ldr_subj_{lid}_{ch}") if ch == "email" else ""
            body = st.text_area("תוכן", dr.get("body", ""), height=200, key=f"ldr_body_{lid}_{ch}")
            if l.get("type") == "ADV_IL":
                st.caption("מפרסם ישראלי: מייל אחד + מסנג'ר שאתה שולח" + (", ולינקדאין כי העסק לא מקומי" if l.get("local") is False else "")
                           + ". בלי ווטסאפ. לעולם לא לעורכי דין.")
            elif ch in P.MANUAL:
                st.caption("ערוץ ידני: אתה שולח, הדשבורד רק מתעד.")
            else:
                st.caption("אישור כותב approved=yes. n8n שולח רק שורות מאושרות, בסבב הבא.")
            a, b, c, d = st.columns(4)
            now = _now().isoformat(timespec="minutes")
            if a.button("נשלח ידנית" if ch in P.MANUAL else "אשר ושלח לתור", key=f"ldr_ok_{lid}", type="primary", width="stretch"):
                _do(store, lambda x: P.approve(x, lid, ch, subj, body, now), f"approve {lid}", "אושר")
            if b.button("שמור עריכה", key=f"ldr_save_{lid}", width="stretch"):
                _do(store, lambda x: P.set_draft(x, lid, ch, subj, body), f"draft {lid}", "העריכה נשמרה")
            if c.button("נסח מחדש", key=f"ldr_re_{lid}", width="stretch"):
                with st.spinner("Claude מנסח…"):
                    new = rewrite(l, ch, body)
                if new:
                    _do(store, lambda x: P.set_draft(x, lid, ch, subj, new), f"rewrite {lid}", "ניסוח חדש נשמר")
            if d.button("דחה ל-48 שע׳", key=f"ldr_later_{lid}", width="stretch"):
                until = (_now() + dt.timedelta(days=2)).date().isoformat()
                _do(store, lambda x: P.defer(x, lid, until, now), f"defer {lid}", "נדחה ל-48 שעות")
            if ch == "whatsapp" and (wa := P.wa_link(l, body)):
                st.link_button("פתח בווטסאפ עם ההודעה", wa)
            if ch in ("messenger", "fb"):
                if mm := P.messenger_link(l):
                    st.link_button("פתח במסנג'ר", mm, help="העתק את ההודעה מהתיבה למטה, הדבק בצ'אט ושלח")
                else:
                    st.caption("אין קישור לדף הפייסבוק של הליד")
            if ch in P.MANUAL and body:
                st.code(body, language=None)  # Streamlit's code block has a copy button

        st.divider()
        a, b = st.columns(2)
        now = _now().isoformat(timespec="minutes")
        if a.button("הסר ליד", key=f"ldr_rm_{lid}", width="stretch", help="יורד מהתיבה. אפשר להחזיר מעמוד החסומים וההסרות."):
            _do(store, lambda x: P.remove(x, lid, now), f"remove {lid}", "הליד הוסר")
        with b.popover("חסום", width="stretch"):
            st.markdown(f"**לחסום את <bdi>{_e(l.get('company'))}</bdi>?**", unsafe_allow_html=True)
            be = st.checkbox("המייל", value=True, key=f"ldr_be_{lid}")
            bd = st.checkbox("כל הדומיין", value=True, key=f"ldr_bd_{lid}")
            st.caption("חסום לא יחזור באף סבב ובאף ערוץ. n8n בודק את הרשימה לפני העשרה ולפני שליחה.")
            if st.button("חסום לצמיתות", key=f"ldr_bk_{lid}", type="primary"):
                _do(store, lambda x: P.block(x, lid, be, bd, now), f"block {lid}", "נחסם")


def page_queues(store):
    data = store.get()
    st.title("תורי שליחה")
    st.caption("מה יוצא בהרצת השליחה הבאה, לפי ערוץ. ערוצים ידניים מחכים לך.")
    _banner(store, data)
    by = {c: [] for c in P.CHANNELS}
    for l in data.get("leads") or []:
        ch = l.get("approved_channel")
        if l.get("status") in ("approved", "manual_sent") and ch in by and not P.is_blocked(l, data.get("blocked")):
            by[ch].append(l)
    cols = st.columns(len(by))
    for col, (ch, ls) in zip(cols, by.items()):
        with col.container(border=True):
            st.markdown(f"**{P.CHANNELS[ch]}** · {len(ls)}")
            for l in ls:
                # sent_at / send_error are written by the n8n send-approved flow
                state = (f"נשלח {_e(l.get('sent_at'))[:16]}" if l.get("sent_at") else
                         f"<span class='t-no'>שגיאת שליחה: {_e(l.get('send_error'))[:120]}</span>" if l.get("send_error") else
                         f"{P.STATUS.get(l.get('status'))} · {_e(l.get('decided'))}")
                st.markdown(f"<bdi>{_e(l.get('company'))}</bdi><br><span class='sub'>{state}</span>", unsafe_allow_html=True)


def page_blocked(store):
    data = store.get()
    st.title("חסומים והסרות")
    _banner(store, data)
    bl = data.get("blocked") or []
    st.subheader(f"חסומים ({len(bl)})")
    st.caption("רשימה גלובלית: נבדקת לפני כל העשרה וכל שליחה, בכל הערוצים.")
    for i, b in enumerate(bl):
        a, c = st.columns([4, 1])
        a.markdown(f"<bdi>{_e(b.get('company'))}</bdi> · <bdi>{_e(b.get('email') or b.get('domain') or 'לפי שם חברה')}</bdi> "
                   f"<span class='sub'>{_e(b.get('at'))}</span>", unsafe_allow_html=True)
        if c.button("בטל חסימה", key=f"ldr_ub_{i}"):
            _do(store, lambda x, i=i: P.unblock(x, i), "unblock", "החסימה בוטלה")
    rm = [l for l in data.get("leads") or [] if l.get("status") == "removed" and not P.is_blocked(l, bl)]
    st.subheader(f"הוסרו ({len(rm)})")
    for l in rm:
        a, c = st.columns([4, 1])
        a.markdown(f"<bdi>{_e(l.get('company'))}</bdi> <span class='sub'>{_e(l.get('decided'))}</span>", unsafe_allow_html=True)
        if c.button("החזר", key=f"ldr_rs_{l['id']}"):
            _do(store, lambda x, lid=l["id"]: P.restore(x, lid), f"restore {l['id']}", "הליד הוחזר")


def page_status(store, run_hook=None):
    """run_hook(key) -> bool posts to the n8n webhook for 'collect' or 'send' (Assaf 13 Dec: manual runs only, no schedule)."""
    data = store.get()
    st.title("מקורות, הרצות ועלויות")
    _banner(store, data)
    now = _now().strftime("%Y-%m-%d %H:%M")
    paused = bool(data.get("paused"))
    a, b, c = st.columns(3)
    for col, key, label in ((a, "collect", "הרץ איסוף עכשיו"), (b, "send", "שלח את המאושרים עכשיו")):
        if col.button(label, key=f"ldr_run_{key}", width="stretch", disabled=paused or run_hook is None,
                      help="עצור. חדש קודם." if paused else None if run_hook else "חסר קישור webhook ב-Secrets"):
            st.toast("ההרצה התחילה ב-n8n" if run_hook(key) else "n8n לא ענה. נסה שוב בעוד דקה.")
    if paused:
        if c.button("חדש הכל", key="ldr_resume", type="primary", width="stretch"):
            _do(store, lambda x: P.set_paused(x, False, now), "resume all", "חודש")
    elif c.button("עצור הכל", key="ldr_pause", type="primary", width="stretch",
                  help="n8n מפסיק לאסוף ולשלוח. קמפיינים שכבר רצים ב-Smartlead וב-HeyReach עוצרים שם."):
        _do(store, lambda x: P.set_paused(x, True, now), "pause all", "הכל נעצר")
    if paused:
        st.caption("קמפיינים שכבר פעילים לא נעצרים מכאן: [Smartlead](https://app.smartlead.ai/app/email-campaigns) · [HeyReach](https://app.heyreach.io)")
    runs = data.get("runs") or []
    if runs:
        st.dataframe([{"זמן": r.get("at"), "מקור": r.get("source"), "פריטים": r.get("items"), "מצב": r.get("status")} for r in runs[-60:][::-1]],
                     hide_index=True, width="stretch")
    else:
        st.info("עוד לא נרשמו סבבים. n8n מוסיף שורה לכל מקור בכל סבב.")
    today = _now().date().isoformat()
    tot, row = P.cost_today(data, today)
    caps = data.get("caps") or {}
    st.subheader(f"עלות היום: ₪{tot:g}")
    for tool, v in sorted(row.items()):
        cap = float(caps.get(tool) or 0)
        st.progress(min(1.0, float(v) / cap) if cap else 0.0, text=f"{tool} · ₪{float(v):g}" + (f" מתוך ₪{cap:g}" if cap else ""))
    st.caption("תקרות יומיות (פלייבוק GPT): 40 חיפושים, 100 סיווגים, 10 העשרות בתשלום. חציית תקרה עוצרת את המקור עד מחר.")


def page_tasks(store, apify_today):
    """Assaf 13 Dec (approved mockup): everything waiting on him, plus today's Apify spend against the $6 cap.
    apify_today() -> USD spent today (UTC) or None when the token or API is unavailable."""
    data = store.get()
    st.title("המשימות שלי")
    _banner(store, data)
    tasks = P.open_tasks(data)
    spent = apify_today()
    cap = P.APIFY_DAILY_CAP
    a, b, c = st.columns(3)
    with a.container(border=True):
        st.markdown(f"**Apify היום** · {'—' if spent is None else f'${spent:.2f}'} מתוך ${cap:g}")
        st.progress(0.0 if spent is None else min(1.0, spent / cap))
    b.metric("מחכות לך", len(tasks))
    c.metric("לידים חמים בתור", P.hot_in_queue(data, _now().date().isoformat()))
    if spent is not None and spent >= cap:
        st.warning("הגעת לתקרת Apify היומית. הרצות בתשלום חסומות עד מחר.", icon="⛔")
    if not tasks:
        st.success("אין משימות פתוחות.")
        return
    now = _now().strftime("%Y-%m-%d %H:%M")
    for t in tasks:
        kind = t.get("kind")
        with st.container(border=True):
            st.markdown(f"<span class='t-new'>{_e(P.TASK_KINDS.get(kind, kind))}</span> **{_e(t.get('title'))}**"
                        f"<br><span class='sub'>{_e(t.get('detail'))}</span>", unsafe_allow_html=True)
            if kind == "money" and t.get("cost_usd") is not None:
                left = P.apify_allowance(spent) if spent is not None else None
                st.caption(f"עלות משוערת ${float(t['cost_usd']):g}" + ("" if left is None else f" · נשאר היום ${left:g}"))
            cols = st.columns([1, 1, 4])
            tid = t.get("id")
            if kind in ("money", "copy"):
                over = kind == "money" and spent is not None and float(t.get("cost_usd") or 0) > P.apify_allowance(spent)
                if cols[0].button("אשר", key=f"ldr_ta_{tid}", type="primary", disabled=over, help="חורג מהתקרה היומית" if over else None):
                    _do(store, lambda x, tid=tid: P.resolve_task(x, tid, "approved", now), f"task approved {tid}", "אושר")
                if cols[1].button("דחה", key=f"ldr_tr_{tid}"):
                    _do(store, lambda x, tid=tid: P.resolve_task(x, tid, "rejected", now), f"task rejected {tid}", "נדחה")
            else:  # campaign activation stays manual: open the tool, then mark done
                if t.get("url"):
                    cols[0].link_button("פתח", t["url"])
                if cols[1].button("סמן בוצע", key=f"ldr_td_{tid}"):
                    _do(store, lambda x, tid=tid: P.resolve_task(x, tid, "done", now), f"task done {tid}", "סומן בוצע")
