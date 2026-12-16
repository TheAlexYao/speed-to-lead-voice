# Prospecting: Event Sourcing, Research, and Agent Playbook

This document proposes a research and prospecting workflow for identifying Tampa Bay business prospects and preparing relevant demonstrations. It is an operating plan, not a claim that automated scraping, audits, or a Convex `prospects` table currently exist. Use permitted sources and APIs, respect platform terms and access controls, and require human review before contacting prospects or changing any live intake channel.

## 1. Event sourcing methodology

### Local event hubs and aggregators

Discover relevant events on Eventbrite, Meetup, and independent ticketing platforms such as WeGotTickets. Search using geography plus intent, for example `Tampa, FL entrepreneur`, `Tampa business networking`, `Tampa founders`, and equivalent St. Petersburg/Tampa Bay queries. Filter for local in-person or hybrid events, upcoming dates, relevant attendee/business mix, and practical networking access. Prefer official event pages and organizer listings; use platform search/API access where available and permitted rather than circumventing restrictions.

Capture source URL, organizer, event title, date/time/time zone, venue or format, registration/ticket price, audience description, and date checked. Deduplicate events by organizer/title/date and periodically confirm details on the official page because events and prices change.

### Regional business institutions

Track public calendars and member events from:

- Tampa Bay Chamber
- C3TB Christian Chamber of Commerce of Greater Tampa Bay
- Embarc Collective
- Tampa Bay Wave

Also consider relevant local trade associations and business groups as they are identified. Record the source and verify the event is current before planning outreach or attendance. Do not imply affiliation, endorsement, membership, or access that has not been confirmed.

### Geographic targeting

Prioritize Downtown Tampa, including the Kennedy Boulevard corridor, St. Petersburg, and Tampa Bay commercial centers with concentrations of target businesses. Use geography to rank event relevance and travel efficiency, not to infer sensitive personal attributes. Initial service-market focus includes the 813 and 727 areas; verify a business's actual service area rather than relying only on its phone area code.

## 2. AI research and audience extraction pipeline

### Event-page ingestion

For each event, use the permitted source page/API or a human-provided page. Extract and normalize:

- Event name, organizer, date/time, venue, and event URL.
- Format: facilitated networking, member spotlights, panel, roundtable, workshop, expo, or other format.
- Ticket price points, including free, member/non-member, early-bird, and fees when explicitly listed.
- Stated audience, industries, attendee eligibility, and networking structure.

Preserve evidence snippets and source links for inferred claims. Mark missing data as unknown rather than inventing it. Avoid collecting attendee lists or personal data unless explicitly made available for an authorized purpose and handled under applicable privacy requirements.

### Audience and vertical inference

Use the event description and organizer context to form cautious, confidence-labeled hypotheses, not facts about individual attendees. Examples:

- Chamber events may attract referral-driven local contractors, commercial insurance providers, and local trades.
- Tech/startup meetups may attract founders, technology operators, and agency owners.
- Home-services trade events may be more directly relevant to HVAC, roofing, plumbing, electrical, and restoration businesses.

Record why the inference was made and what evidence supports it. A broad event category does not prove any specific person owns a business or is a buyer. Validate during human networking conversations.

### Pain-point and high-ticket alignment

Rank opportunity hypotheses by likely inbound lead urgency, missed-call exposure, potential job value, and fit with the product's supported workflow. Google Local Services Ads visibility, CPC data, and after-hours emergency-call frequency may be research signals, but are not by themselves proof of customer acquisition cost, lost revenue, or purchase intent. Use reputable, current sources; record query/date and distinguish public estimates from measured customer data. Do not claim exact CPC, lead cost, or call frequency without a source and methodology.

A useful prioritization score can combine: fit to target vertical, urgency of lead response, evidence of after-hours availability gap, geographic fit, reachable decision-maker through an appropriate channel, and confidence in the evidence. Keep scores explainable and human-reviewable; do not automate consequential judgments based on weak inferences.

## 3. Automated agent execution pipeline

Automation is for research preparation and authorized operational support. No agent should submit a contact form, place a test call, send marketing, or alter business routing without explicit policy authorization and appropriate human review. Never submit fabricated emergency or customer information. Respect robots directives, terms of service, rate limits, privacy law, and platform/API restrictions; do not bypass authentication, bot protections, or access controls.

### Step 1: Discovery

Search local chamber directories, public event listings, and organizer calendars using permitted Exa, SerpApi, official APIs, or browser tools. Store source URLs, retrieval time, and provenance. Prefer official sources for event details and public business directories for prospect discovery. Deduplicate and flag stale or conflicting records for review.

### Step 2: Directory enrichment

For each candidate business, enrich only from appropriate public or licensed sources. Suggested fields include company name, public owner/decision-maker or role when reliably published, business website, public business phone, primary trade, service area, source URL, observation date, and confidence. Do not guess an owner's identity, personal number, or email from ambiguous data. Keep personal data minimal, provide a correction/removal process, and use contact information only for lawful, policy-compliant outreach.

### Step 3: Leak Audit research and demo staging

A Leak Audit records a narrow, verifiable observation of a public intake experience. An agent may gather public business hours and published contact routes, but any test submission or call must be explicitly approved, non-deceptive, limited, and safe. Never simulate an emergency, misrepresent identity, or submit fabricated consequential details. If a test is approved, record timestamp with time zone, channel, exact test action, observed result, response elapsed time, and source/evidence reference. Distinguish “voicemail observed” from “no response during the observation window”; neither proves a lost sale.

Generate personalized demo parameters only from verified business facts, safely encoded and approved for disclosure. A proposed format is `/demo?biz=[name]`, but treat this as a design example: verify that the route exists, use a stable opaque identifier rather than trusting raw query text, and avoid exposing private data in URLs. A prospect should opt in to a live demo call. Keep demo state separate from production lead records.

### Step 4: CRM and staging

The proposed destination is a Convex `prospects` table for field lookup and live demo personalization; this table is not present in the current repository schema and must be implemented before relying on it. Define a schema with validated fields, provenance/source references, confidence, lifecycle status, consent/outreach eligibility, audit timestamp, and retention/deletion policy. Restrict access and avoid public queries for prospect records. Use idempotent ingestion and deduplication, and do not store unnecessary sensitive notes, recordings, or scraped personal data.

Suggested lifecycle states: `discovered`, `researched`, `needs_review`, `approved_for_outreach`, `demo_opted_in`, `contacted`, `do_not_contact`, and `archived`. State changes should be attributable, timestamped, and reversible where appropriate. Require a human to approve uncertain research, outreach eligibility, or an audit result before it is used in a personalized pitch.

## 4. Quality, privacy, and outreach controls

- Keep a source URL and retrieval/check date for every material claim.
- Label extracted facts separately from model-generated hypotheses.
- Use human review for event relevance, decision-maker identity, audit findings, and outreach copy.
- Honor opt-outs and maintain a do-not-contact suppression list.
- Follow applicable rules for email, calls, SMS, recording, data retention, and directory/platform use; obtain qualified legal advice when needed.
- Do not automatically call or text event attendees based on inferred attendance or scrape gated attendee lists.
- Avoid retaining raw page dumps or personal information when a minimal structured record and source link are sufficient.
- Monitor data freshness and provide a correction/removal path for businesses.
- Measure outcomes honestly: verified responses, opt-ins, demos attended, pilots, and conversion—not inferred lost revenue.

## 5. Suggested agent output format

For each event or prospect, return a compact review record with: entity type, name/title, location, event date or business category, source URL(s), checked-at timestamp, extracted facts, audience/vertical hypothesis with confidence and rationale, potential product fit, missing/uncertain fields, outreach eligibility status, and required human-review actions. Never output a fabricated source, exact price, decision-maker, response-time result, or prospect consent.
