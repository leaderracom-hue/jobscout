// gmail-alerts.gs — Google Apps Script, runs inside Assaf's own Google account (Assaf 02 Dec).
// Returns the LinkedIn Job Alert emails of the last 2 days as JSON, read-only. Nothing leaves Google except to his own browser.
// Setup once: script.google.com → New project → paste this → Deploy → New deployment → Web app,
//   Execute as: Me, Who has access: Only myself → copy the /exec URL into the extension settings.
function doGet() {
  const threads = GmailApp.search("from:jobalerts-noreply@linkedin.com newer_than:2d", 0, 50);
  const emails = [];
  threads.forEach(t => t.getMessages().forEach(m => {
    emails.push({ date: m.getDate().toISOString(), subject: m.getSubject(), body: m.getPlainBody() });
  }));
  return ContentService.createTextOutput(JSON.stringify({ emails })).setMimeType(ContentService.MimeType.JSON);
}
