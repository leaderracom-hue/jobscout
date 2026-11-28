import pytest
from core import bdr


def test_hr_refuses_start():
    with pytest.raises(AssertionError):
        bdr.hr("k", "start_campaign", {"campaignId": 1})


def test_sse_parse():
    assert bdr._sse('event: message\ndata: {"a": 1}\n\n') == {"a": 1}
    assert bdr._sse('{"b": 2}') == {"b": 2}


def test_card_buttons():
    c = bdr.card({"id": 1, "name": "BDR x", "status": "IN_PROGRESS", "progressStats": {"totalUsers": 504, "totalUsersInProgress": 35}})
    assert c["leads"] == 504 and c["in_progress"] == 35 and c["can_pause"] and not c["can_resume"] and c["status_he"] == "רץ"
    assert bdr.card({"id": 2, "name": "BDR y", "status": "PAUSED"})["can_resume"]
    assert not bdr.card({"id": 3, "name": "BDR z", "status": "DRAFT"})["can_pause"]


def test_lead_rows():
    r = bdr.lead_rows([{"firstName": "Patrick", "lastName": "Jamal", "companyName": "Maxima", "profileUrl": "u",
                        "customFields": [{"name": "message_1", "value": "Thanks for connecting, Patrick."}]}])[0]
    assert r["name"] == "Patrick Jamal" and r["message_1"].startswith("Thanks") and r["connection_note"] == ""


def test_reply_rows():
    r = bdr.reply_rows([{"correspondentProfile": {"firstName": "A", "lastName": "B"}, "lastMessageText": "yes", "lastMessageAt": "2026-11-29T10:11:12Z"}])[0]
    assert r["name"] == "A B" and r["at"] == "2026-11-29 10:11" and r["new"] == ""
    assert bdr.reply_rows([{"read": False}])[0]["new"] == "🔥"


def test_daily_and_kpis():
    by = {f"2026-11-{d:02d}T00:00:00Z": {"connectionsSent": d} for d in range(1, 21)}
    rows = bdr.daily_rows(by, "2026-11-18")
    assert len(rows) == 14 and rows[0]["יום"] == "2026-11-05" and rows[-1]["הזמנות"] == 18
    k = bdr.kpis({"connectionsSent": 40, "connectionsAccepted": 10, "messagesSent": 0, "autoTaggedInterested": 2}, 504)
    assert k["accept_rate"] == "25%" and k["reply_rate"] == "–" and k["interested"] == 2 and k["leads"] == 504
