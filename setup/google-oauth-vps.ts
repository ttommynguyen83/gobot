/**
 * VPS-compatible Google OAuth setup using SSH tunnel
 */
import { readFile, writeFile } from "fs/promises";
import { join } from "path";
import { createServer } from "http";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.");
  process.exit(1);
}
const PORT = 8976;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

const params = new URLSearchParams({
  client_id: CLIENT_ID,
  redirect_uri: REDIRECT_URI,
  response_type: "code",
  scope: "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly",
  access_type: "offline",
  prompt: "consent",
});

const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

const code = await new Promise<string>((resolve, reject) => {
  const timeout = setTimeout(() => {
    server.close();
    reject(new Error("Timed out after 5 minutes"));
  }, 300_000);

  const server = createServer((req, res) => {
    const url = new URL(req.url || "/", `http://localhost:${PORT}`);

    // Serve redirect page at root
    if (url.pathname === "/" || url.pathname === "/auth") {
      res.writeHead(302, { Location: authUrl });
      res.end();
      return;
    }

    const authCode = url.searchParams.get("code");
    const error = url.searchParams.get("error");

    if (error) {
      res.writeHead(400, { "Content-Type": "text/html" });
      res.end(`<h2>Authorization failed: ${error}</h2><p>You can close this tab.</p>`);
      clearTimeout(timeout);
      server.close();
      reject(new Error(`Authorization failed: ${error}`));
      return;
    }

    if (authCode) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<h2>✅ Authorization successful!</h2><p>You can close this tab and return to the terminal.</p>`);
      clearTimeout(timeout);
      server.close();
      resolve(authCode);
      return;
    }

    res.writeHead(404);
    res.end();
  });

  server.listen(PORT, () => {
    console.log(`\nServer running. Open this in your browser (via SSH tunnel):\n`);
    console.log(`  http://localhost:${PORT}/auth\n`);
    console.log(`Waiting for authorization...`);
  });
});

console.log("\nExchanging code for tokens...");

const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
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

const tokens = await tokenResponse.json() as any;

if (!tokens.refresh_token) {
  console.error("No refresh token received:", JSON.stringify(tokens));
  process.exit(1);
}

// Save to .env
const envPath = join(process.cwd(), ".env");
let envContent = await readFile(envPath, "utf-8");

const regex = /^#?\s*GOOGLE_REFRESH_TOKEN=.*$/m;
if (regex.test(envContent)) {
  envContent = envContent.replace(regex, `GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
} else {
  envContent += `\nGOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`;
}

await writeFile(envPath, envContent);
console.log("\n✅ GOOGLE_REFRESH_TOKEN saved to .env");
console.log("Gmail and Calendar are now enabled for morning briefings.");
