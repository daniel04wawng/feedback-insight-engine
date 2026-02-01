-- Extended mock feedback dataset (30 items)
-- Realistic multi-source feedback with varied phrasing and noise

DELETE FROM feedback;

INSERT INTO feedback (source, raw_text, theme, urgency, impact, evidence_quote, analyzed_at) VALUES
-- Reliability / Blocking (P0)
('slack', 'Production workers returning 502 for the last 45 minutes. Our checkout flow is completely down. Need urgent help.', 'reliability', 5, 5, 'Production workers returning 502 for the last 45 minutes', datetime('now')),
('email', 'We lost 3 days of analytics data. D1 backup restore returned empty tables. This is a serious incident for us.', 'reliability', 5, 4, 'D1 backup restore returned empty tables', datetime('now')),
('slack', 'We had 3 outages this week due to Worker deployments failing silently. No error in dashboard, just 502s for our users.', 'reliability', 5, 5, 'Worker deployments failing silently. No error in dashboard', datetime('now')),
('github', 'Durable Objects sometimes lose state after hibernation. We have lost customer data twice now.', 'reliability', 5, 4, 'Durable Objects sometimes lose state after hibernation', datetime('now')),
('slack', 'Durable Objects alarm() stopped firing after we hit some limit. No warning, just silent failures.', 'reliability', 4, 3, 'alarm() stopped firing after we hit some limit', datetime('now')),
('email', 'Scheduled cron trigger didnt run for 6 hours yesterday. No errors in logs. How do we trust this for production jobs?', 'reliability', 4, 3, 'cron trigger didnt run for 6 hours', datetime('now')),
('slack', 'Our D1 writes are failing silently. No error thrown, but data isnt persisted. Took us days to notice.', 'reliability', 5, 4, 'D1 writes are failing silently', datetime('now')),
('discord', 'Random 1015 errors on Workers that were working fine yesterday. No code changes on our end.', 'reliability', 4, 3, 'Random 1015 errors on Workers', datetime('now')),

-- Performance
('github', 'D1 queries timing out randomly after latest wrangler update. Was working fine yesterday. Blocking our release.', 'performance', 5, 3, 'D1 queries timing out randomly after latest wrangler update', datetime('now')),
('slack', 'Our API calls to the KV store are taking 500ms+ in production. This is killing our app performance.', 'performance', 4, 4, 'KV store taking 500ms+ in production', datetime('now')),
('github', 'Worker cold starts are adding 200ms latency. For our real-time trading app, this is a dealbreaker.', 'performance', 5, 3, 'Worker cold starts are adding 200ms latency', datetime('now')),
('discord', 'Is anyone else seeing slow D1 queries? My simple SELECT is taking 100ms when it should be instant.', 'performance', 3, 3, 'simple SELECT taking 100ms', datetime('now')),
('discord', 'dashboard takes forever to load the workers list. been like this for weeks', 'performance', 2, 4, 'dashboard takes forever to load', datetime('now')),
('github', 'KV reads returning stale data even with cacheTtl=0. Users see outdated info for 30+ seconds.', 'performance', 3, 4, 'KV reads returning stale data', datetime('now')),

-- Developer Experience (DX)
('github', 'The wrangler CLI error messages are cryptic. Got "Error: Something went wrong" with no stack trace.', 'dx', 4, 4, 'wrangler CLI error messages are cryptic', datetime('now')),
('slack', 'TypeScript types for Workers are incomplete. Env bindings are typed as any which defeats the purpose.', 'dx', 3, 4, 'Env bindings are typed as any', datetime('now')),
('discord', 'Local dev with wrangler dev doesnt match production behavior. Code works locally but fails when deployed.', 'dx', 4, 4, 'wrangler dev doesnt match production behavior', datetime('now')),
('github', 'No way to set breakpoints or step through Worker code. Console.log debugging in 2026 feels archaic.', 'dx', 3, 5, 'No way to set breakpoints or step through Worker code', datetime('now')),
('slack', 'wrangler deploy just hangs with no output. tried --verbose, still nothing.', 'dx', 4, 3, 'wrangler deploy just hangs with no output', datetime('now')),
('discord', 'why does wrangler dev work but wrangler deploy fails with unexpected token? same code', 'dx', 3, 3, 'wrangler dev works but deploy fails', datetime('now')),
('github', 'Error messages just say internal error. No request ID, no details. Impossible to debug.', 'dx', 4, 4, 'Error messages just say internal error', datetime('now')),
('github', 'Pages build randomly fails with OOM. Same repo builds fine 4/5 times. Very frustrating CI experience.', 'dx', 3, 3, 'Pages build randomly fails with OOM', datetime('now')),

-- Documentation
('discord', 'The D1 docs dont explain how transactions work with Durable Objects. Had to read source code.', 'docs', 3, 3, 'D1 docs dont explain transactions with Durable Objects', datetime('now')),
('slack', 'Workers AI documentation is scattered. Some info in Workers docs, some in AI docs. Took a day to piece together.', 'docs', 3, 4, 'Workers AI documentation is scattered', datetime('now')),
('github', 'Migration guide from Pages to Workers is incomplete. Missing env variables and build config differences.', 'docs', 2, 3, 'Migration guide from Pages to Workers incomplete', datetime('now')),
('github', 'wrangler.toml vs wrangler.jsonc - docs use both interchangeably. which one should I use?', 'docs', 2, 4, 'docs use toml and jsonc interchangeably', datetime('now')),
('github', 'Docs say Workers AI supports llama-3 but the model returns not found. Which models actually work?', 'docs', 3, 3, 'Docs say llama-3 supported but returns not found', datetime('now')),

-- Pricing
('slack', 'Durable Objects pricing is unpredictable. Our bill jumped 10x last month because of websocket connections.', 'pricing', 4, 3, 'Durable Objects bill jumped 10x', datetime('now')),
('discord', 'The free tier limits make it hard to prototype. 100k requests/day gone in minutes during load testing.', 'pricing', 2, 4, 'free tier limits make it hard to prototype', datetime('now')),
('email', 'Trial ending but we cant add payment method. Button does nothing. Will we lose our workers?', 'pricing', 4, 2, 'cant add payment method, button does nothing', datetime('now'));
