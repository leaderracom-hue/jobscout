// linkedin.js — LinkedIn Easy Apply, inside Assaf's own logged-in tab. Needs content/fill.js loaded first.
// window.JobScoutEasyApply({ profile, cv, lang, mode }) → { status, note, steps }
//   status: "submitted" | "dry_ready" (dry mode, stopped at Submit) | "needs_you" | "no_button" | "login"
// Rules: CV only (no cover letter), never answers what the answer bank doesn't know, stops on any error or CAPTCHA.
(() => {
  if (window.JobScoutEasyApply) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 800)); // a little human jitter
  const txt = el => (el?.innerText || el?.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim();
  const btns = root => [...root.querySelectorAll("button")].filter(b => !b.disabled && b.offsetParent !== null);
  const find = (root, rx) => btns(root).find(b => rx.test(txt(b)) || rx.test(b.getAttribute("aria-label") || ""));

  const OPEN = /^\s*(easy apply|הגשה קלה|הגשת מועמדות קלה)\b/i;
  const SUBMIT = /submit application|שליחת (ה)?מועמדות|הגש מועמדות/i;
  const NEXT = /^(next|continue|review|continue to next step|review your application|הבא|המשך|בדיקה|סקירה)/i;
  const DONE = /application (was )?sent|your application was sent|הבקשה (שלך )?נשלחה|המועמדות (שלך )?נשלחה/i;

  // 02 Dec real run: LinkedIn now uses a native <dialog open> with hashed classes
  const dialog = () => document.querySelector("dialog[open], .jobs-easy-apply-modal, [data-test-modal-id='easy-apply-modal'], div[role=dialog]");

  // Resume page lists CVs uploaded before (radio per PDF, newest ticked). Pick the job's tailored CV by name;
  // if it isn't in the list, fill.js uploads it through the file input.
  function pickResume(d, name) {
    if (!name) return false;
    const want = name.toLowerCase();
    const r = [...d.querySelectorAll("input[type=radio]")].find(x => (x.closest("label,li,div")?.innerText || "").toLowerCase().includes(want));
    if (r) { if (!r.checked) r.click(); return true; }
    return false;
  }

  window.JobScoutEasyApply = async p => {
    if (/\/(login|checkpoint|authwall)/.test(location.pathname)) return { status: "login", note: "לינקדאין לא מחובר / בדיקת אבטחה. התחבר ידנית" };
    await sleep(1500);
    const open = find(document, OPEN);
    if (!open) return { status: "no_button", note: "אין כפתור Easy Apply (אולי כבר הגשת, או שהמשרה נסגרה)" };
    open.click(); await sleep(2500);

    const steps = [];
    for (let i = 0; i < 12; i++) {
      const d = dialog();
      if (!d) return { status: "needs_you", note: "חלון ההגשה לא נפתח", steps };
      if (/captcha|verify you.?re human|security check/i.test(d.innerText)) return { status: "needs_you", note: "בדיקת אבטחה. לא עוקף", steps };
      if (DONE.test(d.innerText)) return { status: "submitted", steps };

      const picked = /\.pdf/i.test(d.innerText) && pickResume(d, p.cv?.name);
      const r = await window.JobScoutFillIn(picked ? { ...p, cv: null } : p, d);
      if (picked) r.needs = r.needs.filter(n => !/^קובץ/.test(n));
      steps.push(r.done.length);
      if (r.needs.length) return { status: "needs_you", note: `חסר: ${r.needs.slice(0, 4).join(" · ")}`, steps };

      const submit = find(d, SUBMIT);
      if (submit) {
        // never follow the company by default
        d.querySelectorAll("input[type=checkbox]").forEach(c => { if (/follow/i.test(c.id + txt(c.closest("label") || c.parentElement)) && c.checked) c.click(); });
        if (p.mode !== "live") return { status: "dry_ready", note: "מצב יבש: הכל מולא, עצר לפני שליחה", steps };
        submit.click(); await sleep(3000);
        const after = dialog()?.innerText || document.body.innerText.slice(0, 4000);
        return DONE.test(after) ? { status: "submitted", steps } : { status: "needs_you", note: "נלחץ שלח אבל לא הופיע אישור. בדוק", steps };
      }
      const next = find(d, NEXT);
      if (!next) return { status: "needs_you", note: "לא מצאתי כפתור הבא", steps };
      next.click(); await sleep(2000);
      const err = d.querySelector(".artdeco-inline-feedback--error, [data-test-form-element-error-messages]");
      if (err && txt(err)) return { status: "needs_you", note: `שאלה בלי תשובה: ${txt(err).slice(0, 80)}`, steps };
    }
    return { status: "needs_you", note: "יותר מדי שלבים", steps };
  };
})();
