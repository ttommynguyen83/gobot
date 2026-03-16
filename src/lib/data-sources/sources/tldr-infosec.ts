/**
 * TLDR InfoSec Data Source
 *
 * Fetches today's (or yesterday's) TLDR InfoSec newsletter from Gmail,
 * parses article titles and URLs directly from the HTML body — no LLM needed.
 *
 * Required env vars: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_GMAIL_REFRESH_TOKEN
 */

import { register } from "../registry";
import { isGoogleAuthAvailable, getGoogleAccessToken } from "../google-auth";
import type { DataSource, DataSourceResult } from "../types";

const TLDR_SENDER = "dan@tldrnewsletter.com";
// Max articles to show in briefing
const MAX_ARTICLES = 10;

/**
 * Decode a Gmail base64url-encoded body part.
 */
function decodeBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Buffer.from(base64, "base64").toString("utf-8");
  } catch {
    return "";
  }
}

/**
 * Recursively extract the HTML (or plain text fallback) body from a Gmail message payload.
 */
function extractBody(payload: any): { html: string; text: string } {
  const result = { html: "", text: "" };

  if (!payload) return result;

  const mimeType: string = payload.mimeType || "";

  if (mimeType === "text/html" && payload.body?.data) {
    result.html = decodeBase64Url(payload.body.data);
    return result;
  }

  if (mimeType === "text/plain" && payload.body?.data) {
    result.text = decodeBase64Url(payload.body.data);
    return result;
  }

  // Recurse into multipart
  if (payload.parts) {
    for (const part of payload.parts) {
      const sub = extractBody(part);
      if (sub.html) result.html = sub.html;
      if (sub.text && !result.text) result.text = sub.text;
    }
  }

  return result;
}

/**
 * Decode a TLDR tracking URL to the actual destination URL.
 * Format: https://tracking.tldrnewsletter.com/CL0/{encoded_url}/...
 */
function decodeTldrUrl(trackingUrl: string): string {
  const match = trackingUrl.match(/tldrnewsletter\.com\/CL0\/([^/]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {}
  }
  return trackingUrl;
}

/**
 * Escape HTML special characters for use inside an HTML attribute or text node.
 */
function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Parse TLDR newsletter HTML to extract article titles and URLs.
 * Returns HTML-formatted lines: • <a href="url">Title</a>
 */
function parseTldrLinks(html: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();

  const anchorRe = /<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRe.exec(html)) !== null) {
    const rawUrl = match[1].trim();
    const title = match[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

    // Only keep real articles — TLDR always appends "(N minute read)" to article titles
    if (!title || title.length < 15) continue;
    if (!rawUrl.startsWith("http")) continue;
    if (!/\(\d+\s+minute read\)/i.test(title)) continue;
    if (/unsubscribe|manage.*pref|mailto:|tldrnewsletter\.com\/unsubscribe/i.test(rawUrl)) continue;

    // Decode tracking URL to direct article URL
    const directUrl = decodeTldrUrl(rawUrl);

    const urlKey = directUrl.split("?")[0];
    if (seen.has(urlKey)) continue;
    seen.add(urlKey);

    // HTML link format — works reliably in Telegram HTML mode
    links.push(`• <a href="${directUrl}">${escapeHtml(title)}</a>`);

    if (links.length >= MAX_ARTICLES) break;
  }

  return links;
}

/**
 * Fallback: parse plain-text TLDR newsletter.
 * Extracts lines that look like article titles followed by a URL on the next line.
 */
function parseTldrText(text: string): string[] {
  const links: string[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    const next = lines[i + 1];

    // Title line: ALL CAPS or Title Case, 15–120 chars, ends with (N MINUTE READ) or just a title
    const isTitle = line.length >= 15 && line.length <= 120 && /^[A-Z]/.test(line);
    const urlMatch = next.match(/https?:\/\/\S+/);

    if (isTitle && urlMatch) {
      const safeTitle = line.replace(/\[/g, "(").replace(/\]/g, ")");
      links.push(`• <a href="${urlMatch[0]}">${escapeHtml(line)}</a>`);
      if (links.length >= MAX_ARTICLES) break;
    }
  }

  return links;
}

const tldrInfosecSource: DataSource = {
  id: "tldr-infosec",
  name: "AI TLDR",
  emoji: "📰",

  isAvailable(): boolean {
    return isGoogleAuthAvailable("gmail");
  },

  async fetch(): Promise<DataSourceResult> {
    const token = await getGoogleAccessToken("gmail");

    // Search for TLDR emails from the past 2 days
    const query = encodeURIComponent(`from:${TLDR_SENDER} newer_than:2d`);
    const searchResp = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${query}&maxResults=3`,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    if (!searchResp.ok) {
      const text = await searchResp.text();
      throw new Error(`Gmail search error (${searchResp.status}): ${text}`);
    }

    const searchData = await searchResp.json() as any;
    const messages: any[] = searchData.messages || [];

    if (messages.length === 0) {
      return { lines: [], meta: { count: 0 } };
    }

    // Use the most recent matching email
    const msgId = messages[0].id;
    const msgResp = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msgId}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    if (!msgResp.ok) {
      throw new Error(`Gmail fetch error (${msgResp.status})`);
    }

    const msg = await msgResp.json() as any;
    const { html, text } = extractBody(msg.payload);

    // Try HTML parsing first, fall back to plain text
    let lines = html ? parseTldrLinks(html) : [];
    if (lines.length === 0 && text) {
      lines = parseTldrText(text);
    }

    if (lines.length === 0) {
      return { lines: ["_No articles found in today's TLDR InfoSec_"], meta: { count: 0 } };
    }

    return { lines, meta: { count: lines.length } };
  },
};

register(tldrInfosecSource);
