/**
 * Feedback Insight Engine
 * A lightweight PM tool that aggregates and analyzes customer feedback.
 *
 * Routes:
 *   POST /api/feedback     - Ingest a feedback item
 *   GET  /api/feedback     - List all feedback items
 *   GET  /api/insights     - Get aggregated theme rankings
 *   GET  /                 - Dashboard UI
 */

// =============================================================================
// TYPES
// =============================================================================

interface Env {
	DB: D1Database;
	AI: Ai;
}

interface FeedbackItem {
	id: number;
	source: string;
	source_id: string | null;
	raw_text: string;
	created_at: string;
	theme: string | null;
	urgency: number | null;
	impact: number | null;
	evidence_quote: string | null;
	analyzed_at: string | null;
}

interface ThemeInsight {
	theme: string;
	count: number;
	avg_urgency: number;
	avg_impact: number;
	priority_score: number;
	relevance: number;
	evidence_quotes: string[];
}

interface AIClassification {
	theme: string;
	urgency: number;
	impact: number;
	evidence_quote: string;
}

// =============================================================================
// FOCUS METRIC WEIGHTS (Quarterly goal alignment)
// =============================================================================

type FocusMetric = 'reliability' | 'dx' | 'revenue';

// Scoring formula: score = freq*W_f + urgency*W_u + impact*W_i + relevance*W_r
const FOCUS_WEIGHTS: Record<FocusMetric, { freq: number; urgency: number; impact: number; relevance: number; label: string }> = {
	reliability: { freq: 2, urgency: 3, impact: 3, relevance: 3, label: 'Reliability + Churn' },
	dx:          { freq: 2, urgency: 2, impact: 2, relevance: 4, label: 'Developer Experience' },
	revenue:     { freq: 2, urgency: 2, impact: 4, relevance: 2, label: 'Revenue / Billing' }
};

// Theme relevance to each focus area (1-5 scale, deterministic mapping)
// This replaces the need for an AI-generated relevance field
const THEME_RELEVANCE: Record<FocusMetric, Record<string, number>> = {
	reliability: {
		reliability: 5, performance: 4, dx: 2, pricing: 2, docs: 2, other: 1
	},
	dx: {
		dx: 5, docs: 4, performance: 3, reliability: 2, pricing: 2, other: 1
	},
	revenue: {
		pricing: 5, reliability: 3, performance: 3, dx: 2, docs: 2, other: 1
	}
};

const DEFAULT_FOCUS: FocusMetric = 'reliability';

interface ActiveWeights {
	freq: number;
	urgency: number;
	impact: number;
	relevance: number;
	label: string;
}

function getFocusFromUrl(url: URL): FocusMetric {
	const focus = url.searchParams.get('focus');
	return (focus && focus in FOCUS_WEIGHTS) ? focus as FocusMetric : DEFAULT_FOCUS;
}

// Parse custom weights from URL, falling back to defaults for the selected focus
function getWeightsFromUrl(url: URL, focus: FocusMetric): ActiveWeights {
	const defaults = FOCUS_WEIGHTS[focus];
	return {
		freq: parseFloat(url.searchParams.get('w_freq') || '') || defaults.freq,
		urgency: parseFloat(url.searchParams.get('w_urg') || '') || defaults.urgency,
		impact: parseFloat(url.searchParams.get('w_imp') || '') || defaults.impact,
		relevance: parseFloat(url.searchParams.get('w_rel') || '') || defaults.relevance,
		label: defaults.label
	};
}

function getThemeRelevance(theme: string, focus: FocusMetric): number {
	return THEME_RELEVANCE[focus][theme] ?? 1;
}

// =============================================================================
// HARDCODED RUBRIC (Auditable LLM prompt)
// =============================================================================

const CLASSIFICATION_PROMPT = `You are a product feedback classifier. Analyze the feedback and return ONLY valid JSON.

THEME must be exactly one of: "performance", "reliability", "dx", "pricing", "docs", "other"
- performance: speed, latency, slow responses
- reliability: errors, crashes, downtime, failures
- dx: developer experience, API design, tooling, SDK issues
- pricing: cost, billing, plan limits
- docs: documentation, examples, tutorials
- other: anything else

URGENCY (1-5): How blocking is this for the user?
- 5 = completely blocked, cannot proceed
- 3 = significant friction but workaround exists
- 1 = minor annoyance

IMPACT (1-5): How many users likely affected?
- 5 = affects most/all users
- 3 = affects a segment
- 1 = edge case

EVIDENCE_QUOTE: Extract the most compelling 1-sentence quote from the feedback.

Feedback to analyze:
"""
{TEXT}
"""

Respond with ONLY this JSON structure, no other text:
{"theme":"<theme>","urgency":<1-5>,"impact":<1-5>,"evidence_quote":"<quote>"}`;

// =============================================================================
// ROUTE HANDLERS
// =============================================================================

/**
 * POST /api/feedback - Ingest a new feedback item
 * Stores raw feedback, then triggers AI analysis
 */
async function handlePostFeedback(request: Request, env: Env): Promise<Response> {
	try {
		const body = await request.json() as { source: string; text: string; source_id?: string };

		if (!body.source || !body.text) {
			return Response.json({ error: 'Missing required fields: source, text' }, { status: 400 });
		}

		// Step 1: Insert raw feedback
		const insertResult = await env.DB.prepare(
			'INSERT INTO feedback (source, source_id, raw_text) VALUES (?, ?, ?) RETURNING id'
		).bind(body.source, body.source_id || null, body.text).first<{ id: number }>();

		if (!insertResult) {
			return Response.json({ error: 'Failed to insert feedback' }, { status: 500 });
		}

		// Step 2: Run AI classification
		const classification = await classifyFeedback(body.text, env);

		// Step 3: Update with enriched fields
		await env.DB.prepare(
			`UPDATE feedback 
			 SET theme = ?, urgency = ?, impact = ?, evidence_quote = ?, analyzed_at = datetime('now')
			 WHERE id = ?`
		).bind(
			classification.theme,
			classification.urgency,
			classification.impact,
			classification.evidence_quote,
			insertResult.id
		).run();

		return Response.json({
			success: true,
			id: insertResult.id,
			classification
		}, { status: 201 });

	} catch (error) {
		console.error('POST /api/feedback error:', error);
		return Response.json({ error: 'Internal server error' }, { status: 500 });
	}
}

/**
 * GET /api/feedback - List all feedback items with their classifications
 */
async function handleGetFeedback(env: Env): Promise<Response> {
	const result = await env.DB.prepare(
		'SELECT * FROM feedback ORDER BY created_at DESC'
	).all<FeedbackItem>();

	return Response.json({
		count: result.results.length,
		items: result.results
	});
}

/**
 * GET /api/insights - Compute aggregated theme rankings (deterministic SQL)
 * This is the core "compute-on-read" aggregation - no LLM involved
 * Supports ?focus= param to adjust ranking weights by quarterly goal
 * 
 * Score formula: freq*W_f + urgency*W_u + impact*W_i + relevance*W_r
 * - freq, urgency, impact come from DB aggregation
 * - relevance is computed deterministically from theme→focus mapping
 */
async function handleGetInsights(env: Env, url: URL): Promise<Response> {
	const focus = getFocusFromUrl(url);
	const weights = getWeightsFromUrl(url, focus);

	// Deterministic aggregation (score computed in JS to include theme relevance)
	const aggregation = await env.DB.prepare(`
		SELECT 
			theme,
			COUNT(*) as count,
			ROUND(AVG(urgency), 2) as avg_urgency,
			ROUND(AVG(impact), 2) as avg_impact
		FROM feedback
		WHERE theme IS NOT NULL
		GROUP BY theme
	`).all<{ theme: string; count: number; avg_urgency: number; avg_impact: number }>();

	// Compute weighted score and fetch evidence for each theme
	const insights: ThemeInsight[] = [];

	for (const row of aggregation.results) {
		const relevance = getThemeRelevance(row.theme, focus);
		const priority_score = Math.round((
			row.count * weights.freq +
			row.avg_urgency * weights.urgency +
			row.avg_impact * weights.impact +
			relevance * weights.relevance
		) * 10) / 10;

		const quotes = await env.DB.prepare(`
			SELECT evidence_quote FROM feedback 
			WHERE theme = ? AND evidence_quote IS NOT NULL
			ORDER BY (urgency + impact) DESC
			LIMIT 3
		`).bind(row.theme).all<{ evidence_quote: string }>();

		insights.push({
			theme: row.theme,
			count: row.count,
			avg_urgency: row.avg_urgency,
			avg_impact: row.avg_impact,
			priority_score,
			relevance,
			evidence_quotes: quotes.results.map(q => q.evidence_quote)
		});
	}

	// Sort by priority score descending
	insights.sort((a, b) => b.priority_score - a.priority_score);

	return Response.json({
		generated_at: new Date().toISOString(),
		focus,
		focus_label: weights.label,
		weights,
		total_feedback: aggregation.results.reduce((sum, r) => sum + r.count, 0),
		themes: insights
	});
}

/**
 * GET / - Dashboard HTML (server-rendered)
 * Supports ?focus= param to adjust ranking weights by quarterly goal
 * 
 * Score formula: freq*W_f + urgency*W_u + impact*W_i + relevance*W_r
 */
async function handleDashboard(env: Env, url: URL): Promise<Response> {
	const focus = getFocusFromUrl(url);
	const weights = getWeightsFromUrl(url, focus);
	const defaults = FOCUS_WEIGHTS[focus];

	// Fetch aggregated data (score computed in JS to include theme relevance)
	const aggregation = await env.DB.prepare(`
		SELECT 
			theme,
			COUNT(*) as count,
			ROUND(AVG(urgency), 2) as avg_urgency,
			ROUND(AVG(impact), 2) as avg_impact
		FROM feedback
		WHERE theme IS NOT NULL
		GROUP BY theme
	`).all<{ theme: string; count: number; avg_urgency: number; avg_impact: number }>();

	const total = aggregation.results.reduce((sum, r) => sum + r.count, 0);

	// Compute scores and build sorted insights
	const insights: { theme: string; count: number; avg_urgency: number; avg_impact: number; relevance: number; priority_score: number }[] = [];
	
	for (const row of aggregation.results) {
		const relevance = getThemeRelevance(row.theme, focus);
		const priority_score = Math.round((
			row.count * weights.freq +
			row.avg_urgency * weights.urgency +
			row.avg_impact * weights.impact +
			relevance * weights.relevance
		) * 10) / 10;
		
		insights.push({ ...row, relevance, priority_score });
	}
	
	// Sort by priority score descending
	insights.sort((a, b) => b.priority_score - a.priority_score);

	// Build theme cards with evidence and source breakdown
	let themeCards = '';
	for (const row of insights) {
		// Get evidence with full score breakdown for defensibility
		const evidence = await env.DB.prepare(`
			SELECT source, urgency, impact, evidence_quote FROM feedback 
			WHERE theme = ? AND evidence_quote IS NOT NULL
			ORDER BY (urgency + impact) DESC
			LIMIT 5
		`).bind(row.theme).all<{ source: string; urgency: number; impact: number; evidence_quote: string }>();

		// Get source breakdown for this theme
		const sources = await env.DB.prepare(`
			SELECT source, COUNT(*) as count FROM feedback 
			WHERE theme = ? GROUP BY source ORDER BY count DESC
		`).bind(row.theme).all<{ source: string; count: number }>();

		const sourceBreakdown = sources.results
			.map(s => `${s.source}: ${s.count}`)
			.join(' · ');

		// Build evidence items with score breakdown
		const evidenceHtml = evidence.results
			.map(e => `
				<div class="evidence-item">
					<div class="evidence-scores">
						<span class="evidence-source">${escapeHtml(e.source)}</span>
						<span class="evidence-badge">U:${e.urgency}</span>
						<span class="evidence-badge">I:${e.impact}</span>
					</div>
					<div class="evidence-quote">"${escapeHtml(e.evidence_quote)}"</div>
				</div>
			`).join('');

		themeCards += `
			<div class="theme-card">
				<div class="theme-header">
					<span class="theme-name">${escapeHtml(row.theme)}</span>
					<span class="theme-count">${row.count} items</span>
				</div>
				<div class="source-breakdown">${sourceBreakdown}</div>
				<div class="theme-metrics">
					<div class="metric">
						<span class="metric-label">Urgency</span>
						<span class="metric-value">${row.avg_urgency}/5</span>
					</div>
					<div class="metric">
						<span class="metric-label">Impact</span>
						<span class="metric-value">${row.avg_impact}/5</span>
					</div>
					<div class="metric">
						<span class="metric-label">Relevance</span>
						<span class="metric-value">${row.relevance}/5</span>
					</div>
					<div class="metric priority">
						<span class="metric-label">Score</span>
						<span class="metric-value">${row.priority_score}</span>
					</div>
				</div>
				<details class="evidence">
					<summary>Show evidence (${evidence.results.length})</summary>
					<div class="evidence-list">${evidenceHtml || '<p>No evidence yet</p>'}</div>
				</details>
			</div>
		`;
	}

	// Get last updated timestamp
	const lastUpdated = await env.DB.prepare(`
		SELECT MAX(analyzed_at) as last FROM feedback WHERE analyzed_at IS NOT NULL
	`).first<{ last: string }>();
	const lastUpdatedStr = lastUpdated?.last ? new Date(lastUpdated.last).toLocaleString() : 'Never';

	const html = `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>Feedback Insight Engine</title>
	<style>
		* { box-sizing: border-box; margin: 0; padding: 0; }
		body { 
			font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
			background: #0f0f0f; color: #e0e0e0; padding: 2rem;
			max-width: 900px; margin: 0 auto;
		}
		h1 { color: #f6821f; margin-bottom: 0.5rem; }
		.subtitle { color: #888; margin-bottom: 2rem; }
		.stats { 
			display: flex; gap: 2rem; margin-bottom: 2rem;
			padding: 1rem; background: #1a1a1a; border-radius: 8px;
		}
		.stat { text-align: center; }
		.stat-value { font-size: 2rem; font-weight: bold; color: #f6821f; }
		.stat-label { font-size: 0.875rem; color: #888; }
		.theme-card {
			background: #1a1a1a; border-radius: 8px; padding: 1.5rem;
			margin-bottom: 1rem; border-left: 4px solid #f6821f;
		}
		.theme-header { display: flex; justify-content: space-between; margin-bottom: 0.25rem; }
		.theme-name { font-size: 1.25rem; font-weight: 600; text-transform: uppercase; }
		.theme-count { color: #888; }
		.source-breakdown { font-size: 0.75rem; color: #666; margin-bottom: 1rem; }
		.theme-metrics { display: flex; gap: 1.5rem; margin-bottom: 1rem; flex-wrap: wrap; }
		.metric { text-align: center; }
		.metric-label { display: block; font-size: 0.75rem; color: #888; }
		.metric-value { font-size: 1.25rem; font-weight: bold; }
		.metric.priority .metric-value { color: #f6821f; }
		.evidence { font-size: 0.875rem; margin-top: 0.5rem; }
		.evidence summary { 
			cursor: pointer; color: #f6821f; font-weight: 500;
			padding: 0.5rem 0; list-style: none;
		}
		.evidence summary::-webkit-details-marker { display: none; }
		.evidence summary::before { content: '▶ '; font-size: 0.75rem; }
		.evidence[open] summary::before { content: '▼ '; }
		.evidence-list { margin-top: 0.75rem; }
		.evidence-item { 
			background: #252525; border-radius: 4px; padding: 0.75rem;
			margin-bottom: 0.5rem; border-left: 2px solid #444;
		}
		.evidence-scores { display: flex; gap: 0.5rem; margin-bottom: 0.5rem; align-items: center; }
		.evidence-source { 
			font-size: 0.7rem; text-transform: uppercase; color: #888;
			background: #333; padding: 0.2rem 0.5rem; border-radius: 3px;
		}
		.evidence-badge {
			font-size: 0.7rem; font-weight: 600; color: #f6821f;
			background: #2a2a2a; padding: 0.2rem 0.4rem; border-radius: 3px;
		}
		.evidence-quote { color: #aaa; font-style: italic; line-height: 1.4; }
		.api-info { margin-top: 2rem; padding: 1rem; background: #1a1a1a; border-radius: 8px; font-size: 0.875rem; }
		.api-info code { background: #2a2a2a; padding: 0.25rem 0.5rem; border-radius: 4px; }
		.last-updated { font-size: 0.75rem; color: #666; margin-bottom: 1rem; }
		.rubric { margin-top: 2rem; }
		.rubric summary { 
			cursor: pointer; color: #f6821f; font-weight: 600;
			padding: 0.75rem 1rem; background: #1a1a1a; border-radius: 8px;
			list-style: none; display: flex; align-items: center; gap: 0.5rem;
		}
		.rubric summary::-webkit-details-marker { display: none; }
		.rubric summary::before { content: '⚙️ '; }
		.rubric-content { 
			background: #1a1a1a; padding: 1rem; border-radius: 0 0 8px 8px;
			margin-top: -4px;
		}
		.rubric-section { margin-bottom: 1rem; }
		.rubric-section h4 { color: #f6821f; font-size: 0.875rem; margin-bottom: 0.5rem; }
		.rubric-section p { color: #888; font-size: 0.8rem; margin-bottom: 0.25rem; }
		.rubric-scale { display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 0.5rem; }
		.rubric-scale span { 
			font-size: 0.75rem; color: #aaa; background: #252525; 
			padding: 0.25rem 0.5rem; border-radius: 3px;
		}
		.formula-box {
			background: #252525; padding: 1rem; border-radius: 4px;
			font-family: monospace; font-size: 0.875rem; color: #4ade80;
			margin-top: 1rem;
		}
		.rubric-note { font-size: 0.75rem; color: #f6821f; margin-top: 0.5rem; }
		.weight-editor { 
			display: grid; grid-template-columns: repeat(2, 1fr); gap: 1rem;
			margin: 1rem 0;
		}
		.weight-input { display: flex; flex-direction: column; gap: 0.25rem; }
		.weight-input label { font-size: 0.75rem; color: #888; }
		.weight-input input {
			background: #252525; border: 1px solid #444; color: #e0e0e0;
			padding: 0.5rem; border-radius: 4px; font-size: 1rem; width: 100%;
		}
		.weight-input input:focus { border-color: #f6821f; outline: none; }
		.weight-default { font-size: 0.65rem; color: #555; }
		.weight-actions { display: flex; gap: 0.5rem; margin-top: 0.5rem; }
		.weight-actions button {
			background: #f6821f; color: #fff; border: none;
			padding: 0.5rem 1rem; border-radius: 4px; cursor: pointer;
			font-size: 0.875rem; font-weight: 500;
		}
		.weight-actions button:hover { background: #e5710e; }
		.weight-actions button.secondary {
			background: transparent; border: 1px solid #444; color: #888;
		}
		.weight-actions button.secondary:hover { border-color: #666; color: #aaa; }
		.focus-control { 
			display: flex; align-items: center; gap: 0.75rem;
			margin-bottom: 1.5rem; padding: 1rem; background: #1a1a1a; border-radius: 8px;
		}
		.focus-control label { color: #888; font-size: 0.875rem; }
		.focus-control select {
			background: #2a2a2a; color: #e0e0e0; border: 1px solid #444;
			padding: 0.5rem 1rem; border-radius: 4px; font-size: 0.875rem;
			cursor: pointer;
		}
		.focus-control select:hover { border-color: #f6821f; }
	</style>
</head>
<body>
	<h1>Feedback Insight Engine</h1>
	<p class="subtitle">Ranked by <strong>${escapeHtml(weights.label)}</strong> — score = freq×${weights.freq} + urgency×${weights.urgency} + impact×${weights.impact} + relevance×${weights.relevance}</p>
	
	<div class="focus-control">
		<label for="focus-select">Focus Metric:</label>
		<select id="focus-select" onchange="window.location.href='/?focus=' + this.value">
			<option value="reliability" ${focus === 'reliability' ? 'selected' : ''}>Reliability + Churn</option>
			<option value="dx" ${focus === 'dx' ? 'selected' : ''}>Developer Experience</option>
			<option value="revenue" ${focus === 'revenue' ? 'selected' : ''}>Revenue / Billing</option>
		</select>
	</div>

	<div class="stats">
		<div class="stat">
			<div class="stat-value">${total}</div>
			<div class="stat-label">Total Feedback</div>
		</div>
		<div class="stat">
			<div class="stat-value">${insights.length}</div>
			<div class="stat-label">Themes Identified</div>
		</div>
	</div>
	<p class="last-updated">Last analyzed: ${lastUpdatedStr}</p>

	${themeCards || '<p>No feedback data yet. Feedback flows in automatically from connected integrations.</p>'}

	<details class="rubric">
		<summary>Classification Rubric & Scoring Formula</summary>
		<div class="rubric-content">
			<div class="rubric-section">
				<h4>Theme Categories (AI Classification)</h4>
				<p><strong>performance</strong> — speed, latency, slow responses</p>
				<p><strong>reliability</strong> — errors, crashes, downtime, failures</p>
				<p><strong>dx</strong> — developer experience, API design, tooling, SDK issues</p>
				<p><strong>pricing</strong> — cost, billing, plan limits</p>
				<p><strong>docs</strong> — documentation, examples, tutorials</p>
				<p><strong>other</strong> — anything else</p>
				<p class="rubric-note">⚠️ Changing theme definitions requires re-analyzing all feedback.</p>
			</div>
			
			<div class="rubric-section">
				<h4>Urgency Scale (1-5)</h4>
				<div class="rubric-scale">
					<span>5 = completely blocked</span>
					<span>4 = major friction</span>
					<span>3 = workaround exists</span>
					<span>2 = minor friction</span>
					<span>1 = annoyance</span>
				</div>
			</div>
			
			<div class="rubric-section">
				<h4>Impact Scale (1-5)</h4>
				<div class="rubric-scale">
					<span>5 = most/all users</span>
					<span>4 = large segment</span>
					<span>3 = segment</span>
					<span>2 = small group</span>
					<span>1 = edge case</span>
				</div>
			</div>
			
			<div class="rubric-section">
				<h4>Relevance (Theme → Focus)</h4>
				<p>Each theme gets a relevance score based on the selected focus:</p>
				<div class="rubric-scale">
					<span><strong>Reliability:</strong> reliability=5, performance=4, others≤2</span>
					<span><strong>DX:</strong> dx=5, docs=4, performance=3</span>
					<span><strong>Revenue:</strong> pricing=5, reliability=3, performance=3</span>
				</div>
			</div>
			
			<div class="rubric-section">
				<h4>Scoring Weights (Editable)</h4>
				<p>Adjust weights to change how themes are ranked. Changes apply instantly.</p>
				<div class="weight-editor">
					<div class="weight-input">
						<label>Frequency</label>
						<input type="number" id="w_freq" value="${weights.freq}" min="0" max="10" step="0.5">
						<span class="weight-default">default: ${defaults.freq}</span>
					</div>
					<div class="weight-input">
						<label>Urgency</label>
						<input type="number" id="w_urg" value="${weights.urgency}" min="0" max="10" step="0.5">
						<span class="weight-default">default: ${defaults.urgency}</span>
					</div>
					<div class="weight-input">
						<label>Impact</label>
						<input type="number" id="w_imp" value="${weights.impact}" min="0" max="10" step="0.5">
						<span class="weight-default">default: ${defaults.impact}</span>
					</div>
					<div class="weight-input">
						<label>Relevance</label>
						<input type="number" id="w_rel" value="${weights.relevance}" min="0" max="10" step="0.5">
						<span class="weight-default">default: ${defaults.relevance}</span>
					</div>
				</div>
				<div class="weight-actions">
					<button onclick="applyWeights()">Apply Weights</button>
					<button onclick="resetWeights()" class="secondary">Reset to Defaults</button>
				</div>
				<div class="formula-box">
					score = freq × <span id="formula-freq">${weights.freq}</span> + urgency × <span id="formula-urg">${weights.urgency}</span> + impact × <span id="formula-imp">${weights.impact}</span> + relevance × <span id="formula-rel">${weights.relevance}</span>
				</div>
			</div>
		</div>
	</details>

	<script>
	function applyWeights() {
		const params = new URLSearchParams(window.location.search);
		params.set('w_freq', document.getElementById('w_freq').value);
		params.set('w_urg', document.getElementById('w_urg').value);
		params.set('w_imp', document.getElementById('w_imp').value);
		params.set('w_rel', document.getElementById('w_rel').value);
		window.location.href = '?' + params.toString();
	}
	
	function resetWeights() {
		const params = new URLSearchParams(window.location.search);
		params.delete('w_freq');
		params.delete('w_urg');
		params.delete('w_imp');
		params.delete('w_rel');
		window.location.href = '?' + params.toString();
	}
	
	// Live preview formula as user types
	document.querySelectorAll('.weight-input input').forEach(input => {
		input.addEventListener('input', () => {
			document.getElementById('formula-freq').textContent = document.getElementById('w_freq').value;
			document.getElementById('formula-urg').textContent = document.getElementById('w_urg').value;
			document.getElementById('formula-imp').textContent = document.getElementById('w_imp').value;
			document.getElementById('formula-rel').textContent = document.getElementById('w_rel').value;
		});
	});
	</script>

	<div class="api-info">
		<strong>Data Sources:</strong> Slack · GitHub · Discord · Email (via integrations)<br>
		<strong>API:</strong> <code>GET /api/insights?focus=dx</code> for programmatic access
	</div>
</body>
</html>`;

	return new Response(html, {
		headers: { 'Content-Type': 'text/html' }
	});
}

// =============================================================================
// AI CLASSIFICATION (Isolated LLM logic)
// =============================================================================

async function classifyFeedback(text: string, env: Env): Promise<AIClassification> {
	const prompt = CLASSIFICATION_PROMPT.replace('{TEXT}', text);

	try {
		const response = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
			prompt,
			max_tokens: 200
		});

		// Parse LLM response - handle potential formatting issues
		const responseText = typeof response === 'string' ? response : (response as { response?: string }).response || '';
		const jsonMatch = responseText.match(/\{[\s\S]*\}/);

		if (jsonMatch) {
			const parsed = JSON.parse(jsonMatch[0]) as AIClassification;
			
			// Validate and clamp values
			return {
				theme: validateTheme(parsed.theme),
				urgency: clamp(parsed.urgency, 1, 5),
				impact: clamp(parsed.impact, 1, 5),
				evidence_quote: parsed.evidence_quote?.slice(0, 500) || text.slice(0, 100)
			};
		}
	} catch (error) {
		console.error('AI classification error:', error);
	}

	// Fallback if AI fails
	return {
		theme: 'other',
		urgency: 3,
		impact: 3,
		evidence_quote: text.slice(0, 100)
	};
}

// =============================================================================
// UTILITIES
// =============================================================================

const VALID_THEMES = ['performance', 'reliability', 'dx', 'pricing', 'docs', 'other'];

function validateTheme(theme: string): string {
	const normalized = theme?.toLowerCase().trim();
	return VALID_THEMES.includes(normalized) ? normalized : 'other';
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, Number(value) || min));
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

// =============================================================================
// ROUTER
// =============================================================================

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname;
		const method = request.method;

		// Route matching
		if (path === '/api/feedback' && method === 'POST') {
			return handlePostFeedback(request, env);
		}
		if (path === '/api/feedback' && method === 'GET') {
			return handleGetFeedback(env);
		}
		if (path === '/api/insights' && method === 'GET') {
			return handleGetInsights(env, url);
		}
		if (path === '/' && method === 'GET') {
			return handleDashboard(env, url);
		}

		return Response.json({ error: 'Not found' }, { status: 404 });
	}
} satisfies ExportedHandler<Env>;
