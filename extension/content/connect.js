// connect.js — LinkedIn outreach to the person who posted a job Assaf applied to (Assaf 02 Dec).
// Selectors checked on real LinkedIn 02 Dec: the invite dialog lives in the #interop-outlet shadow root.
//   window.JobScoutFindPerson({ name, company }) on a people-search page → { path } | { none }
//   window.JobScoutConnect({ name, note, mode }) on the profile → sent | dry_ready | already | needs_you
//   window.JobScoutFollowUp({ name, text, mode }) on the profile → sent | dry_ready | not_connected | needs_you
(() => {
  if (window.JobScoutConnect) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 700));
  const txt = el => (el?.innerText || "").replace(/\s+/g, " ").trim();
  const roots = () => [document, ...[...document.querySelectorAll("*")].filter(e => e.shadowRoot).map(e => e.shadowRoot)];
  const all = sel => roots().flatMap(r => [...r.querySelectorAll(sel)]);
  const low = s => String(s || "").toLowerCase();
  // 02 Dec real run: the invite dialog takes >1.5s to appear, so poll instead of a fixed sleep
  const waitFor = async (fn, ms = 10000) => { for (let t = 0; t < ms; t += 500) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 500)); } return null; };

  window.JobScoutFindPerson = async ({ name, company }) => {
    await sleep(2500);
    const want = low(name), co = low(company).split(/\s+/)[0];
    for (const a of document.querySelectorAll('main a[href*="/in/"]')) {
      let c = a; for (let i = 0; i < 8 && c && !/connect|message|follow/i.test(txt(c)); i++) c = c.parentElement;
      const t = low(txt(c));
      if (t.includes(want) && (!co || t.includes(co))) return { path: new URL(a.href).pathname };
    }
    return { none: true };
  };

  window.JobScoutConnect = async ({ name, note, mode }) => {
    await sleep(2500);
    const main = document.querySelector("main"); if (!main) return { status: "needs_you", note: "הפרופיל לא נטען" };
    if (/· 1st\b/.test(txt(main).slice(0, 3000))) return { status: "already", note: "כבר מחוברים" };
    if ([...main.querySelectorAll("button")].some(b => /pending/i.test(txt(b) + (b.getAttribute("aria-label") || "")))) return { status: "already", note: "בקשה כבר ממתינה" };
    const first = [...main.querySelectorAll("button, a")].find(b => /^invite .+ to connect$/i.test(b.getAttribute("aria-label") || "") && low(b.getAttribute("aria-label")).includes(low(name).split(" ")[0]));
    if (!first) return { status: "needs_you", note: "אין כפתור Connect (אולי מתחת ל-More)" };
    first.click();
    const add = await waitFor(() => all("button").find(b => /^add a note$/i.test(txt(b))));
    if (!add) return { status: "needs_you", note: "חלון ההזמנה לא נפתח" };
    add.click();
    const ta = await waitFor(() => all("textarea#custom-message, textarea[name=message]")[0]);
    if (!ta) return { status: "needs_you", note: "אין שדה הערה" };
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, note.slice(0, 300));
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(800);
    const send = all('button[aria-label="Send invitation"]')[0];
    if (mode !== "live") { all('button[aria-label="Dismiss"]').forEach(b => b.click()); return { status: "dry_ready", note: "מצב יבש: ההערה נכתבה, לא נשלח" }; }
    if (!send || send.disabled) return { status: "needs_you", note: "כפתור Send לא פעיל" };
    send.click(); await sleep(2000);
    return { status: "sent" };
  };

  window.JobScoutFollowUp = async ({ text, mode }) => {
    await sleep(2500);
    const main = document.querySelector("main");
    if (!/· 1st\b/.test(txt(main).slice(0, 3000))) return { status: "not_connected" }; // never InMail a stranger
    const msg = [...main.querySelectorAll("button, a")].find(b => /^message\b/i.test(txt(b) || b.getAttribute("aria-label") || ""));
    if (!msg) return { status: "needs_you", note: "אין כפתור Message" };
    msg.click();
    const box = await waitFor(() => all('div[role=textbox][contenteditable=true], .msg-form__contenteditable')[0]);
    if (!box) return { status: "needs_you", note: "חלון ההודעה לא נפתח" };
    box.focus(); document.execCommand("insertText", false, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(800);
    if (mode !== "live") return { status: "dry_ready", note: "מצב יבש: ההודעה נכתבה, לא נשלחה" };
    const send = all("button.msg-form__send-button, button[type=submit]").find(b => /^send$/i.test(txt(b)) && !b.disabled);
    if (!send) return { status: "needs_you", note: "כפתור Send לא פעיל" };
    send.click(); await sleep(1500);
    return { status: "sent" };
  };
})();
