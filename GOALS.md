# Product Vision, Goals, and Strategic Context

## Primary objective

Build and submit Speed to Lead Voice to the Twilio Voice AI Hackathon, with a stated $30,000 prize pool and submission deadline of January 25, 2027. The target track is Voice AI Agent. Treat the hackathon as a forcing function to deliver a reliable, measurable, compelling live demonstration—not as justification to overstate product readiness or performance.

## Target market and go-to-market

### Initial niche

High-ticket local home-service contractors in Tampa Bay, especially roofing, plumbing, HVAC, emergency water remediation, and medspas. Initial geographic focus is the 813 and 727 area codes.

### Customer problem and value proposition

Technicians and owners are often on job sites and unable to answer every inbound lead. Missed calls can mean lost revenue, especially when the request is urgent and customers contact the next provider. Speed to lead is the core value proposition: respond to a prospect quickly, qualify the need, capture useful details, and help the business follow up without requiring a technician to stop work to answer immediately.

Go-to-market learning should come from conversations and field tests with local Tampa Bay operators. Validate the workflow, consent expectations, dispatch boundaries, business-specific qualification questions, and willingness to pay before expanding beyond the initial niche.

## The visceral demo loop

1. A prospect scans a physical or digital QR code, or texts a designated keyword.
2. An inbound Twilio SMS webhook receives the message and initiates an outbound phone call to the prospect, targeting under two seconds from receipt to ringing.
3. Twilio ConversationRelay connects the call to a low-latency language-model experience, with Cerebras LLaMA 3.1 70B as the intended model, and expressive ElevenLabs Flash speech generation.
4. An AI front-desk receptionist responds naturally, identifies whether the request is an emergency or a routine lead, asks focused qualification questions, and captures the relevant details.
5. The call and lead status are persisted in Convex so the business can inspect what happened and follow up.

The end-to-end loop is the product demonstration: fast acknowledgement, useful voice interaction, responsible classification, and visible lead capture. Keep a human handoff path for uncertain, urgent, or out-of-policy situations. Do not claim a dispatch or other real-world action occurred unless an authorized integration confirms it.

## Performance metrics and success criteria

- Conversational round-trip latency: target under 500 ms, measured from the relevant user utterance/event to the assistant's first audible response. Define measurement points consistently and report observed percentiles rather than relying on provider marketing claims.
- SMS-to-ringing time: target under two seconds from Twilio webhook receipt to outbound call ringing, measured over repeated trials and with failures reported.
- Emergency classification: robustly distinguish emergency, potentially urgent, and routine requests; evaluate with representative scenarios, ambiguity, adversarial inputs, and provider failures. Provide safe escalation and human review rather than relying on an unchecked model decision.
- Lead persistence: reliably record call identity, lifecycle/status, qualification outcomes, and timestamps in Convex, including duplicate webhook handling and status updates.
- Operator visibility: provide a clean status dashboard or equivalent Convex-backed view of leads and calls, with privacy-conscious access and useful follow-up status.
- Demo reliability: repeatable QR/keyword-to-call flow, stable WebSocket connection, clear failure handling, and a concise demonstration that can be run live and recorded.

These are targets, not guarantees. Benchmark in the actual deployed environment and document test conditions, sample size, and failure rates.

## Roadmap and hackathon milestones

### Phase 1: Core pipeline and persistent WebSockets (current)

Complete and harden the end-to-end inbound SMS, immediate outbound call, Twilio ConversationRelay, and voice-agent path. Deploy on persistent WebSocket-capable hosting, validate the live flow, instrument latency, and handle retries and provider errors. The current repository scaffold is not yet equivalent to a fully integrated production pipeline; verify code and tests before marking work complete.

### Phase 2: Convex schema and mutation persistence

Connect the call lifecycle to Convex mutations and queries. Persist inbound lead identity and call outcomes, process call status callbacks idempotently, track qualification and emergency classification, and make the data accessible to an authorized operator-facing status view. Add tests for schema behavior, state transitions, retries, and duplicate events.

### Phase 3: Exa enrichment and business context

Explore Exa-based enrichment and business-profile preparation from phone numbers or business cards. Treat enrichment as optional, verify sources and confidence, and require appropriate consent and privacy controls. Keep unverified scraped data out of high-impact dispatch decisions; provide a way for operators to correct business profile information.

### Phase 4: Local field testing and submission

Run field tests with local Tampa Bay operators and realistic lead scenarios. Incorporate operator feedback, measure the defined success criteria, record a clear demo video, and prepare the Voice AI Agent hackathon submission before the January 25, 2027 deadline. Confirm current submission requirements and deadline from the official hackathon materials before final submission.

## Strategic principles

- Reliability and useful speed matter more than feature count.
- Optimize for real contractor workflows and measurable lead recovery.
- Be transparent about latency, model confidence, and integration limits.
- Protect prospect and business data; minimize collection and retention.
- Keep emergency handling conservative, testable, and human-overseen.
- Maintain a repeatable demo while building toward a service operators can trust.