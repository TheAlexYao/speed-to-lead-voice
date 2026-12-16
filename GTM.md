# Go-To-Market Strategy, Sales Playbook, and Delivery

This document describes the proposed GTM motion for Speed to Lead Voice. Pricing, service levels, response-time claims, operating costs, and margin estimates below are planning assumptions, not independently verified guarantees. Validate them with pilots, actual provider bills, and customer feedback before using them as contractual or public claims.

## 1. Target ICP and market focus

### Initial geography and prospect profile

Start with high-ticket local service contractors in Tampa Bay, focusing on the 813 and 727 area codes. Prioritize businesses where urgent requests, missed calls, and fast follow-up can materially affect revenue.

Tier 1: emergency plumbing, roofing, HVAC, water and mold remediation, and electrical services.

Tier 2 expansion: medspas, cosmetic dental practices, and legal or injury intake. These segments may involve heightened privacy, advertising, or professional obligations; validate requirements and adapt data handling and scripts before serving them.

Qualify prospects for meaningful inbound call volume, high average job value, a clear after-hours or missed-call coverage gap, an available on-call escalation path, and willingness to run a measured pilot. Avoid implying that every missed call would have become a sale.

## 2. Sales playbook: the Leak Audit engine

### Prospecting

Build a focused list of Tampa Bay contractors from public business directories, company websites, local trade networks, and referrals. Record business name, service category, service area, published contact channels, apparent after-hours coverage, and outreach status. Respect site terms, privacy rules, and applicable calling, texting, and marketing requirements. Do not scrape or use personal contact data in ways that violate applicable rules.

### After-Hours Leak Audit

The purpose is to demonstrate the observable customer experience, not to impersonate a customer or manufacture a lost-revenue claim.

1. Review the prospect's publicly available website contact form and posted main number.
2. Outside normal business hours (the proposed test window is after 6:00 PM local time), test only channels that can be used without submitting deceptive or consequential information. Do not create a fake emergency, submit fabricated personal data, or repeatedly call.
3. Record the date, local time, channel, exact action, observed response, and elapsed time. Distinguish a voicemail, automated acknowledgement, form receipt, and human response. Preserve only minimum evidence needed and do not retain recordings or personal information without an appropriate basis and consent.
4. Phrase findings narrowly: “I tested the public intake channel at 7:15 PM and observed voicemail; I did not receive a live answer during the test.” Do not state that the company lost a particular job or amount unless independently established.

### Outreach hook

Use specific, verifiable observations and invite correction. Example: “I tested the public intake number at 7:15 PM last night and reached voicemail. When a homeowner needs a $15,000 roof replacement, the first contractor who responds may have an advantage. Would you be open to seeing a live after-hours intake demo?” Treat the job value as an illustrative scenario, not a claim about a real prospect or lost sale. Do not fabricate audit timestamps, project values, or outcomes.

### Interactive demo

Offer an in-person QR-code demonstration or a personalized link in the format `/demo?biz=[name]` if that route is implemented and the business identifier is safely encoded. Demonstrate using a clearly disclosed demo flow and a consenting participant. The intended experience is for the prospect to receive an AI call within two seconds after starting the demo; measure and describe actual timing, and do not promise the target until verified. Make clear that the call is a demonstration, not a live emergency service.

### Post-demo conversion

With appropriate consent, send an immediate automated SMS that summarizes the experience, includes a measured latency proof point, and links to a calendar booking page. Use only a substantiated figure and identify the test basis (for example, a measured demo run). Treat the sub-500ms figure as a target until measured and substantiated. Provide clear sender identity and a simple opt-out route; honor opt-outs promptly. Do not send an unsolicited follow-up merely because someone interacted with an unconsented demo.

## 3. Onboarding and delivery workflow: target 48-hour turnaround

The 48-hour turnaround is a target for a straightforward, cooperative customer after required information, access, approvals, and number-routing changes are available. It is not a guaranteed SLA and may be delayed by carrier provisioning, customer IT, compliance review, or missing escalation details.

### Intake and readiness

- Confirm business owner and authorized technical contact.
- Agree on hours, services, service area, call-routing behavior, fallback behavior, pilot success metrics, retention expectations, and who can access lead records.
- Obtain approved business facts, qualification questions, escalation contacts, and written consent/authorization for telephony and any recording/transcription.
- Confirm applicable privacy, telemarketing, recording-consent, and professional requirements with the customer.

### Telephony and routing

Configure conditional call forwarding from the existing number to a dedicated Twilio DID, using the carrier's supported forwarding code (the suggested `*71` sequence is carrier-specific and must be verified) or an approved VoIP/PBX rule for unanswered, busy, or after-hours calls. Test activation and deactivation with the customer. Preserve emergency calling and normal routing behavior; ensure clear rollback instructions and do not change production routing without explicit authorization.

### Knowledge and logic configuration

Configure the business profile, service areas, operating hours, excluded services, emergency-tier qualification criteria, approved scripts, and escalation contacts in Convex or the agreed source of truth. Require business review before publishing. Keep emergency rules conservative and unambiguous; uncertain cases should escalate to a human or advise the caller to contact local emergency services where appropriate. Never claim emergency responders or technicians have been dispatched unless an actual authorized notification succeeded.

### Dispatch escalation

For qualified urgent leads, send a real-time SMS or webhook alert to the designated on-call technician. The proposed alert may include lead name, callback number, service address, urgency rating, concise issue summary, and a secure link to authorized call details. Include an audio recording or transcript only when recording/transcription is configured lawfully, consent and customer policy allow it, access is restricted, and retention is defined. Prefer a secure, authenticated link over attaching sensitive media to an SMS. Track delivery status and provide a fallback contact path; distinguish “alert submitted” from “technician acknowledged.”

### Acceptance and handoff

Run test calls covering routine leads, urgent scenarios, out-of-area requests, unclear intent, no-answer escalation, opt-out, provider failure, and after-hours routing. Confirm status persistence, alert delivery, response timing, and rollback. Provide the customer with operating instructions, support contact, known limitations, and a review date. Begin with a monitored pilot and expand only after results meet agreed criteria.

## 4. Pricing model and unit economics

Proposed initial pricing for validation:

- One-time setup: $1,500–$2,500, covering telephony configuration, prompt/knowledge setup, integration, and test calls.
- Monthly retainer: $750–$1,200 per month, proposed to include up to 300 voice minutes, Convex hosting, and ongoing prompt/knowledge updates.
- Overage: $0.25 per additional minute.

Define billable minutes, rounding, failed/short calls, taxes, carrier charges, recording/transcription, support hours, and renewal/cancellation terms in a written order form. Do not advertise “unlimited” service or treat the included 300-minute allowance as a provider guarantee.

### Cost and margin assumptions

A preliminary estimate for Twilio, ElevenLabs Flash, and Cerebras is approximately $0.03–$0.05 per minute, with a modeled gross margin of 80% or more. This is an unverified planning estimate: validate against current provider pricing and observed usage, including telephony charges, model and TTS consumption, retries, infrastructure, storage, support, payment fees, taxes, and any non-billable call time. Recalculate gross margin from actual revenue and fully allocated variable costs before presenting it as a fact.

### ROI framing

Use customer-specific call volume, answer rates, qualified-lead conversion, contribution margin, and recovered-job data. Illustrations such as an $8,000 AC installation or a $15,000 roof replacement can help explain the possible economics, but they are revenue examples, not guaranteed profit or proof that the service will recover a job. One recovered high-ticket job may cover a substantial portion of the annual service cost; show assumptions and avoid guaranteeing that a single job pays for a full year.

## 5. Pilot measurement and expansion

For each pilot, agree on a baseline and measurement window. Track eligible inbound events, pickup/response time, call completion, qualified leads, human escalation, opt-outs, missed/failed notifications, customer-reported outcomes, and provider cost per minute. Review call samples only under approved consent and access policies. Compare performance with the baseline and identify cases where the AI should have escalated sooner.

Expand from Tier 1 emergency home services only after demonstrating safe routing, useful qualification, reliable persistence, and customer value. Tier 2 medspas, cosmetic dental, and legal/injury intake require segment-specific scripts, consent/privacy review, and relevant compliance checks before launch.

## 6. Operating principles

- Make every audit observation timestamped, accurate, and reproducible.
- Demonstrate the product transparently; never create fake emergencies or claim fictitious lost revenue.
- Obtain consent and authorization for demo calls, automated texts, routing changes, recording, and transcript access as applicable.
- Keep dispatch boundaries explicit and provide human oversight for uncertain or high-risk cases.
- Treat response-time, latency, cost, and margin figures as measured claims with documented conditions.
- Minimize sensitive data collection, restrict access, and apply customer-approved retention and deletion practices.
