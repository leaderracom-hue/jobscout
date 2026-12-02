// jobview.js — passive read of one LinkedIn job page (Assaf 02 Dec, Job Alerts intake). Reads only; clicks nothing.
// window.JobScoutReadJob() → { desc, easyApply, poster, postedAgo, hoursAgo, closed }
(() => {
  window.JobScoutReadJob = async () => {
    await new Promise(r => setTimeout(r, 3000 + Math.random() * 1500));
    const txt = el => (el?.innerText || "").trim();
    const main = document.querySelector("main") || document.body;
    const descEl = document.querySelector("#job-details, .jobs-description__content, .jobs-box__html-content, [data-testid=expandable-text-box], article");
    const desc = txt(descEl) || txt(main).slice(0, 8000);
    const easyApply = [...main.querySelectorAll("button, a")].some(b => /^\s*easy apply/i.test(b.getAttribute("aria-label") || txt(b)));
    const head = txt(main).slice(0, 2500);
    const m = head.match(/(\d+)\s+(minute|hour|day|week|month)s?\s+ago/i) || (/(just now|moments ago)/i.test(head) ? [0, 0, "minute"] : null);
    const hoursAgo = m ? Number(m[1]) * { minute: 1 / 60, hour: 1, day: 24, week: 168, month: 720 }[m[2].toLowerCase()] : null;
    const team = [...main.querySelectorAll("h2, h3")].find(h => /meet the hiring team|people you can reach out to/i.test(txt(h)));
    const poster = team ? txt(team.parentElement?.querySelector('a[href*="/in/"] strong, a[href*="/in/"] span[aria-hidden=true], a[href*="/in/"]')).split("\n")[0].trim() : "";
    const closed = /no longer accepting applications/i.test(head);
    return { desc: desc.slice(0, 12000), easyApply, poster, postedAgo: m ? m[0] : "", hoursAgo, closed };
  };
})();
