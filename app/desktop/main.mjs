// DESHA desktop app: one window, one instance, a tray icon and a Ctrl+Alt+D hotkey.
// It runs the same server as `node server.mjs`, with OpenCode bundled next to the app.
import { app, BrowserWindow, Menu, Tray, globalShortcut, shell, dialog, nativeImage } from "electron";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { startServer, findOpencode } from "../server.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOTKEY = "Control+Alt+D";
const resources = app.isPackaged ? process.resourcesPath : path.resolve(HERE, "..", "build");
const iconPath = path.join(resources, "icon.ico");

let win = null;
let tray = null;
let server = null;
let quitting = false;

// Settings, usage and chats stay in the folder the app used before it was renamed DESHA.
app.setPath("userData", path.join(app.getPath("appData"), "Disha"));

// Opening DESHA a second time brings the running window forward instead of a new one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.whenReady().then(boot);
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function toggleWindow() {
  if (win?.isVisible() && win.isFocused()) win.hide();
  else showWindow();
}

async function boot() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: "DESHA",
    icon: iconPath,
    backgroundColor: "#1f1e1d",
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(HERE, "loading.html"));

  // Links in answers open in the real browser, never inside DESHA.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (server && !url.startsWith(server.url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });

  // Closing the window keeps DESHA in the tray so the hotkey can wake it up.
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });

  tray = new Tray(fs.existsSync(iconPath) ? iconPath : nativeImage.createEmpty());
  tray.setToolTip("DESHA — Ctrl+Alt+D");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "افتح ديشا", click: showWindow },
    { type: "separator" },
    { label: "اقفل ديشا خالص", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showWindow);

  if (!globalShortcut.register(HOTKEY, toggleWindow)) console.warn(`hotkey ${HOTKEY} is taken by another app`);

  try {
    const bundled = app.isPackaged ? path.join(process.resourcesPath, "opencode", "opencode.exe") : undefined;
    const opencode = findOpencode(bundled);
    if (!opencode) throw new Error("OpenCode مش موجود. سطّبه بالأمر: npm i -g @opencode/cli");
    server = await startServer({
      dataDir: app.getPath("userData"),
      port: 47310,
      portFallback: true,
      opencode,
      onExit: (code) => {
        if (quitting) return;
        dialog.showErrorBox("DESHA", `سيرفر OpenCode وقف (${code}). افتح DESHA تاني.`);
        quitting = true;
        app.quit();
      },
    });
    await win.loadURL(server.url);
  } catch (e) {
    dialog.showErrorBox("DESHA", String(e?.message || e));
    quitting = true;
    app.quit();
  }
}

app.on("before-quit", () => { quitting = true; });
app.on("will-quit", (e) => {
  globalShortcut.unregisterAll();
  if (server) {
    e.preventDefault();
    const s = server;
    server = null;
    s.stop().finally(() => app.exit(0));
  }
});
app.on("window-all-closed", () => {}); // stays in the tray
