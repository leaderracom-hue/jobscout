"""Partners pages render and their buttons change the store (13 Dec). In-memory store, no network."""
from streamlit.testing.v1 import AppTest


def harness(page):
    import copy
    import streamlit as st
    import partners_ui as LP
    box = st.session_state.setdefault("box", {"d": copy.deepcopy(LP.SAMPLE), "sha": "x"})

    def load():
        return copy.deepcopy(box["d"]), box["sha"]

    def update(fn, msg):
        fn(box["d"])
        return True
    store = LP.Store(load, update)
    {"inbox": lambda: LP.page_inbox(store, lambda l, c, b: "NEW " + b), "queues": lambda: LP.page_queues(store),
     "blocked": lambda: LP.page_blocked(store), "status": lambda: LP.page_status(store),
     "overview": lambda: LP.page_overview(store, lambda: {"hr": [{"id": 7, "name": "שותפים", "status": "PAUSED", "status_he": "מושהה", "leads": 55,
                                                                   "in_progress": 0, "finished": 9}],
                                                           "sl": [], "errors": {"sl": "401"}}),
     "campaigns": lambda: LP.page_campaigns(lambda: {"hr": [], "sl": [{"id": 4830281, "status": "ACTIVE", "status_he": "פעיל", "leads": 200}],
                                                     "errors": {}})}[page]()


def run(page):
    at = AppTest.from_function(harness, args=(page,), default_timeout=20)
    at.run()
    assert not at.exception, at.exception
    return at


def btn(at, label):
    return next(b for b in at.button if b.label == label)


def test_all_pages_render():
    for p in ("inbox", "queues", "blocked", "status", "overview", "campaigns"):
        run(p)


def test_approve_edited_draft_then_queue():
    at = run("inbox")
    at.text_area[0].set_value("Edited body").run()
    btn(at, "אשר ושלח לתור").click().run()
    l = at.session_state["box"]["d"]["leads"][0]
    assert l["status"] == "approved" and l["drafts"]["email"]["body"] == "Edited body" and l["approved_channel"] == "email"


def test_rewrite_and_remove_and_block():
    at = run("inbox")
    btn(at, "נסח מחדש").click().run()
    assert at.session_state["box"]["d"]["leads"][0]["drafts"]["email"]["body"].startswith("NEW ")
    btn(at, "הסר ליד").click().run()
    assert at.session_state["box"]["d"]["leads"][0]["status"] == "removed"
    btn(at, "חסום לצמיתות").click().run()  # now on the next lead (Pixel&Flow)
    d = at.session_state["box"]["d"]
    assert {b["domain"] for b in d["blocked"]} >= {"example.org"} and d["leads"][1]["status"] == "removed"


def test_israeli_advertiser_shows_messenger_only():
    at = run("inbox")
    at.session_state["ldr_sel"] = "s3"
    at.run()
    assert [r.options for r in at.radio] == [["Messenger (ידני)"]]
    assert any(b.label == "נשלח ידנית" for b in at.button)


def test_overview_shows_signals_funnel_and_campaign_errors():
    import copy
    import partners_ui as LP
    d = copy.deepcopy(LP.SAMPLE)
    d["leads"][0].update(type="HIRE", market="US", source="Crustdata")
    at = AppTest.from_function(harness, args=("overview",), default_timeout=20)
    at.session_state["box"] = {"d": d, "sha": "x"}
    at.run()
    assert not at.exception, at.exception
    assert at.metric[0].value == "1" and len(at.dataframe) == 2
    assert any("Smartlead לא זמין" in w.value for w in at.warning)


def test_campaigns_tab_merges_live_status_and_filters_channel():
    import core.partners as P
    at = run("campaigns")
    assert at.metric[0].value == str(len(P.CAMPAIGN_PLAN))
    df = at.dataframe[0].value
    assert df.loc[df["Smartlead"] == "4830281", "לידים"].iloc[0] == 200
    at.segmented_control[0].set_value("whatsapp").run()
    assert len(at.dataframe[0].value) == P.channel_counts(P.CAMPAIGN_PLAN)["whatsapp"]
