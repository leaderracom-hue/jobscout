import copy
import pytest
from core import partners as P

LEAD = {"id": "a1", "type": "PARTNER_HOT", "company": "Northbeam Ops", "channels": ["email", "linkedin", "bogus"],
        "points": {"intent": 25, "traction": 18, "sales": 14, "terms": 12, "fit": 9, "fresh": 10, "contact": 99},
        "contacts": [{"kind": "מייל", "value": "Dana@NorthbeamOps.com", "status": "ok"},
                     {"kind": "אתר", "value": "https://www.northbeamops.com/about", "status": "ok"},
                     {"kind": "טלפון", "value": "—", "status": "miss"}], "status": "new"}


def data():
    return {"leads": [copy.deepcopy(LEAD), {"id": "b2", "type": "ADV_IL", "company": "סטודיו", "channels": ["email", "whatsapp"],
                                            "points": {"intent": 10}, "status": "new"}]}


def test_score_caps_each_part():
    assert P.score(LEAD) == 25 + 18 + 14 + 12 + 9 + 10 + 5
    assert P.band(91) == "hot" and P.band(70) == "priority" and P.band(55) == "review" and P.band(54) == "low"


def test_israeli_advertiser_is_email_and_messenger_only():
    d = data()
    assert P.channels_for(P.find(d, "b2")) == ["email", "messenger"]
    assert P.channels_for(P.find(d, "a1")) == ["email", "linkedin"]
    with pytest.raises(ValueError):
        P.approve(d, "b2", "whatsapp", "", "hi", "t")


def test_approve_and_manual():
    d = data()
    P.approve(d, "a1", "email", "subj", "body", "t")
    assert P.find(d, "a1")["status"] == "approved" and P.find(d, "a1")["drafts"]["email"]["body"] == "body"
    P.approve(d, "b2", "messenger", "", "היי", "t")
    assert P.find(d, "b2")["status"] == "manual_sent"
    with pytest.raises(ValueError):
        P.approve(d, "a1", "email", "", "  ", "t")


@pytest.mark.parametrize("value,want", [
    ("https://www.facebook.com/GalYogaStudio/", "https://m.me/GalYogaStudio"),
    ("https://www.facebook.com/profile.php?id=1000123", "https://m.me/1000123"),
    ("m.me/clinicx", "https://m.me/clinicx"),
    ("123456789", "https://m.me/123456789"),
    ("עמוד הפייסבוק", None),
])
def test_messenger_link(value, want):
    assert P.messenger_link({"contacts": [{"kind": "Messenger", "value": value, "status": "ok"}]}) == want
    assert P.messenger_link({"contacts": []}) is None


def test_whatsapp_is_manual_with_wa_link():
    d = data()
    d["leads"][0]["contacts"][2] = {"kind": "טלפון", "value": "+1 (502) 770-0100", "status": "ok"}
    d["leads"][0]["channels"].append("whatsapp")
    assert P.wa_link(d["leads"][0], "hi there?") == "https://wa.me/15027700100?text=hi%20there%3F"
    assert P.wa_link(LEAD, "hi") is None  # phone missing
    P.approve(d, "a1", "whatsapp", "", "hi", "t")
    assert P.find(d, "a1")["status"] == "manual_sent"


def test_block_by_domain_hides_other_leads_of_same_company():
    d = data()
    d["leads"].append({"id": "c3", "company": "Other", "contacts": [{"kind": "מייל", "value": "ops@northbeamops.com"}], "status": "new"})
    rows = P.block(d, "a1", by_email=False, by_domain=True, now_iso="t")
    assert rows == [{"company": "Northbeam Ops", "email": "", "domain": "northbeamops.com", "at": "t"}]
    assert [l["id"] for l in P.visible(d, "2026-12-13")] == ["b2"]
    P.unblock(d, 0)
    assert "c3" in [l["id"] for l in P.visible(d, "2026-12-13")]


def test_block_without_contacts_uses_company():
    d = data()
    P.block(d, "b2", True, True, "t")
    assert d["blocked"][0]["company"] == "סטודיו" and P.is_blocked(P.find(d, "b2"), d["blocked"])


def test_remove_restore_defer():
    d = data()
    P.remove(d, "a1", "t")
    assert "a1" not in [l["id"] for l in P.visible(d, "2026-12-13")]
    P.restore(d, "a1")
    assert P.find(d, "a1")["status"] == "new"
    P.defer(d, "a1", "2026-12-15", "t")
    assert "a1" not in [l["id"] for l in P.visible(d, "2026-12-13")]
    assert "a1" in [l["id"] for l in P.visible(d, "2026-12-15")]


def test_request_enrich_only_missing():
    d = data()
    assert P.request_enrich(d, "a1", "טלפון") and P.find(d, "a1")["contacts"][2]["enrich"]
    assert not P.request_enrich(d, "a1", "מייל")


def test_cost_today():
    assert P.cost_today({"costs": {"2026-12-13": {"a": 6, "b": 14.5}}}, "2026-12-13")[0] == 20.5
    assert P.cost_today({}, "x")[0] == 0


def test_tasks_open_and_resolve():
    d = {"tasks": [{"id": "t1", "kind": "money", "status": "open"}, {"id": "t2", "kind": "code", "status": "done"}, {"id": "t3"}]}
    assert [t["id"] for t in P.open_tasks(d)] == ["t1", "t3"]
    P.resolve_task(d, "t1", "approved", "2026-12-13 23:00")
    assert d["tasks"][0]["status"] == "approved" and [t["id"] for t in P.open_tasks(d)] == ["t3"]
    with pytest.raises(ValueError):
        P.resolve_task(d, "t3", "maybe", "x")
    with pytest.raises(ValueError):
        P.resolve_task(d, "nope", "done", "x")


def test_hot_in_queue_counts_new_hot_only():
    d = data()
    assert P.hot_in_queue(d, "2026-12-13") == 1  # a1 scores 93; b2 is low
    P.find(d, "a1")["status"] = "approved"
    assert P.hot_in_queue(d, "2026-12-13") == 0


def test_apify_daily_cap():
    usage = {"data": {"dailyServiceUsages": [{"date": "2026-12-13T00:00:00.000Z", "totalUsageCreditsUsd": 3.2},
                                             {"date": "2026-12-12T00:00:00.000Z", "totalUsageCreditsUsd": 9}]}}
    assert P.apify_spent_on(usage, "2026-12-13") == 3.2 and P.apify_spent_on({}, "2026-12-13") == 0
    assert P.apify_allowance(3.2) == 2.8 and P.apify_allowance(7) == 0


def test_adv_il_linkedin_only_when_not_local_and_pause():
    base = {"type": "ADV_IL", "channels": ["email", "linkedin", "whatsapp"]}
    assert P.channels_for({**base, "local": True}) == ["email", "messenger"]
    assert P.channels_for({**base, "local": None}) == ["email", "messenger"]
    assert P.channels_for({**base, "local": False}) == ["email", "linkedin", "messenger"]
    d = P.set_paused({}, True, "2026-12-13 23:40")
    assert d["paused"] is True and d["paused_at"] == "2026-12-13 23:40"
    assert P.set_paused(d, False, "x")["paused"] is False


def test_funnel_counts_each_stage_per_source_and_type():
    d = {"leads": [
        {"source": "Drushim", "type": "SETTER", "market": "IL", "status": "new", "contacts": []},
        {"source": "Drushim", "type": "SETTER", "market": "IL", "status": "approved", "approved_channel": "email", "sent_at": "T",
         "contacts": [{"kind": "מייל", "status": "ok"}]},
        {"source": "Drushim", "type": "SETTER", "market": "IL", "status": "removed", "approved_channel": "email", "sent_at": "T",
         "replied_at": "T2", "contacts": [{"kind": "מייל", "status": "ok"}]},
        {"source": "Crustdata", "type": "HIRE", "market": "US", "status": "manual_sent", "contacts": [{"kind": "אתר", "status": "ok"}]}]}
    f = P.funnel(d)
    assert [r["source"] for r in f] == ["Drushim", "Crustdata"]
    assert {k: f[0][k] for k in ("found", "contact", "approved", "sent", "replied")} == {"found": 3, "contact": 2, "approved": 2, "sent": 2, "replied": 1}
    assert (f[1]["icp"], f[1]["contact"], f[1]["approved"], f[1]["sent"]) == ("מגייס", 0, 1, 1)


def test_plan_rows_live_status_replaces_planned():
    plan = [{"name": "a", "status": "ready", "leads": 5, "sl": 11, "email": "x", "linkedin": "—", "whatsapp": "—"},
            {"name": "b", "status": "live", "leads": 0, "sl": (21, 22), "email": "y", "linkedin": "z", "whatsapp": "—"},
            {"name": "c", "status": "idea", "email": "—", "linkedin": "—", "whatsapp": "w"}]
    sl = [{"id": 11, "status": "ACTIVE", "status_he": "פעיל", "leads": 40}, {"id": 22, "status": "PAUSED", "status_he": "מושהה", "leads": 3}]
    a, b, c = P.plan_rows(plan, sl)
    assert (a["status_text"], a["leads_now"], a["from_live"]) == ("פעיל", 40, True)
    assert (b["status_text"], b["leads_now"], b["sl_text"]) == ("מושהה", 3, "21 / 22")
    assert (c["status_text"], c["leads_now"], c["sl_text"], c["from_live"]) == ("מתוכנן", 0, "—", False)
    assert P.channel_counts(plan) == {"email": 2, "linkedin": 1, "whatsapp": 1}


def test_campaign_plan_rows_are_complete():
    for c in P.CAMPAIGN_PLAN:
        assert c["status"] in P.PLAN_STATUS and all(c.get(k) for k in ("name", "icp", "market", "email", "linkedin", "whatsapp")), c


def test_day3_leads_picks_only_quiet_leads_emailed_3_days_ago():
    import datetime as dt
    now = dt.datetime(2026, 12, 17, 12, tzinfo=dt.timezone.utc)
    old, new = "2026-12-14T10:00:00.000Z", "2026-12-16T10:00:00.000Z"
    stats = [{"lead_email": "a@x.com", "sent_time": old}, {"lead_email": "b@x.com", "sent_time": new},
             {"lead_email": "c@x.com", "sent_time": old, "reply_time": new}, {"lead_email": "d@x.com", "sent_time": old},
             {"lead_email": "e@x.com", "sent_time": old}]
    li = {"linkedin_url": "https://linkedin.com/in/a"}
    leads = [{"email": "a@x.com", "custom_fields": li}, {"email": "b@x.com", "custom_fields": li},
             {"email": "c@x.com", "custom_fields": li}, {"email": "d@x.com", "custom_fields": {}},
             {"email": "e@x.com", "custom_fields": {**li, "li_pushed": "2026-12-16"}}, {"email": "f@x.com", "custom_fields": li}]
    assert [l["email"] for l in P.day3_leads(stats, leads, now)] == ["a@x.com"]
    pair = P.heyreach_pair({"email": "a@x.com", "first_name": "Al", "company_name": "Acme", "custom_fields": li}, 251747)
    assert pair["linkedInAccountId"] == 251747 and pair["lead"]["customUserFields"] == [{"name": "company", "value": "Acme"}]
