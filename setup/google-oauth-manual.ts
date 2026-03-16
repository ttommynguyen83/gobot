/**
 * Google OAuth setup — manual code entry, one scope at a time
 */
import { readFile, writeFile } from "fs/promises";
import { join } from "path";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID!;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET!;
const REDIRECT_URI = "http://127.0.0.1";

async function getAuthUrl(scope: string): Promise<string> {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope,
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeCode(code: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
    }),
  });
  const tokens = await res.json() as any;
  if (tokens.error) throw new Error(`${tokens.error}: ${tokens.error_description}`);
  if (!tokens.refresh_token) throw new Error("No refresh token received. Revoke app access at https://myaccount.google.com/permissions and retry.");
  return tokens.refresh_token;
}

async function promptForCode(label: string, authUrl: string): Promise<string> {
  console.log(`\n--- ${label} ---\n`);
  console.log("Open this URL in your browser:\n");
  console.log("  " + authUrl);
  console.log("\nAfter granting access, your browser will show an error trying to load localhost.");
  console.log("Copy the full URL from the address bar and paste it below.\n");
  process.stdout.write("> ");

  return new Promise<string>((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf-8");
    const handler = (chunk: string) => {
      data += chunk;
      if (data.includes("\n")) {
        process.stdin.removeListener("data", handler);
        resolve(data.trim());
      }
    };
    process.stdin.on("data", handler);
  });
}

function extractCode(input: string): string {
  try {
    const url = new URL(input);
    return url.searchParams.get("code") || input;
  } catch {
    return input;
  }
}

async function saveEnvVar(key: string, value: string) {
  const envPath = join(process.cwd(), ".env");
  let content = await readFile(envPath, "utf-8");
  const regex = new RegExp(`^#?\\s*${key}=.*$`, "m");
  if (regex.test(content)) {
    content = content.replace(regex, `${key}=${value}`);
  } else {
    content += `\n${key}=${value}`;
  }
  await writeFile(envPath, content);
  console.log(`✅ ${key} saved to .env`);
}

console.log("\n========================================");
console.log("Google OAuth Setup (Gmail + Calendar)");
console.log("========================================");

// Step 1: Gmail
const gmailUrl = await getAuthUrl("https://www.googleapis.com/auth/gmail.readonly");
const gmailInput = await promptForCode("Step 1 of 2: Gmail", gmailUrl);
const gmailCode = extractCode(gmailInput);
console.log("\nExchanging Gmail code for token...");
const gmailToken = await exchangeCode(gmailCode);
await saveEnvVar("GOOGLE_GMAIL_REFRESH_TOKEN", gmailToken);

// Step 2: Calendar
const calendarUrl = await getAuthUrl("https://www.googleapis.com/auth/calendar.readonly");
const calendarInput = await promptForCode("Step 2 of 2: Google Calendar", calendarUrl);
const calendarCode = extractCode(calendarInput);
console.log("\nExchanging Calendar code for token...");
const calendarToken = await exchangeCode(calendarCode);
await saveEnvVar("GOOGLE_CALENDAR_REFRESH_TOKEN", calendarToken);

console.log("\n✅ Gmail and Calendar are now configured!");
