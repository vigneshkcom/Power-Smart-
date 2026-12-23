// Existing customers retain the rate offered before this change.
const CUTOVER_UTC = '2026-11-06T03:15:00Z';
const LEGACY_CENTS = 3500;
const CURRENT_CENTS = 5000;

function centsForLead(lead) {
  if (!lead || !lead.created_at) throw new Error('Customer pricing date is unavailable.');
  const created = Date.parse(lead.created_at);
  if (!Number.isFinite(created)) throw new Error('Customer pricing date is invalid.');
  return created < Date.parse(CUTOVER_UTC) ? LEGACY_CENTS : CURRENT_CENTS;
}

// Smoke alarm unit price. Leads that came in up to midnight 23 December 2026 (Brisbane) keep $79.
const ALARM_CUTOVER_UTC = '2026-12-23T14:00:00Z';
const ALARM_LEGACY_CENTS = 7900;
const ALARM_CURRENT_CENTS = 8500;

// No lead yet (a brand-new phone customer) is priced by the time of the quote.
function alarmCentsForLead(lead, now = Date.now()) {
  const created = lead && lead.created_at ? Date.parse(lead.created_at) : now;
  if (!Number.isFinite(created)) throw new Error('Customer pricing date is invalid.');
  return created < Date.parse(ALARM_CUTOVER_UTC) ? ALARM_LEGACY_CENTS : ALARM_CURRENT_CENTS;
}

module.exports = { CUTOVER_UTC, LEGACY_CENTS, CURRENT_CENTS, centsForLead, ALARM_CUTOVER_UTC, ALARM_LEGACY_CENTS, ALARM_CURRENT_CENTS, alarmCentsForLead };
