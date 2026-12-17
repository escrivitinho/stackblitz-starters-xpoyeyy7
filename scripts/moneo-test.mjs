// Abre o MONEO com Supabase simulado e estado fictício. Sobe o servidor de teste na porta 3123 se não estiver no ar.
// Como biblioteca: const { page, close } = await openMoneo({ state, hash: "cartoes", mobile: false, theme: "dark" });
// Na linha de comando (print + texto da tela, sem escrever script):
//   node scripts/moneo-test.mjs <hash> [cel] [claro] [saida.png]
//   ex.: node scripts/moneo-test.mjs cartoes cel /tmp/x.png
// O texto da área principal sai no terminal (mais barato de ler que a imagem); o print é só da janela, não da página inteira.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { demoState } from "./demo-state.mjs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const PORT = 3123, BASE = `http://localhost:${PORT}`;

async function up() { try { return (await fetch(BASE)).ok; } catch { return false; } }
export async function ensureServer() {
  if (await up()) return;
  spawn("npx", ["next", "dev", "-p", String(PORT)], { cwd: new URL("..", import.meta.url).pathname, detached: true, stdio: "ignore",
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://mock.supabase.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x" } }).unref();
  for (let i = 0; i < 90 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
}

export async function openMoneo({ state = demoState(), hash = "", mobile = false, theme = "dark", saves } = {}) {
  await ensureServer();
  const browser = await chromium.launch();
  const ctx = await browser.newContext(mobile ? { ...devices["iPhone 13"] } : { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => {
    localStorage.setItem("moneo-auth-session-v1", JSON.stringify({ access_token: "x", refresh_token: "y", expires_at: Math.floor(Date.now() / 1000) + 36000 }));
    localStorage.setItem("moneo-theme", t);
  }, theme);
  await ctx.route("https://mock.supabase.test/**", (r) => {
    const u = r.request().url();
    if (u.includes("is_moneo_owner")) return r.fulfill({ json: true });
    if (u.includes("moneo_save_app_state")) { saves?.push(JSON.parse(r.request().postData() || "{}")); return r.fulfill({ json: 2 }); }
    if (u.includes("moneo_app_state")) return r.fulfill({ json: [{ payload: state, revision: 1 }] });
    return r.fulfill({ json: [] });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("ERRO NA PÁGINA:", e.message));
  await page.goto(`${BASE}/${hash ? "#" + hash : ""}`);
  await page.waitForSelector("main", { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (theme === "claro" || theme === "light") { const b = page.locator("button:visible", { hasText: "Modo claro" }); if (await b.count()) await b.first().click(); }
  return { page, close: () => browser.close(),
    overflow: () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const hash = args.find((a) => !["cel", "claro"].includes(a) && !a.endsWith(".png")) ?? "";
  const out = args.find((a) => a.endsWith(".png"));
  const { page, close, overflow } = await openMoneo({ hash, mobile: args.includes("cel"), theme: args.includes("claro") ? "claro" : "dark" });
  console.log((await page.locator("main").innerText()).replace(/\n{2,}/g, "\n").slice(0, 4000));
  console.log("transborda na largura:", await overflow());
  if (out) { await page.screenshot({ path: out }); console.log("print:", out); }
  await close();
}
