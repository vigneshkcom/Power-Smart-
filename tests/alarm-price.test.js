const test = require('node:test');
const assert = require('node:assert/strict');
const Fee = require('../api/_callout-fee');
const Q = require('../api/_quote');
const QP = require('../api/_quote-payments');

test('leads up to midnight 23 December (Brisbane) keep $79, later leads pay $85', () => {
  assert.equal(Fee.alarmCentsForLead({ created_at: '2026-12-23T23:59:59+10:00' }), 7900);
  assert.equal(Fee.alarmCentsForLead({ created_at: '2026-12-24T00:00:00+10:00' }), 8500);
  assert.equal(Fee.alarmCentsForLead(null, Date.parse('2026-12-23T12:00:00+10:00')), 7900);
  assert.equal(Fee.alarmCentsForLead(null, Date.parse('2026-12-24T12:00:00+10:00')), 8500);
});

test('a new $85 quote adds the $50 call-out and its saved link verifies', () => {
  const r = Q.renderQuoteEmail({ customerName: 'Test', customerEmail: 't@example.test', ref: '7100', serviceMode: 'install', alarmQty: 5, controllerQty: 1, discount: 0, calloutFee: 50, alarmPrice: 85, issueDate: 'x', validUntil: 'y' });
  assert.equal(r.quote.total, 5 * 85 + 35 + 50);
  assert.equal(r.quote.payableToday, 50);
  assert.equal(r.quote.balance, 5 * 85 + 35);
  assert.match(r.html, /price=85/);
  const saved = QP.quoteOptions({ body_html: r.html, quote_total: r.quote.total });
  assert.equal(saved.alarmPrice, 85);
});

test('quotes already sent stay at $79', () => {
  const r = Q.renderQuoteEmail({ customerName: 'Test', customerEmail: 't@example.test', ref: '7099', serviceMode: 'install', alarmQty: 5, controllerQty: 0, calloutFee: 50, issueDate: 'x', validUntil: 'y' });
  assert.equal(r.quote.total, 5 * 79 + 50);
  assert.doesNotMatch(r.html, /price=/);
  assert.equal(QP.quoteOptions({ body_html: r.html, quote_total: r.quote.total }).alarmPrice, 79);
});
