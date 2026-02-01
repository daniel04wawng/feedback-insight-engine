-- Mock feedback data for testing
-- Represents realistic multi-source feedback a PM might receive

INSERT INTO feedback (source, source_id, raw_text, theme, urgency, impact, evidence_quote, analyzed_at) VALUES
-- Performance issues
('slack', 'slack-001', 'Our API calls to the KV store are taking 500ms+ in production. This is killing our app performance. Users are complaining about slow page loads.', 'performance', 5, 4, 'API calls to the KV store are taking 500ms+ in production', datetime('now')),
('github', 'issue-234', 'Worker cold starts are adding 200ms latency. For our real-time trading app, this is a dealbreaker. We need predictable sub-50ms response times.', 'performance', 5, 3, 'Worker cold starts are adding 200ms latency', datetime('now')),
('discord', 'msg-445', 'Is anyone else seeing slow D1 queries? My simple SELECT is taking 100ms when it should be instant.', 'performance', 3, 3, 'simple SELECT is taking 100ms when it should be instant', datetime('now')),

-- Reliability issues  
('slack', 'slack-012', 'We had 3 outages this week due to Worker deployments failing silently. No error in dashboard, just 502s for our users. This is unacceptable for a production system.', 'reliability', 5, 5, 'Worker deployments failing silently. No error in dashboard, just 502s', datetime('now')),
('github', 'issue-567', 'Durable Objects sometimes lose state after hibernation. We have lost customer data twice now. Need urgent fix or we will have to migrate away.', 'reliability', 5, 4, 'Durable Objects sometimes lose state after hibernation', datetime('now')),
('discord', 'msg-889', 'Random 1015 errors on Workers that were working fine yesterday. No code changes on our end.', 'reliability', 4, 3, 'Random 1015 errors on Workers that were working fine', datetime('now')),

-- Developer Experience issues
('github', 'issue-890', 'The wrangler CLI error messages are cryptic. Got "Error: Something went wrong" with no stack trace or actionable info. Spent 2 hours debugging.', 'dx', 4, 4, 'wrangler CLI error messages are cryptic', datetime('now')),
('slack', 'slack-023', 'TypeScript types for Workers are incomplete. Env bindings are typed as any which defeats the purpose. Would love proper generic types.', 'dx', 3, 4, 'TypeScript types for Workers are incomplete. Env bindings are typed as any', datetime('now')),
('discord', 'msg-112', 'Local dev with wrangler dev doesnt match production behavior. My code works locally but fails when deployed. Hard to trust the dev environment.', 'dx', 4, 4, 'Local dev with wrangler dev doesnt match production behavior', datetime('now')),
('github', 'issue-901', 'No way to set breakpoints or step through Worker code. Console.log debugging in 2026 feels archaic. Please add proper debugging support.', 'dx', 3, 5, 'No way to set breakpoints or step through Worker code', datetime('now')),

-- Documentation issues
('discord', 'msg-223', 'The D1 docs dont explain how transactions work with Durable Objects. Had to read the source code to understand the interaction.', 'docs', 3, 3, 'D1 docs dont explain how transactions work with Durable Objects', datetime('now')),
('slack', 'slack-034', 'Workers AI documentation is scattered. Some info is in Workers docs, some in AI docs. Took me a day to piece together a working example.', 'docs', 3, 4, 'Workers AI documentation is scattered across multiple places', datetime('now')),
('github', 'issue-345', 'Migration guide from Pages to Workers is incomplete. Missing info about environment variables and build configuration differences.', 'docs', 2, 3, 'Migration guide from Pages to Workers is incomplete', datetime('now')),

-- Pricing concerns
('slack', 'slack-045', 'Durable Objects pricing is unpredictable. Our bill jumped 10x last month because of websocket connections we didnt realize were being charged per-message.', 'pricing', 4, 3, 'Durable Objects pricing is unpredictable. Bill jumped 10x', datetime('now')),
('discord', 'msg-334', 'The free tier limits make it hard to prototype. 100k requests/day sounds like a lot but its gone in minutes during load testing.', 'pricing', 2, 4, 'free tier limits make it hard to prototype', datetime('now')),

-- Other
('github', 'issue-456', 'Would love to see GPU support for Workers. We want to run small ML models at the edge but Workers AI model selection is limited.', 'other', 2, 3, 'Would love to see GPU support for Workers', datetime('now'));
