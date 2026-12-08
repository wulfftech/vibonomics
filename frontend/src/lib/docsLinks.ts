// Where the UI sends people for the explanations it leaves out.
const BASE = 'https://github.com/wulfftech/vibonomics/blob/main';

export const DOCS = {
  scores: `${BASE}/README.md#scores`,
  costAndValue: `${BASE}/README.md#cost-and-value`,
  claudeStatusLine: `${BASE}/docs/subscriptions.md#claude-pro-and-max`,
  presets: `${BASE}/docs/openrouter-presets.md`,
} as const;
