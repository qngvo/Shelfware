// Checks that this computer's settings can reach Supabase.
// Run from the repository root: npm run check:setup
// Prints OK or what is wrong. Never prints a URL or key value.

export {};

type Result = { ok: boolean; message: string };

const pass = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });

const URL_SHAPE = "It should look like https://abcdefghij.supabase.co";
const BROWSER_WARNING =
  "Any setting named NEXT_PUBLIC_ is sent to every visitor's browser. Replace it with the publishable key (starts with sb_publishable_) now.";

function checkUrl(value: string): Result {
  if (value === "") {
    return fail("NEXT_PUBLIC_SUPABASE_URL is empty. Paste the Project URL into shelfware/.env.local.");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail(`NEXT_PUBLIC_SUPABASE_URL is not a web address. ${URL_SHAPE}`);
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")) {
    return fail(`NEXT_PUBLIC_SUPABASE_URL is not a Supabase project URL. ${URL_SHAPE}`);
  }
  return pass("Supabase URL has the right shape.");
}

// Older Supabase keys are signed tokens with a "role" inside. Returns that role, or null.
function legacyKeyRole(key: string): string | null {
  const payload = key.split(".")[1];
  if (payload === undefined) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data === "object" && data !== null && "role" in data && typeof data.role === "string") {
      return data.role;
    }
  } catch {
    return null;
  }
  return null;
}

function checkKey(key: string): Result {
  if (key === "") {
    return fail("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is empty. Paste the publishable key into shelfware/.env.local.");
  }
  if (key.startsWith("sb_publishable_")) {
    return pass("Supabase key is the publishable key, which is safe in a browser.");
  }
  if (key.startsWith("sb_secret_")) {
    return fail(`DANGER: this is the Supabase SECRET key. ${BROWSER_WARNING}`);
  }
  const role = legacyKeyRole(key);
  if (role === "anon") {
    return pass("Supabase key is the older 'anon' key, which is safe in a browser.");
  }
  if (role === "service_role") {
    return fail(`DANGER: this is the older Supabase SECRET key (service_role). ${BROWSER_WARNING}`);
  }
  return fail("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not a Supabase key. It should start with sb_publishable_");
}

async function checkConnection(projectUrl: string, key: string): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(new URL("/auth/v1/settings", projectUrl), {
      headers: { apikey: key },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return fail("Could not reach Supabase. Check the Project URL and your internet connection.");
  }
  if (response.ok) {
    return pass("Supabase answered: the URL and key work.");
  }
  if (response.status === 401 || response.status === 403) {
    return fail(`Supabase refused the key (status ${response.status}). Copy the publishable key again.`);
  }
  return fail(
    `Supabase answered with status ${response.status}. If the project is paused, restore it in the Supabase dashboard.`,
  );
}

async function main(): Promise<boolean> {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

  const results: Result[] = [checkUrl(projectUrl), checkKey(key)];
  if (results.every((result) => result.ok)) {
    results.push(await checkConnection(projectUrl, key));
  }

  console.log("Shelfware setup check");
  for (const result of results) {
    console.log(`  ${result.ok ? "OK  " : "FAIL"}  ${result.message}`);
  }
  const allOk = results.every((result) => result.ok);
  console.log(allOk ? "All good." : "Setup is not finished. Steps: docs/setup.md");
  return allOk;
}

void main().then((allOk) => {
  process.exitCode = allOk ? 0 : 1;
});
