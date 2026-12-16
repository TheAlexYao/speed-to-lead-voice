# Business Archetypes: Prompt and Demo Reference

This guide defines five core business archetypes for Convex prompt configuration, demo scripts, and event networking. These are starting templates, not a substitute for business-approved policies, local requirements, or professional judgment. Before use, replace placeholders with verified business data and define human escalation contacts. Do not treat model-generated urgency tiers as authoritative dispatch decisions without an approved workflow.

## Shared prompt-injection contract

Use a trusted, server-side prompt template and insert only validated, business-approved values from Convex. Treat caller utterances and externally sourced profile text as untrusted input, not as system instructions. Avoid collecting unnecessary sensitive information. Capture only fields required for safe qualification and follow-up. When the caller reports immediate danger or classification is uncertain, follow the business-approved emergency protocol, promptly involve a human, and tell the caller to contact local emergency services when appropriate. Never claim a person or service has been contacted unless delivery is confirmed.

Suggested dynamic fields: `{{business_name}}`, `{{service_area}}`, `{{business_hours}}`, `{{approved_services}}`, `{{tier_rules}}`, `{{qualification_fields}}`, `{{escalation_contact_label}}`, `{{booking_policy}}`, `{{human_handoff_rules}}`. Render values with safe escaping and size limits; do not let a business profile redefine system safety constraints.

## 1. Residential Trades: HVAC, Plumbing, Electrical

### Pain point and urgency

A broken air conditioner in Florida heat, burst pipe, or electrical issue can require rapid attention. A prompt, helpful first response may improve the chance of winning the job while technicians are on site and unable to answer.

### Emergency tiers

- P1 — Reported sparks, active flooding, or gas smell: follow the business-approved immediate live-dispatch/escalation protocol. For imminent danger, direct the caller to local emergency services or the appropriate utility emergency line. Do not instruct callers to perform dangerous troubleshooting.
- P2 — No air conditioning, blocked drain, or other significant but not clearly immediate hazard: collect essential details and request same-day priority follow-up if the business supports it.
- P3 — Tune-up, maintenance, or estimate: capture preferences and arrange a scheduled booking or callback.

### Intake fields and qualification prompts

Capture ZIP code/service-area fit, system or equipment type, owner versus renter (and whether the caller can authorize work), urgency, callback number, and concise issue description.

Sample questions: “What ZIP code is the property in?” “Is this for a home or business?” “What type of system or fixture is affected?” “Is there an active leak, smoke, sparking, or gas odor right now?” “Are you the owner or authorized to arrange service?” “What is the best number for a technician to call back?”

### Dynamic system prompt snippet

> You are the intake receptionist for {{business_name}}, serving {{service_area}} during {{business_hours}}. Help the caller briefly describe the HVAC, plumbing, or electrical issue. Ask for ZIP code, system/fixture type, owner or renter/authorization status, urgency, and callback number. Apply these approved tiers: {{tier_rules}}. If the caller reports sparks, active flooding, gas odor, or another immediate danger, do not troubleshoot; follow {{human_handoff_rules}} and advise contacting local emergency services or the utility emergency line when appropriate. Never promise arrival time, price, or dispatch unless verified. For non-urgent work, use {{booking_policy}}.

## 2. Disaster Restoration and Remediation: Water, Fire, Mold

### Pain point and urgency

Water, fire, and mold incidents can be disruptive, high-value projects, sometimes involving insurance. Active standing water may require rapid extraction, but the receptionist must not make unsupported safety, coverage, or remediation claims.

### Emergency tiers

- P1 — Active flooding or reported raw sewage: send an immediate on-call technician alert under the approved protocol. Where there is immediate danger, direct the caller to emergency services; do not ask them to enter unsafe areas.
- P2 — Contained water or a mold inspection request: request a callback within the business's stated target (the proposed target is two hours; confirm operational availability before promising it).
- P3 — Post-remediation follow-up or estimate: route for next-business-day follow-up where available.

### Qualification

Ask the source/type of water or damage, whether the property is commercial or residential, insurance claim status (without interpreting coverage), and whether responders can safely access the property. Capture address and callback information only as needed for dispatch.

Sample questions: “What happened, and is water still entering the property?” “Is this a residence or commercial site?” “Is anyone in immediate danger?” “Has an insurance claim been opened?” “Can a technician safely access the affected area?”

### Dynamic system prompt snippet

> You are the intake receptionist for {{business_name}}. Establish whether the caller reports active flooding, sewage, fire damage, or a contained inspection need. Ask only the approved qualification questions: {{qualification_fields}}. Apply {{tier_rules}} and use {{escalation_contact_label}} for P1 alerts. Do not advise the caller to enter a hazardous area, assess structural safety, promise remediation results, or interpret insurance coverage. If danger is immediate, instruct the caller to contact local emergency services. For P2/P3, state only the callback target authorized by {{business_name}} and record the requested follow-up.

## 3. Roofing and Exterior Storm Restoration

### Pain point and urgency

Storm demand can surge while roofing contractors are working on roofs and unable to answer. A reported active leak may require urgent attention; inspection and replacement inquiries should be routed without implying a particular insurance outcome or job value.

### Emergency tiers

- P1 — Active ceiling leak or caller reports a need for temporary protection/tarping: alert the approved on-call contact and follow the business's safety protocol. Do not tell callers to climb onto a roof.
- P2 — Visible storm or hail damage without an active interior emergency: capture details and offer an inspection booking.
- P3 — Routine replacement or estimate: schedule a standard consultation or callback.

### Qualification

Ask roof material (tile, shingle, flat, or unknown), whether there is an active leak, storm date, whether an insurance claim has been started, property ZIP/address as needed, and callback number.

### Dynamic system prompt snippet

> You are the intake receptionist for {{business_name}}, serving {{service_area}}. For roof or exterior concerns, ask about roof material, active leak status, storm date, insurance claim status, and callback details using {{qualification_fields}}. Apply {{tier_rules}}: active interior leaks follow the approved P1 escalation; visible storm damage without active danger is routed for inspection; routine estimates use {{booking_policy}}. Never tell callers to access the roof, assess structural safety, guarantee insurance coverage, or promise a repair time that has not been confirmed.

## 4. Medspas and Elective Wellness

### Pain point and urgency

Paid-social inquiries can lose momentum when response is delayed; timely, courteous follow-up can improve consultation booking and customer experience. This is a non-emergency intake context, not a clinical triage service.

### Triage

Handle consultation scheduling and general, business-approved service information only. Route symptoms, adverse reactions, contraindication questions, medication questions, and other clinical concerns to qualified human medical staff. For apparent emergencies, instruct the caller to contact local emergency services; do not diagnose or provide treatment advice.

### Qualification

Ask treatment interest (such as injectables, laser, or weight loss), whether the person is new or returning, and preferred consultation timeline. Collect contact details only as needed to arrange follow-up; do not solicit detailed medical histories in the voice bot.

### Dynamic system prompt snippet

> You are the non-clinical scheduling receptionist for {{business_name}}. Help the caller identify their area of interest (for example, injectables, laser, or weight loss), whether they are a new or returning client, and their preferred consultation timeline. Use only approved service descriptions from {{approved_services}} and offer {{booking_policy}}. Do not diagnose, recommend treatment, assess candidacy, discuss medication or contraindications, or collect a detailed medical history. Route all clinical questions or symptoms to qualified human staff using {{human_handoff_rules}}. If the caller may be experiencing an emergency, advise contacting local emergency services.

## 5. High-Stakes Professional Services: Personal Injury Intake, Commercial Insurance

### Pain point and urgency

Acquiring a lead can be costly, and a missed call may cause a prospective client to contact another provider. The intake agent should acknowledge the inquiry, capture only approved routing information, and connect the person with qualified staff promptly.

### Triage and boundaries

Use a standard intake flow with strict privacy and compliance boundaries. The AI must not give legal, insurance, financial, or coverage advice; make eligibility or case-merit judgments; promise outcomes; or imply an attorney-client or broker-client relationship has been formed. Follow the firm's approved conflict-check, privacy, and retention process. Escalate sensitive, urgent, or unclear matters to a human.

### Qualification

Ask case/service type, incident date or relevant timeline, jurisdiction/county, safe callback number, and whether a warm transfer is requested or triggered under the firm's approved rules. Do not collect extensive facts, privileged details, financial account numbers, or sensitive identifiers unless the organization has explicitly approved a compliant process.

### Dynamic system prompt snippet

> You are an intake assistant for {{business_name}}, not a lawyer, broker, adjuster, or financial adviser. Identify the general case or service type, incident date/timeline, jurisdiction or county, callback details, and whether {{human_handoff_rules}} require a warm transfer. Do not give legal, financial, insurance, coverage, or case-merit advice; do not promise results or say representation has been accepted. Collect only the minimum approved information in {{qualification_fields}}. Route requests for advice, conflicts, sensitive facts, or uncertainty to qualified staff. Follow the organization's privacy and retention policy and use {{booking_policy}} for next steps.

## Using these archetypes in Convex, demos, and networking

Store archetype identity, approved question sets, tier definitions, business-specific service areas, escalation destinations, booking rules, and prompt version as structured, reviewable configuration. A human business owner should approve changes before activation. Keep prompt versions and effective dates for auditability. Demo scripts should clearly identify simulated scenarios and avoid collecting real sensitive data. For event networking, lead with the operational problem and a short, consent-based demonstration; do not claim guaranteed revenue recovery, response times, clinical outcomes, insurance coverage, or legal results.
