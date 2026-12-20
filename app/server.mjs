// Disha app server: starts a private OpenCode server, serves the Disha UI,
// and proxies /api/* to OpenCode with the password added, so the browser
// never sees it. No dependencies beyond Node itself.
//
// Used two ways: `node server.mjs` (dev, and the PowerShell launcher), and
// imported by the Electron app (desktop/main.mjs), which passes its own paths.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildConfig, DEFAULT_SKILLS, OWN_SKILL_PREFIX, GOOGLE_SERVERS, DEFAULT_GOOGLE_SERVICES, APP_SERVERS } from "./agents.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};

/** Where OpenCode lives: an explicit path, the copy bundled with the app, the npm global install, or PATH. */
export function findOpencode(bundled) {
  const exe = process.platform === "win32" ? "opencode.exe" : "opencode";
  const candidates = [
    process.env.DISHA_OPENCODE,
    bundled,
    path.join(HERE, "node_modules", "@opencode", "cli", "bin", exe),
    path.join(process.env.APPDATA ?? "", "npm", "node_modules", "@opencode", "cli", "bin", exe),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try {
    const out = execFileSync(process.platform === "win32" ? "where" : "which", ["opencode"], { encoding: "utf8" });
    const hit = out.split(/\r?\n/).find((l) => l.trim().endsWith(exe));
    if (hit) return hit.trim();
  } catch {}
  return null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/**
 * Starts OpenCode and the Disha UI server.
 * options: dataDir (settings + generated config), workspace (default project folder),
 *          opencode (path to the binary), port (0 = any free port).
 */
export async function startServer(options = {}) {
  const dataDir = options.dataDir ?? path.join(os.homedir(), ".disha");
  fs.mkdirSync(dataDir, { recursive: true });
  const settingsFile = path.join(dataDir, "settings.json");
  const configFile = path.join(dataDir, "opencode.json");

  const defaults = {
    userName: "",
    company: "",
    remotionStarter: "",
    workspace: options.workspace ?? path.join(os.homedir(), "Documents", "Disha"),
  };
  let settings = { ...defaults, ...readJson(settingsFile, {}) };
  fs.mkdirSync(settings.workspace, { recursive: true });
  // skills Disha writes for the user live here (each in disha-<name>/SKILL.md)
  const skillsDir = path.join(dataDir, "skills");
  fs.mkdirSync(skillsDir, { recursive: true });
  const writeConfig = () => fs.writeFileSync(configFile, JSON.stringify(buildConfig(settings, { skillsDir }), null, 2));
  writeConfig();

  const ocExe = options.opencode ?? findOpencode();
  if (!ocExe) throw new Error("OpenCode was not found. Install it with: npm i -g @opencode/cli");

  const ocPort = await freePort();
  const password = crypto.randomBytes(24).toString("hex");
  const auth = "Basic " + Buffer.from("opencode:" + password).toString("base64");

  // OpenCode reads its config once, so settings that change agents or tools restart it.
  let oc = null;
  let exited = null;
  let stopping = false;
  function spawnOc() {
    const child = spawn(ocExe, ["serve", "--port", String(ocPort), "--hostname", "127.0.0.1"], {
      cwd: settings.workspace,
      // OpenCode finds OpenRouter by itself when this variable is set; the key never goes in a file it writes
      env: { ...process.env, OPENCODE_PASSWORD: password, OPENCODE_CONFIG: configFile, ...(settings.openrouterKey ? { OPENROUTER_API_KEY: settings.openrouterKey } : {}) },
      stdio: "ignore",
      windowsHide: true,
    });
    const done = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
    done.then((code) => { if (!stopping && oc === child) options.onExit?.(code); });
    oc = child;
    exited = done;
  }
  async function restartOc() {
    const old = oc;
    const oldExit = exited;
    oc = null; // its exit is expected now
    try { old?.kill(); } catch {}
    await Promise.race([oldExit, new Promise((r) => setTimeout(r, 5000))]);
    spawnOc();
  }
  spawnOc();

  function serveStatic(req, res) {
    const url = new URL(req.url, "http://x");
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/") rel = "/index.html";
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  }

  function proxy(req, res) {
    const headers = { ...req.headers, authorization: auth, host: `127.0.0.1:${ocPort}` };
    delete headers.origin;
    delete headers.referer;
    const up = http.request({ host: "127.0.0.1", port: ocPort, method: req.method, path: req.url, headers }, (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "opencode server not reachable" }));
    });
    // req "close" fires as soon as a GET body is read, so watch the response instead.
    res.on("close", () => { if (!res.writableEnded) up.destroy(); });
    req.pipe(up);
  }

  // Disha's own settings. Secrets (Google client secret, OpenRouter key) never go back to the page.
  const publicSettings = () => {
    const { googleClientSecret, openrouterKey, ...rest } = settings;
    return { ...rest, hasGoogleSecret: Boolean(googleClientSecret), hasOpenrouterKey: Boolean(openrouterKey), skillsDir, defaultSkills: DEFAULT_SKILLS, ownSkillPrefix: OWN_SKILL_PREFIX,
      googleServices: settings.googleServices?.length ? settings.googleServices : DEFAULT_GOOGLE_SERVICES, apps: settings.apps || [] };
  };
  const AFFECTS_OPENCODE = ["company", "remotionStarter", "googleClientId", "googleClientSecret", "openrouterKey", "agentModels", "agentSkills", "googleServices", "apps"];
  const MODEL_REF = /^[a-z0-9-]+\/[\w.:~/-]+$/i;
  function settingsRoute(req, res) {
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": TYPES[".json"] }).end(JSON.stringify(publicSettings()));
      return;
    }
    if (req.method !== "PUT") { res.writeHead(405).end(); return; }
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on("end", async () => {
      try {
        const next = JSON.parse(body);
        const before = JSON.stringify(AFFECTS_OPENCODE.map((k) => settings[k] ?? ""));
        for (const k of ["userName", "company", "remotionStarter", "googleClientId", "googleClientSecret", "openrouterKey"]) {
          if (typeof next[k] === "string") settings[k] = next[k].trim().slice(0, 300);
        }
        if (typeof next.autoSwitch === "boolean") settings.autoSwitch = next.autoSwitch;
        // { agentId: "provider/model" }; an empty value puts the agent back on its default
        if (next.agentModels && typeof next.agentModels === "object") {
          const picked = {};
          for (const [agent, ref] of Object.entries(next.agentModels)) {
            if (/^[a-z]+$/.test(agent) && typeof ref === "string" && MODEL_REF.test(ref)) picked[agent] = ref;
          }
          settings.agentModels = picked;
        }
        // which Google services and which sign-in apps are switched on (known names only)
        if (Array.isArray(next.googleServices)) settings.googleServices = [...new Set(next.googleServices.filter((n) => n in GOOGLE_SERVERS))];
        if (Array.isArray(next.apps)) settings.apps = [...new Set(next.apps.filter((n) => n in APP_SERVERS))];
        // { agentId: ["skill-id", ...] }; an agent left out goes back to its default list
        if (next.agentSkills && typeof next.agentSkills === "object") {
          const chosen = {};
          for (const [agent, ids] of Object.entries(next.agentSkills)) {
            if (/^[a-z]+$/.test(agent) && Array.isArray(ids)) chosen[agent] = [...new Set(ids.filter((id) => typeof id === "string" && /^[\w.:-]{1,80}$/.test(id)))].slice(0, 200);
          }
          settings.agentSkills = chosen;
        }
        fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
        writeConfig();
        const restarted = before !== JSON.stringify(AFFECTS_OPENCODE.map((k) => settings[k] ?? ""));
        if (restarted) await restartOc();
        res.writeHead(200, { "Content-Type": TYPES[".json"] }).end(JSON.stringify({ ...publicSettings(), restarted }));
      } catch {
        if (!res.headersSent) res.writeHead(400).end();
      }
    });
  }

  // Today's OpenRouter free-model requests, read with the saved key so the key stays here.
  async function openrouterRoute(req, res) {
    const send = (code, body) => res.writeHead(code, { "Content-Type": TYPES[".json"] }).end(JSON.stringify(body));
    if (!settings.openrouterKey) return send(200, { connected: false });
    try {
      const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${settings.openrouterKey}` }, signal: AbortSignal.timeout(10000) });
      if (r.status === 401 || r.status === 403) return send(200, { connected: true, valid: false });
      if (!r.ok) return send(200, { connected: true, valid: null, error: `HTTP ${r.status}` });
      const d = (await r.json()).data || {};
      const daily = d.free_model_daily_requests || null;
      send(200, { connected: true, valid: true, freeTier: d.is_free_tier ?? null, daily });
    } catch (e) {
      send(200, { connected: true, valid: null, error: String(e.message || e) });
    }
  }

  // Documents go into the project folder (attachments/) so the agent can read them with its
  // own tools; images and media are sent inline by the page instead.
  const MAX_UPLOAD = 20 * 1024 * 1024;
  function uploadRoute(req, res) {
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    const url = new URL(req.url, "http://x");
    const dir = url.searchParams.get("dir") || settings.workspace;
    const name = path.basename(url.searchParams.get("name") || "file").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 120) || "file";
    if (!path.isAbsolute(dir) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      res.writeHead(400, { "Content-Type": TYPES[".json"] }).end(JSON.stringify({ error: "project folder not found" }));
      return;
    }
    const target = path.join(dir, "attachments");
    fs.mkdirSync(target, { recursive: true });
    // never overwrite: name.ext, name (2).ext, ...
    const ext = path.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    let file = path.join(target, name);
    for (let i = 2; fs.existsSync(file); i++) file = path.join(target, `${stem} (${i})${ext}`);
    let size = 0;
    const out = fs.createWriteStream(file);
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_UPLOAD && !res.headersSent) {
        res.writeHead(413, { "Content-Type": TYPES[".json"], Connection: "close" }).end(JSON.stringify({ error: "file is over 20 MB" }));
        req.unpipe(out);
        out.destroy();
        fs.rm(file, { force: true }, () => {});
      }
    });
    req.pipe(out);
    out.on("finish", () => {
      if (res.headersSent) return;
      res.writeHead(200, { "Content-Type": TYPES[".json"] }).end(JSON.stringify({ path: file, uri: pathToFileURL(file).href, size }));
    });
  }

  const server = http.createServer((req, res) => {
    if (req.url === "/health") { res.writeHead(200).end("ok"); return; }
    if (req.url.startsWith("/disha/upload")) return uploadRoute(req, res);
    if (req.url === "/disha/settings") return settingsRoute(req, res);
    if (req.url === "/disha/openrouter") return openrouterRoute(req, res);
    if (req.url.startsWith("/api/")) return proxy(req, res);
    return serveStatic(req, res);
  });
  // A fixed port keeps the page's origin the same between launches, so what the UI
  // remembers (projects, limit hits) survives a restart. Fall back to any port if taken.
  const listen = (p) => new Promise((resolve, reject) => {
    const onError = (err) => { server.off("listening", onListening); reject(err); };
    const onListening = () => { server.off("error", onError); resolve(server.address().port); };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(p, "127.0.0.1");
  });
  let port;
  try { port = await listen(options.port ?? 0); }
  catch (e) {
    if (e.code !== "EADDRINUSE" || !options.portFallback) throw e;
    port = await listen(0);
  }

  return {
    url: `http://127.0.0.1:${port}`,
    settings: () => settings,
    async stop() {
      stopping = true;
      server.close();
      try { oc?.kill(); } catch {}
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    },
  };
}

// `node server.mjs`: dev mode and the PowerShell launcher. Fixed port, this repo's parent as the workspace.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const app = await startServer({
    port: Number(process.env.DISHA_PORT ?? 4310),
    workspace: process.env.DISHA_WORKSPACE ?? path.resolve(HERE, ".."),
    onExit: (code) => { console.error(`opencode server exited (${code})`); process.exit(1); },
  });
  console.log(`Disha on ${app.url}`);
  const stop = async () => { await app.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
