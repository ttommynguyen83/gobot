/**
 * Model Router — Tiered Model Selection
 *
 * Extracts complexity classification from anthropic-processor.ts
 * into a standalone module. Used by both the legacy processor
 * and the new Agent SDK session manager.
 *
 * Distribution target: ~80% Haiku, ~20% Sonnet (Opus disabled for cost)
 */

// ============================================================
// TYPES
// ============================================================

export type ModelTier = "haiku" | "sonnet" | "opus";

export const MODEL_IDS: Record<ModelTier, string> = {
  haiku: "claude-haiku-4-5-20251001",
  sonnet: "claude-sonnet-4-5-20250929",
  opus: "claude-opus-4-6",
};

// Cost per million tokens (input / output)
export const MODEL_COSTS: Record<ModelTier, { input: number; output: number }> =
  {
    haiku: { input: 0.8, output: 4.0 },
    sonnet: { input: 3.0, output: 15.0 },
    opus: { input: 15.0, output: 75.0 },
  };

// ============================================================
// PATTERNS
// ============================================================

// Patterns that indicate simple requests (→ Haiku)
const SIMPLE_PATTERNS = [
  /^(hi|hey|hello|morning|good morning|gm|thanks|ok|yes|no|sure|got it)/i,
  /what('s| is) (the )?(time|date|day)/i,
  /^(check|show|list|get|find|search|look up)\b/i,
  /^(status|how many|count)\b/i,
  /unread email/i,
  /calendar today/i,
  /what('s| is) on my (plate|calendar|schedule)/i,
  /^remind me/i,
];

// Patterns that indicate heavy/bulk tasks requiring user confirmation
export const HEAVY_TASK_PATTERNS = [
  // Bulk operations on "all" items
  /\b(summarize|analyze|process|go through|scan|read|check|fetch|get|list|pull)\b.{0,30}\ball\b/i,
  /\ball\b.{0,30}\b(emails?|messages?|tasks?|documents?|files?|conversations?|threads?)\b/i,
  // Explicit bulk/exhaustive language
  /\b(every|each)\b.{0,30}\b(email|message|task|document|file)\b/i,
  /\b(comprehensive|exhaustive|thorough|complete|full)\b.{0,30}\b(report|analysis|summary|review|audit)\b/i,
  /\b(write|draft|generate|create)\b.{0,30}\b(long|detailed|comprehensive|thorough|full|complete)\b/i,
  // Multi-step workflows
  /\b(and then|after that|then also|also check|also search|also look)\b.{0,30}/i,
  // Time-range bulk pulls
  /\b(last|past)\s+(week|month|year|30 days?|7 days?)\b.{0,40}\b(email|message|task|data)\b/i,
  // Specific costly tasks
  /\bsummarize.{0,30}\b(inbox|all|every|my emails?|my messages?)\b/i,
  /\bdownload\b|\bscrape\b|\bcrawl\b/i,
  /\b(build|create|generate)\b.{0,30}\b(database|dataset|spreadsheet|report|dashboard)\b/i,
];

/**
 * Returns true if the message appears to be a bulk/expensive task
 * that could consume many tokens and should be confirmed first.
 */
export function isHeavyTask(message: string): boolean {
  // Very long messages often indicate complex multi-part requests
  if (message.length > 600) return true;
  return HEAVY_TASK_PATTERNS.some((p) => p.test(message));
}

// Patterns that indicate complex requests (→ Opus)
const COMPLEX_PATTERNS = [
  /\b(analyze|analysis|evaluate|compare|contrast)\b/i,
  /\b(strategy|strategic|plan|roadmap|architecture)\b/i,
  /\b(write|draft|compose) .{50,}/i, // long writing requests
  /\b(research|investigate|deep dive)\b/i,
  /\b(decide|decision|should I|pros and cons)\b/i,
  /\b(explain|why|how does .{30,})\b/i, // complex explanations
  /\b(refactor|redesign|optimize|improve)\b/i,
  /\b(sponsor|partnership|brand deal|negotiate)\b/i,
  /\b(content strategy|video idea|script)\b/i,
];

// ============================================================
// CLASSIFIER
// ============================================================

/**
 * Classify message complexity to select the right model tier.
 * Zero overhead — pure regex matching, no API calls.
 */
export function classifyComplexity(message: string): ModelTier {
  // Check complex patterns first (Opus)
  for (const pattern of COMPLEX_PATTERNS) {
    if (pattern.test(message)) return "opus";
  }

  // Check simple patterns (Haiku)
  for (const pattern of SIMPLE_PATTERNS) {
    if (pattern.test(message)) return "haiku";
  }

  // Short messages (< 80 chars) → Haiku
  if (message.length < 80) return "haiku";

  // Medium-length or unclear → Sonnet (good default)
  return "sonnet";
}

/**
 * Select model ID for a message, with optional budget-based downgrade.
 */
export function selectModelForMessage(
  message: string,
  budgetRemaining?: number
): { tier: ModelTier; model: string } {
  const tier = classifyComplexity(message);

  // Cap at Sonnet — Opus disabled for cost control
  const effectiveTier = tier === "opus" ? "sonnet" : tier;

  return {
    tier: effectiveTier,
    model: MODEL_IDS[effectiveTier],
  };
}
