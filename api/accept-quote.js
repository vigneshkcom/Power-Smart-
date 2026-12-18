// POST /api/accept-quote: a customer accepted their quotation.
// Emails PowerSmart a notification and either returns the assigned payment URL
// or records that the customer requested a call to arrange payment.
//
// Env vars: RESEND_API_KEY (required), NOTIFY_EMAIL (optional, default support),
//           RESEND_FROM_EMAIL / RESEND_REPLY_TO (optional).

const Q = require("./_quote");
const SB = require("./_supabase");
const QP = require('./_quote-payments');
const CN = require('./_care-notice');

// December is fully booked: new acceptances before 1 January 2027 (Brisbane) are for January installation.
const BOOKED_OUT_TAG_ENABLED = true;
function nextYearTag(now = new Date()) {
  return BOOKED_OUT_TAG_ENABLED && now.getTime() < Date.parse("2027-01-01T00:00:00+10:00") ? "2027 INSTALL" : "";
}

async function logAcceptance({ ref, customerName, lead, payableToday, paymentMethod, address, billing }) {
  if (!SB.configured()) throw new Error("The customer record service is not configured");
  if (!lead) throw new Error("We could not find this quote. Please call 0475 184 984.");
  await SB.sb(`leads?id=eq.${encodeURIComponent(lead.id)}`, {
    method: "PATCH",
    body: {
      stage: "quote_accepted",
      payment_preference: paymentMethod,
      address_line1: address.line1,
      address_suburb: address.suburb,
      address_state: address.state,
      address_postcode: address.postcode,
      postcode: address.postcode,
    },
    prefer: "return=minimal",
  });
  // Billing address (only when it differs from the installation address). Saved separately so a database that hasn't
  // had supabase/billing-address.sql run yet can never block an acceptance.
  let billingNote = "";
  if (billing) {
    try {
      await SB.sb(`leads?id=eq.${encodeURIComponent(lead.id)}`, { method: "PATCH", body: { billing_line1: billing.line1, billing_suburb: billing.suburb, billing_state: billing.state, billing_postcode: billing.postcode }, prefer: "return=minimal" });
      billingNote = ` Billing address: ${billing.full}.`;
    } catch (e) { billingNote = ` Billing address ${billing.full} could NOT be saved (${e.message}); add it on the customer card.`; }
  }
  try {
      await SB.sb("lead_comments", {
        method: "POST",
        body: { lead_id: lead.id, author: "System", kind: "status", body: (nextYearTag() ? `${nextYearTag()}: ` : "") + (paymentMethod === "phone"
          ? `${customerName || "Customer"} accepted quote ${ref || ""} for ${address.full} and requested a call to arrange the ${Q.fmt(payableToday)} fee. Call the customer, arrange payment, then book them in.`
          : `${customerName || "Customer"} accepted quote ${ref || ""} for ${address.full} and was sent to secure online checkout for the ${Q.fmt(payableToday)} fee. Confirm payment, then book them in.`) },
        prefer: "return=minimal",
      });
  } catch (e) { console.error("accept-quote pipeline comment failed:", e.message); }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const b = req.body || {};
  const ref = String(b.ref || "").slice(0, 40).trim();
  const customerName = String(b.customerName || "").slice(0, 120).trim();
  const customerEmail = String(b.customerEmail || "").slice(0, 254).trim();
  const agentName = String(b.agentName || "").slice(0, 120).trim().replace(/^Vignesh$/i, "Sunny");
  const paymentMethod = b.paymentMethod === "phone" ? "phone" : "stripe";
  const address = {
    line1: String(b.addressLine1 || "").slice(0, 180).trim(),
    suburb: String(b.addressSuburb || "").slice(0, 100).trim(),
    state: String(b.addressState || "").slice(0, 20).trim().toUpperCase(),
    postcode: String(b.addressPostcode || "").slice(0, 12).trim(),
  };
  if (!address.line1 || !address.suburb || !address.state || !address.postcode) {
    return res.status(400).json({ error: "Please enter the complete installation address" });
  }
  address.full = `${address.line1}, ${address.suburb} ${address.state} ${address.postcode}`;
  // The faulty-alarm notice must have been ticked, and the page must be showing the wording this server knows.
  if (b.careNoticeAccepted !== true) return res.status(400).json({ error: "Please tick the box to confirm you've read how faulty alarms are handled." });
  if (b.careNoticeVersion !== CN.VERSION && (!CN.INSPECTION_VERSION || b.careNoticeVersion !== CN.INSPECTION_VERSION)) return res.status(400).json({ error: "This page is out of date. Please refresh it and try again." });
  // Optional billing address: the customer ticks "same as installation" or enters a different one for the invoice.
  let billing = null;
  if (b.billingSame === false) {
    billing = {
      line1: String(b.billingLine1 || "").slice(0, 180).trim(), suburb: String(b.billingSuburb || "").slice(0, 100).trim(),
      state: String(b.billingState || "").slice(0, 20).trim().toUpperCase(), postcode: String(b.billingPostcode || "").slice(0, 12).trim(),
    };
    if (!billing.line1 || !billing.suburb || !billing.state || !billing.postcode) return res.status(400).json({ error: "Please enter the complete billing address" });
    billing.full = `${billing.line1}, ${billing.suburb} ${billing.state} ${billing.postcode}`;
  }
  let serviceMode, q, stripeUrl = null, paymentReceived = false, careLead = null;
  try {
    if (!ref || !customerEmail) throw new Error('Please open the link in your quote or contact PowerSmart.');
    const quotes = await SB.sb(`sent_emails?quote_ref=eq.${encodeURIComponent(ref)}&to_email=eq.${encodeURIComponent(customerEmail.toLowerCase())}&kind=eq.quote&status=eq.sent&select=id,lead_id,quote_ref,quote_total,body_html&order=created_at.desc&limit=1`);
    const quote = quotes?.[0];
    if (!quote?.lead_id) throw new Error('We could not find this quote. Please contact PowerSmart.');
    const leads = await SB.sb(`leads?id=eq.${encodeURIComponent(quote.lead_id)}&select=id,email,quote_ref&limit=1`);
    const lead = leads?.[0];
    if (!lead || lead.quote_ref !== ref || lead.email?.toLowerCase() !== customerEmail.toLowerCase()) throw new Error('Please use your latest quote link or contact PowerSmart.');
    const saved = QP.quoteOptions(quote);
    serviceMode = saved.serviceMode; q = saved.calculation;
    const requiredCareVersion = serviceMode === "inspect" ? CN.INSPECTION_VERSION || CN.VERSION : CN.VERSION;
    if (b.careNoticeVersion !== requiredCareVersion) return res.status(400).json({ error: "This page is out of date. Please refresh it and review the notice for your quote." });
    if (paymentMethod === 'stripe') {
      const checkout = await QP.checkout(quote, lead);
      stripeUrl = checkout.url; paymentReceived = checkout.paid;
    }
    if (paymentReceived) return res.status(200).json({ ok: true, paymentMethod, paymentReceived, stripeUrl });
    await logAcceptance({ ref, customerName, lead, payableToday: q.payableToday, paymentMethod, address, billing });
    careLead = lead;
  } catch (error) {
    return res.status(500).json({ error: error.message || "Could not save the accepted quote" });
  }

  // Record the tick on the customer and email them (bcc support) the PDF copy. Never blocks or fails the acceptance.
  await CN.acceptAndSend({ lead: careLead, name: customerName, ref, address: address.full, agent: "System", version: serviceMode === "inspect" ? CN.INSPECTION_VERSION || CN.VERSION : CN.VERSION });

  const tag = nextYearTag();
  const apiKey = 'transactional-email';
  if (apiKey) {
    const rows = q.lines.map((l) =>
      `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;font-size:13px;">${Q.escapeHtml(l.label)}</td><td align="center" style="padding:6px 10px;border-bottom:1px solid #eee;font-size:13px;">${l.qty}</td><td align="right" style="padding:6px 10px;border-bottom:1px solid #eee;font-size:13px;">${Q.fmt(l.amount)}</td></tr>`
    ).join("");

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0B1B1F;">
        <div style="background:#0B1B1F;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;">
          <strong style="font-size:16px;">Quote accepted - ${Q.escapeHtml(ref || "no ref")}</strong>
        </div>
        ${tag ? `<div style="background:#FFF3CD;color:#664D03;padding:12px 20px;font-size:14px;font-weight:bold;">${tag}: accepted for January 2027 scheduling. Do not book in December 2026.</div>` : ""}
        <div style="border:1px solid #eee;border-top:none;padding:20px;border-radius:0 0 10px 10px;">
          <p style="margin:0 0 12px;font-size:14px;"><strong>${Q.escapeHtml(customerName || "A customer")}</strong> has accepted their ${serviceMode === "inspect" ? "inspection" : "installation"} quote${paymentMethod === "phone" ? ` and requested a call to arrange the ${Q.fmt(q.payableToday)} ${serviceMode === "inspect" ? "inspection" : "electrician call-out"} fee.` : ` and been sent to secure online checkout to pay the ${Q.fmt(q.payableToday)} ${serviceMode === "inspect" ? "inspection" : "electrician call-out"} fee.`}</p>
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:14px;">
            <tr><td style="padding:4px 10px;color:#6B8288;">Customer</td><td style="padding:4px 10px;"><strong>${Q.escapeHtml(customerName || "Not provided")}</strong></td></tr>
            <tr><td style="padding:4px 10px;color:#6B8288;">Email</td><td style="padding:4px 10px;">${Q.escapeHtml(customerEmail || "Not provided")}</td></tr>
            <tr><td style="padding:4px 10px;color:#6B8288;">Installation address</td><td style="padding:4px 10px;"><strong>${Q.escapeHtml(address.full)}</strong></td></tr>
            ${billing ? `<tr><td style="padding:4px 10px;color:#6B8288;">Billing address</td><td style="padding:4px 10px;"><strong>${Q.escapeHtml(billing.full)}</strong></td></tr>` : ""}
            <tr><td style="padding:4px 10px;color:#6B8288;">Quote ref</td><td style="padding:4px 10px;">${Q.escapeHtml(ref || "Not provided")}</td></tr>
            ${agentName ? `<tr><td style="padding:4px 10px;color:#6B8288;">Prepared by</td><td style="padding:4px 10px;">${Q.escapeHtml(agentName)}</td></tr>` : ""}
          </table>
          <table style="width:100%;border-collapse:collapse;">${rows}
            <tr><td style="padding:8px 10px;font-weight:bold;">Total (incl. GST)</td><td></td><td align="right" style="padding:8px 10px;font-weight:bold;">${Q.fmt(q.total)}</td></tr>
          </table>
          <p style="margin:14px 0 0;font-size:12px;color:#6B8288;">${paymentMethod === "phone" ? "Call the customer to arrange payment, then book the installation." : "Confirm payment in the portal, then book the installation and follow up with the customer."}</p>
        </div>
      </div>`;

    const paymentText = paymentMethod === "phone"
      ? `requested a call to arrange the ${Q.fmt(q.payableToday)} fee`
      : `was sent to secure online checkout for the ${Q.fmt(q.payableToday)} fee`;
    const text = `${tag ? `${tag}: accepted for January 2027 scheduling. Do not book in December 2026.\n\n` : ""}Quote accepted - ${ref || "no ref"}\n\n${customerName || "A customer"} accepted their ${serviceMode} quote and ${paymentText}.\n\nCustomer: ${customerName || "Not provided"}\nEmail: ${customerEmail || "Not provided"}\nInstallation address: ${address.full}\nRef: ${ref || "Not provided"}\nPayment method: ${paymentMethod === "phone" ? "Call requested" : "Online payment"}\n${agentName ? "Prepared by: " + agentName + "\n" : ""}\n${q.lines.map((l) => `- ${l.label} (${l.qty}): ${Q.fmt(l.amount)}`).join("\n")}\nTotal (incl. GST): ${Q.fmt(q.total)}`;

    try {
      const { Resend } = require('./_transactional-mail');
      const resend = new Resend(apiKey);
      await resend.emails.send({
        from: `PowerSmart <${Q.SUPPORT_EMAIL}>`,
        to: process.env.NOTIFY_EMAIL || Q.SUPPORT_EMAIL,
        replyTo: customerEmail || (process.env.RESEND_REPLY_TO || Q.SUPPORT_EMAIL),
        subject: `${tag ? `[${tag}] ` : ""}${paymentMethod === "phone" ? "Quote accepted, call requested" : "Quote accepted"} - ${customerName || "customer"} (${ref || "no ref"})`,
        html,
        text,
      });
    } catch (err) {
      // Don't block the customer's payment on our notification failing.
      console.error("accept-quote notify failed:", err && err.message);
    }
  }

  return res.status(200).json({ ok: true, paymentMethod, paymentReceived, stripeUrl: paymentMethod === "stripe" ? stripeUrl : null });
};
