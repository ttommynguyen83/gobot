/**
 * Trends Data Source
 *
 * Uses Gemini to surface 1-2 underrated trends in PM, AI, and Software Development
 * that the user might be missing. Appears in the morning briefing.
 *
 * Required env vars: GEMINI_API_KEY
 */

import { register } from "../registry";
import type { DataSource, DataSourceResult } from "../types";

const GEMINI_API_KEY = () => process.env.GEMINI_API_KEY || "";
const MODEL = "gemini-2.5-flash";

const trendsSource: DataSource = {
  id: "trends",
  name: "Trends to Watch",
  emoji: "📡",

  isAvailable(): boolean {
    return !!GEMINI_API_KEY();
  },

  async fetch(): Promise<DataSourceResult> {
    const prompt = `You are a sharp industry analyst. Give me exactly 3 trend observations — one each for:
1. Product Management
2. AI / LLMs
3. Software Development

Rules:
- Each trend must be 1-2 lines MAX
- Focus on underrated or emerging signals, not obvious mainstream news
- Be specific, not generic (e.g. not "AI is growing fast")
- Format exactly like this (no extra text):
**PM:** <trend>
**AI:** <trend>
**Dev:** <trend>`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            maxOutputTokens: 600,
            temperature: 0.8,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini error: ${response.status}`);
    }

    const data = await response.json() as any;
    const text: string = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!text) throw new Error("Empty response from Gemini");

    // Merge continuation lines: join any line that doesn't start a new "**X:**" entry
    // onto the previous trend line, so wrapped responses are handled correctly.
    const rawLines = text.split("\n").map((l: string) => l.trim()).filter(Boolean);
    const merged: string[] = [];
    for (const line of rawLines) {
      if (/^\*\*(?:PM|AI|Dev)\*\*:/i.test(line)) {
        merged.push(line);
      } else if (merged.length > 0 && !line.startsWith("**")) {
        // continuation of the previous trend
        merged[merged.length - 1] += " " + line;
      }
    }

    // Fallback: if the strict merge found nothing, grab any **-prefixed lines
    const lines = merged.length > 0
      ? merged
      : rawLines.filter((l: string) => l.startsWith("**"));

    return { lines, meta: { count: lines.length } };
  },
};

register(trendsSource);
