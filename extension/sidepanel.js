// sidepanel.js — the send queue from the data repo, one "Open & fill" button per job. Submit stays with Assaf.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const STATUS = { queued: "ממתין", ready: "מולא · ממתין שתלחץ שלח", needs_you: "צריך אותך", unsupported: "אתר שעוד לא נתמך", skipped: "נסגר בלי שליחה", failed: "נכשל", submitting: "נשלח, מחכה לאישור האתר" };
const DOOR = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", comeet: "Comeet", workable: "Workable", smartrecruiters: "SmartRecruiters", "no-account-ats": "מערכת בלי הרשמה" };
const send = msg => chrome.runtime.sendMessage(msg);

async function loadSettings() {
  const s = await chrome.storage.local.get(["ghToken", "ghRepo", "mode", "alertsUrl"]);
  $("mode").value = s.mode || "dry";
  $("alerts").value = s.alertsUrl || "";
  $("tok").value = s.ghToken || ""; $("repo").value = s.ghRepo || "leaderracom-hue/jobscout-data";
  if (!s.ghToken) $("settings").open = true;
}
$("save").onclick = async () => {
  await chrome.storage.local.set({ ghToken: $("tok").value.trim(), ghRepo: $("repo").value.trim() || "leaderracom-hue/jobscout-data", mode: $("mode").value, alertsUrl: $("alerts").value.trim() });
  $("saved").textContent = "נשמר"; setTimeout(() => $("saved").textContent = "", 2000); render();
};
$("refresh").onclick = () => render();
$("fillHere").onclick = async () => {
  $("fillHere").disabled = true; $("err").textContent = "ממלא…";
  const r = await send({ type: "fillHere" });
  $("err").textContent = r?.error || (r?.done ? `מולאו ${r.done} שדות${r.job ? " · " + r.job : " · משרה לא מזוהה במאגר"}${r.cv ? "" : " · צרף קו״ח ידנית"}${r.needs?.length ? " · חסר: " + r.needs.slice(0, 4).join(", ") : ""}. בדוק ולחץ שלח בעצמך.` : "לא מצאתי טופס בדף");
  $("fillHere").disabled = false;
};
$("run").onclick = async () => { $("run").disabled = true; const r = await send({ type: $("run").dataset.running ? "stop" : "run" }); if (r?.error) $("err").textContent = r.error; $("run").disabled = false; render(); };

$("scan").onclick = async () => {
  $("scan").disabled = true; $("err").textContent = "";
  const r = await send({ type: "alerts" });
  $("err").textContent = r?.error || `נקראו ${r.emails} מיילים · ${r.added} משרות חדשות נוספו לדשבורד`;
  $("scan").disabled = false; render();
};

function card(j) {
  const fit = j.fit ?? null, cls = fit == null ? "" : fit >= 80 ? "f-hi" : fit >= 60 ? "f-mid" : "f-lo";
  const st = j.q?.status || "queued";
  return `<div class="job" data-key="${esc(j.key)}">
    <div class="row"><span class="fit ${cls}">${fit ?? "—"}</span>
      <div><div class="t"><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a></div>
      <div class="small muted">${esc(j.company || "—")} · ${esc(DOOR[j.door] || "אין דף הגשה בלי הרשמה")}</div></div></div>
    <div><span class="status s-${st}">${STATUS[st] || st}${j.q?.note ? " · " + esc(j.q.note) : ""}</span></div>
    <div class="small muted">קו"ח: ${esc(j.cv || "—")}${j.q?.auto ? " · נכנס אוטומטית (70+)" : ""}${j.q?.route === "easy_apply" ? " · Easy Apply" : ""}</div>
    <div class="acts">
      <button class="primary" data-act="open" ${j.door ? "" : "disabled"}>פתח ומלא</button>
      <button data-act="sentByHand">שלחתי ידנית</button>
      <button data-act="remove">הוצא מהתור</button>
    </div><div class="err"></div></div>`;
}

async function render() {
  $("err").textContent = "";
  const r = await send({ type: "queue" });
  if (r?.error) { $("err").textContent = r.error; $("list").innerHTML = ""; return; }
  $("counts").textContent = `בתור ${r.jobs.length} · נשלחו היום ${r.sentToday}/${r.cap}` + (r.toView ? ` · ${r.toView} משרות מההתראות לקריאה (כל 5 דק׳)` : "") + (r.linkedinWaitMin > 0 ? ` · לינקדאין בעוד ${r.linkedinWaitMin} דק׳` : "");
  $("run").textContent = r.running ? "■ עצור Easy Apply" : "▶ הפעל Easy Apply"; $("run").dataset.running = r.running ? "1" : "";
  const jobs = r.jobs.sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1));
  $("list").innerHTML = jobs.length ? jobs.map(card).join("") : `<div class="empty">התור ריק. ב-Job Scout לחץ "לשליחה ←" על משרות, והן יופיעו כאן.</div>`;
}

$("list").addEventListener("click", async e => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const box = b.closest(".job"), key = box.dataset.key, errEl = box.querySelector(".err");
  b.disabled = true; errEl.textContent = "";
  const r = await send({ type: b.dataset.act, key });
  if (r?.error) { errEl.textContent = r.error; b.disabled = false; return; }
  if (b.dataset.act === "open") { b.textContent = "נפתח, ממלא…"; return; }
  render();
});

chrome.runtime.onMessage.addListener(m => { if (m.type === "changed") render(); });
loadSettings().then(render);
