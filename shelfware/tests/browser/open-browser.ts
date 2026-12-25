import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { compile } from "tailwindcss";

/** Opens the import and export code in the Chrome or Edge already on this computer. */

async function launch(): Promise<Browser> {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // Try the next browser.
    }
  }
  throw new Error("The browser tests need Google Chrome or Microsoft Edge on this computer.");
}

/** The styles of the app, made as `next build` makes them. Only the fonts are missing. */
export async function realStyles(): Promise<string> {
  const root = `${import.meta.dirname}/../..`;
  const { build } = await compile(await readFile(`${root}/app/globals.css`, "utf8"), {
    loadStylesheet: async () => {
      const path = `${root}/node_modules/tailwindcss/index.css`;
      return { path, base: root, content: await readFile(path, "utf8") };
    },
  });
  const folder = `${root}/components`;
  const files = (await readdir(folder, { recursive: true })).filter((file) => /\.tsx?$/.test(file));
  const code = await Promise.all(files.map((file) => readFile(`${folder}/${file}`, "utf8")));
  // Every word that could be a class. Tailwind leaves out what is none
  return build([...new Set(code.join(" ").split(/[\s"'`]+/))]);
}

export async function openLab(): Promise<{ page: Page; close: () => Promise<void> }> {
  const bundle = await build({
    entryPoints: [`${import.meta.dirname}/entry.ts`],
    bundle: true, write: false, format: "esm", platform: "browser", target: "chrome120", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const server = createServer((request, response) => {
    const isScript = request.url === "/lab.js";
    response.setHeader("content-type", isScript ? "text/javascript" : "text/html");
    response.end(isScript ? bundle.outputFiles[0].text : '<!doctype html><script type="module" src="/lab.js"></script>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The test page did not start.");

  const browser = await launch();
  // A context of its own, so that a test can open a second tab
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.waitForFunction(() => "shelfware" in window);
  return {
    page,
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}
