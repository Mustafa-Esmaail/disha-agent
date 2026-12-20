(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    app: document.querySelector(".app"),
    sessions: $("sessions"),
    newChat: $("newChat"),
    scroll: $("scroll"),
    messages: $("messages"),
    greeting: $("greeting"),
    composer: $("composer"),
    input: $("input"),
    send: $("send"),
    permissions: $("permissions"),
  };

  const AGENT_LABELS = { disha: "DESHA", video: "فيديو", marketing: "ماركتنج", vision: "رؤية", private: "خاص" };
  const PROVIDER_LABELS = { opencode: "سحابي مجاني", openrouter: "OpenRouter مجاني", ollama: "لوكال على الجهاز" };
  const TOOL_LABELS = { read: "قرا ملف", write: "كتب ملف", edit: "عدّل ملف", glob: "دوّر على ملفات", grep: "دوّر في الملفات", bash: "شغّل أمر", shell: "شغّل أمر", webfetch: "فتح صفحة", websearch: "دوّر على النت", todowrite: "قايمة مهام" };

  const state = {
    projects: [],
    project: null,
    agents: [],
    models: [],
    newModels: new Set(),
    agent: null,
    model: null,
    sessionID: null,
    sessions: [],
    messages: [],
    live: new Map(),
    busy: false,
    error: null,
  };

  // ---------- api ----------
  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) throw new Error((data && (data.message || data.error || data.name)) || `HTTP ${res.status}`);
    return data;
  }
  const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#${id}"/></svg>`;
  const agentName = (a) => AGENT_LABELS[a.id] || a.name || a.id;
  const sameModel = (a, b) => a && b && a.id === b.id && a.providerID === b.providerID;
  const modelRef = (m) => ({ id: m.modelID ?? m.id, providerID: m.providerID });

  // ---------- dropdown ----------
  function makePicker(root, { render, onPick }) {
    const btn = root.querySelector(".picker-btn");
    const menu = root.querySelector(".menu");
    let items = [];
    let active = -1;
    const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); };
    const open = () => {
      document.querySelectorAll(".menu").forEach((m) => { if (m !== menu) m.hidden = true; });
      fill();
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      active = Math.max(0, items.findIndex((it) => it.selected));
      highlight();
    };
    const highlight = () => {
      const lis = [...menu.querySelectorAll("li[data-i]")];
      lis.forEach((li) => li.classList.toggle("active", +li.dataset.i === active));
      lis.find((li) => +li.dataset.i === active)?.scrollIntoView({ block: "nearest" });
    };
    function fill() {
      items = render();
      menu.innerHTML = "";
      let lastGroup = null;
      items.forEach((it, i) => {
        if (it.group && it.group !== lastGroup) {
          lastGroup = it.group;
          const g = document.createElement("li");
          g.className = "menu-group";
          g.textContent = it.group;
          g.setAttribute("role", "presentation");
          menu.appendChild(g);
        }
        const li = document.createElement("li");
        li.dataset.i = i;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", it.selected ? "true" : "false");
        li.innerHTML = `${it.color ? '<span class="dot"></span>' : ""}<div><div class="item-name"></div>${it.desc ? '<div class="item-desc"></div>' : ""}</div>`;
        if (it.color) li.querySelector(".dot").style.background = it.color;
        li.querySelector(".item-name").textContent = it.name;
        if (it.badge) {
          const b = document.createElement("span");
          b.className = "badge-new";
          b.textContent = it.badge;
          li.querySelector(".item-name").appendChild(b);
        }
        if (it.desc) li.querySelector(".item-desc").textContent = it.desc;
        li.addEventListener("click", () => { close(); onPick(it.value); els.input.focus(); });
        menu.appendChild(li);
      });
    }
    btn.addEventListener("click", () => (menu.hidden ? open() : close()));
    btn.addEventListener("keydown", (e) => {
      if (menu.hidden) {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); open(); }
        return;
      }
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); highlight(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); highlight(); }
      else if (e.key === "Enter") { e.preventDefault(); const it = items[active]; close(); if (it) onPick(it.value); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    document.addEventListener("click", (e) => { if (!root.contains(e.target)) close(); });
    return {
      setLabel(text, color) {
        btn.querySelector(".picker-label").textContent = text;
        const dot = btn.querySelector(".dot");
        if (dot) dot.style.background = color || "var(--accent)";
      },
    };
  }

  const agentPicker = makePicker($("agentPicker"), {
    render: () => state.agents.map((a) => ({ value: a.id, name: agentName(a), desc: (a.description || "").replace(/^[^—]*—\s*/, ""), color: a.color, selected: a.id === state.agent?.id })),
    onPick: (id) => selectAgent(id),
  });
  const modelPicker = makePicker($("modelPicker"), {
    render: () => state.models.map((m) => ({ value: m, name: m.name || m.modelID || m.id, group: PROVIDER_LABELS[m.providerID] || m.providerID, badge: state.newModels.has(modelKey(modelRef(m))) ? "جديد" : "", selected: sameModel(modelRef(m), state.model) })),
    onPick: (m) => selectModel(modelRef(m)),
  });

  const hasModel = (ref) => state.models.some((m) => sameModel(modelRef(m), ref));
  // a model is gone only if its provider's list loaded and it isn't in it
  const isGone = (ref) => ref && ref.providerID !== "ollama" && state.models.some((m) => m.providerID === ref.providerID) && !hasModel(ref);
  function modelName(ref) {
    if (!ref) return "...";
    const m = state.models.find((x) => sameModel(modelRef(x), ref));
    return m?.name || ref.id;
  }
  function refreshPickers() {
    agentPicker.setLabel(state.agent ? agentName(state.agent) : "...", state.agent?.color);
    modelPicker.setLabel(modelName(state.model));
    if (typeof renderQuickStart === "function" && $("quickstart")) renderQuickStart();
  }

  async function selectAgent(id) {
    const agent = state.agents.find((a) => a.id === id);
    if (!agent) return;
    state.agent = agent;
    if (agent.model) state.model = { id: agent.model.id, providerID: agent.model.providerID };
    // free models come and go: if this agent's model left the catalog, use the first free one,
    // never for a local model: the private agent must not quietly move to the cloud
    if (isGone(state.model)) {
      const gone = state.model.id;
      const fallback = state.models.find((m) => m.providerID === "opencode") || state.models[0];
      state.model = modelRef(fallback);
      state.error = `الموديل "${gone}" مش متاح دلوقتي، فاستخدمت ${modelName(state.model)} بداله. تقدر تختار موديل تاني للإيجنت ده من الإعدادات.`;
    }
    refreshPickers();
    if (state.sessionID) {
      try {
        await api("POST", `/api/session/${state.sessionID}/agent`, { agent: agent.id });
        if (state.model) await api("POST", `/api/session/${state.sessionID}/model`, { model: state.model });
      } catch (e) { showError(e); }
    }
  }
  async function selectModel(ref) {
    state.model = ref;
    refreshPickers();
    if (state.sessionID) {
      try { await api("POST", `/api/session/${state.sessionID}/model`, { model: ref }); } catch (e) { showError(e); }
    }
  }
  function cycleAgent(step) {
    if (!state.agents.length) return;
    const i = state.agents.findIndex((a) => a.id === state.agent?.id);
    const next = state.agents[(i + step + state.agents.length) % state.agents.length];
    selectAgent(next.id);
  }

  // ---------- quick start ----------
  const QUICK_START = [
    { agent: "video", icon: "i-film", title: "فيديو برومو أو ريل", desc: "موشن جرافيك بـ Remotion", prompt: "عايز فيديو برومو مدته 15 ثانية عن " },
    { agent: "marketing", icon: "i-pen", title: "كابشن وبوستات", desc: "سوشيال، إعلانات، ترجمة", prompt: "اكتب لي 3 كابشنز لبوست عن " },
    { agent: "disha", icon: "i-code", title: "كود ومهام", desc: "ملفات المشروع، أوامر، مهام متكررة", prompt: "" },
    { agent: "vision", icon: "i-image", title: "صور وتصميمات", desc: "مراجعة تصميم أو قراية صورة", prompt: "" },
    { agent: "private", icon: "i-lock", title: "حاجة سرية", desc: "لوكال على جهازك، أبطأ", prompt: "" },
  ];
  function renderQuickStart() {
    const box = $("quickstart");
    box.innerHTML = "";
    for (const q of QUICK_START) {
      const a = state.agents.find((x) => x.id === q.agent);
      if (!a) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qs-card";
      b.setAttribute("aria-pressed", String(state.agent?.id === a.id));
      b.innerHTML = `<svg class="qs-icon" aria-hidden="true"><use href="#${q.icon}"/></svg><span class="qs-text"><span class="qs-title"></span><span class="qs-desc"></span></span>`;
      b.querySelector(".qs-title").textContent = q.title;
      b.querySelector(".qs-desc").textContent = q.desc;
      const gone = isGone(a.model);
      b.title = !a.model ? "" : gone ? "الموديل بتاعه اتشال، هيشتغل بموديل تاني" : `الموديل: ${modelName(a.model)}`;
      b.style.setProperty("--qs-color", a.color || "var(--accent)");
      b.addEventListener("click", async () => {
        await selectAgent(a.id);
        renderQuickStart();
        if (q.prompt && !els.input.value.trim()) els.input.value = q.prompt;
        autosize();
        updateSendButton();
        els.input.focus();
        els.input.setSelectionRange(els.input.value.length, els.input.value.length);
      });
      box.appendChild(b);
    }
  }

  // ---------- projects & sessions ----------
  const STORE = { added: "disha.projects.added", current: "disha.projects.current", collapsed: "disha.projects.collapsed", seenModels: "disha.models.seen" };
  const readStore = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const writeStore = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const locQuery = (dir) => `location%5Bdirectory%5D=${encodeURIComponent(dir)}`;
  const folderName = (dir) => String(dir || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || dir;
  const projectName = (p) => p.name || folderName(p.canonical);

  async function loadAgents(dir) {
    const order = ["disha", "video", "marketing", "vision", "private"];
    for (let i = 0; i < 15; i++) {
      const res = await api("GET", `/api/agent?${locQuery(dir)}`);
      const list = (res.data || []).filter((a) => !a.hidden && a.mode !== "subagent");
      // the folder's config loads a moment after the first request: wait for our agents, not just any
      if (list.some((a) => a.id === "disha") || (list.length && i >= 14)) {
        const ours = list.filter((a) => order.includes(a.id));
        state.agents = (ours.length ? ours : list).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        return;
      }
      await new Promise((r) => setTimeout(r, 400)); // a folder seen for the first time loads its config
    }
  }

  async function loadSessions() {
    try {
      const [projects, sessions] = await Promise.all([api("GET", "/api/project"), api("GET", "/api/session?limit=200&order=desc")]);
      state.sessions = (sessions.data || []).filter((s) => !s.parentID && !s.time?.archived);
      const used = new Set(state.sessions.map((s) => s.projectID));
      const added = new Set(readStore(STORE.added, []));
      state.projects = (Array.isArray(projects) ? projects : projects?.data || [])
        .filter((p) => !p.time?.archived && (used.has(p.id) || added.has(p.id) || p.id === state.project?.id))
        .sort((a, b) => (b.time?.active ?? 0) - (a.time?.active ?? 0));
      const fresh = state.project && state.projects.find((p) => p.id === state.project.id);
      if (fresh) state.project = fresh;
      renderSessions();
    } catch (e) { console.warn(e); }
  }

  function renderSessions() {
    els.sessions.innerHTML = "";
    const collapsed = new Set(readStore(STORE.collapsed, []));
    for (const p of state.projects) {
      const isCurrent = p.id === state.project?.id;
      const open = !collapsed.has(p.id);
      const group = document.createElement("div");
      group.className = "project" + (isCurrent ? " current" : "");

      const head = document.createElement("div");
      head.className = "project-head";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "project-toggle";
      toggle.setAttribute("aria-expanded", String(open));
      toggle.title = p.canonical;
      toggle.innerHTML = `<span class="chev" aria-hidden="true">${open ? "▾" : "◂"}</span><span class="project-name"></span>`;
      toggle.querySelector(".project-name").textContent = projectName(p);
      toggle.addEventListener("click", () => {
        if (open) collapsed.add(p.id); else collapsed.delete(p.id);
        writeStore(STORE.collapsed, [...collapsed]);
        renderSessions();
      });
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "icon-btn";
      rename.title = "غيّر اسم المشروع";
      rename.setAttribute("aria-label", "غيّر اسم المشروع");
      rename.innerHTML = icon("i-pen");
      rename.addEventListener("click", () => renameProject(p));
      const add = document.createElement("button");
      add.type = "button";
      add.className = "icon-btn";
      add.title = "محادثة جديدة في المشروع ده";
      add.setAttribute("aria-label", "محادثة جديدة في المشروع ده");
      add.textContent = "＋";
      add.addEventListener("click", () => switchProject(p, true));
      head.append(toggle, rename, add);
      group.appendChild(head);

      if (open) {
        const list = document.createElement("div");
        list.className = "project-sessions";
        const mine = state.sessions.filter((s) => s.projectID === p.id);
        if (!mine.length) {
          const empty = document.createElement("div");
          empty.className = "project-empty";
          empty.textContent = "مفيش محادثات لسه";
          list.appendChild(empty);
        }
        for (const s of mine) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "session-item";
          b.textContent = s.title || "محادثة جديدة";
          b.title = b.textContent;
          if (s.id === state.sessionID) b.setAttribute("aria-current", "true");
          b.addEventListener("click", () => openSession(s.id));
          list.appendChild(b);
        }
        group.appendChild(list);
      }
      els.sessions.appendChild(group);
    }
  }

  async function switchProject(p, startNewChat) {
    const changed = p.id !== state.project?.id;
    state.project = p;
    writeStore(STORE.current, { id: p.id, canonical: p.canonical });
    if (changed) {
      try {
        await loadAgents(p.canonical);
        const keep = state.agents.find((a) => a.id === state.agent?.id) || state.agents[0];
        state.agent = keep || null;
        if (keep?.model) state.model = { id: keep.model.id, providerID: keep.model.providerID };
        refreshPickers();
      } catch (e) { showError(e); }
    }
    if (startNewChat) newChat();
    else renderSessions();
  }

  async function renameProject(p) {
    const name = window.prompt("اسم المشروع:", projectName(p));
    if (name == null || !name.trim()) return;
    try { await api("PATCH", `/api/project/${p.id}`, { name: name.trim() }); await loadSessions(); }
    catch (e) { showError(e); }
  }

  async function openSession(id) {
    const s = state.sessions.find((x) => x.id === id);
    const p = s && state.projects.find((x) => x.id === s.projectID);
    if (p && p.id !== state.project?.id) await switchProject(p, false);
    state.sessionID = id;
    state.live.clear();
    state.error = null;
    els.permissions.innerHTML = "";
    if (s?.agent) { const a = state.agents.find((x) => x.id === s.agent); if (a) state.agent = a; }
    if (s?.model) state.model = { id: s.model.id, providerID: s.model.providerID };
    refreshPickers();
    renderSessions();
    await loadMessages();
    state.busy = !!(s && s.time?.busy && (!s.time.idle || s.time.busy > s.time.idle));
    renderAll();
    scrollToBottom(true);
    loadPermissions();
  }
  function newChat() {
    state.sessionID = null;
    state.messages = [];
    state.live.clear();
    state.busy = false;
    state.error = null;
    els.permissions.innerHTML = "";
    renderSessions();
    renderAll();
    els.input.focus();
  }

  // ---------- folder picker ----------
  const picker = { dialog: $("projectDialog"), path: $("folderPath"), list: $("folderList"), name: $("projectName"), roots: $("folderRoots"), current: null };

  async function listFolder(dir) {
    const res = await api("GET", `/api/fs/list?${locQuery(dir)}`);
    return (res.data || []).filter((e) => e.type === "directory" && !/^\$|^System Volume Information/i.test(e.path)).map((e) => e.path.replace(/[\\/]+$/, ""));
  }
  async function browse(dir) {
    if (/^[A-Za-z]:$/.test(dir)) dir += "\\"; // "E:" alone means E's current folder on Windows, not its root
    picker.list.innerHTML = '<li class="folder-empty">بيحمّل...</li>';
    try {
      const folders = await listFolder(dir);
      picker.current = dir;
      picker.path.value = dir;
      picker.name.value = folderName(dir);
      picker.list.innerHTML = "";
      const parent = dir.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
      if (parent && parent !== dir.replace(/[\\/]+$/, "") && !/^[A-Za-z]:$/.test(dir.replace(/[\\/]+$/, ""))) folders.unshift("..");
      if (!folders.length) picker.list.innerHTML = '<li class="folder-empty">مفيش فولدرات جوه ده</li>';
      for (const f of folders) {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.className = "folder-item";
        b.innerHTML = icon(f === ".." ? "i-back" : "i-folder") + "<span></span>";
        b.querySelector("span").textContent = f === ".." ? "رجوع" : f;
        b.addEventListener("click", () => {
          const base = dir.replace(/[\\/]+$/, "");
          browse(f === ".." ? (/^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent) : `${base}\\${f}`);
        });
        li.appendChild(b);
        picker.list.appendChild(li);
      }
    } catch (e) {
      picker.list.innerHTML = "";
      const li = document.createElement("li");
      li.className = "folder-empty";
      li.textContent = "مش قادر أفتح الفولدر ده: " + (e.message || e);
      picker.list.appendChild(li);
    }
  }
  async function openProjectDialog() {
    picker.roots.innerHTML = "";
    const letters = ["C", "D", "E", "F", "G", "H"];
    const found = await Promise.all(letters.map((d) => listFolder(`${d}:\\`).then(() => true, () => false)));
    const roots = letters.filter((_, i) => found[i]).map((d) => `${d}:\\`);
    for (const root of roots) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "root-btn";
      b.textContent = root.slice(0, 2);
      b.addEventListener("click", () => browse(root));
      picker.roots.appendChild(b);
    }
    picker.dialog.showModal();
    const fallback = settings.workspace || roots[0] || "C:\\";
    browse(state.project?.canonical ? state.project.canonical.replace(/[\\/][^\\/]*$/, "") || fallback : fallback);
  }
  async function addProject() {
    const dir = picker.current;
    if (!dir) return;
    try {
      const loc = await api("GET", `/api/location?${locQuery(dir)}`);
      const id = loc?.project?.id;
      if (!id) throw new Error("OpenCode مرجّعش مشروع للفولدر ده");
      const name = picker.name.value.trim();
      if (name) await api("PATCH", `/api/project/${id}`, { name });
      writeStore(STORE.added, [...new Set([...readStore(STORE.added, []), id])]);
      picker.dialog.close();
      await loadSessions();
      const p = state.projects.find((x) => x.id === id) || { id, canonical: loc.project.canonical || dir, name, time: {} };
      await switchProject(p, true);
    } catch (e) { picker.dialog.close(); showError(e); }
  }
  picker.path.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const v = picker.path.value.trim().replace(/^"|"$/g, ""); if (v) browse(v); }
  });
  $("addProject").addEventListener("click", openProjectDialog);
  $("folderChoose").addEventListener("click", addProject);
  $("folderCancel").addEventListener("click", () => picker.dialog.close());

  // ---------- messages ----------
  async function loadMessages() {
    if (!state.sessionID) return;
    const sid = state.sessionID;
    const all = [];
    let cursor = null;
    for (let page = 0; page < 20; page++) {
      const q = cursor ? `cursor=${encodeURIComponent(cursor)}` : "order=asc";
      const res = await api("GET", `/api/session/${sid}/message?limit=100&${q}`);
      all.push(...(res.data || []));
      cursor = res.cursor?.next;
      if (!cursor || !(res.data || []).length) break;
    }
    if (sid !== state.sessionID) return;
    state.messages = all;
    for (const m of all) state.live.delete(m.id);
  }
  let reloadTimer = null;
  function reloadSoon() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => { try { await loadMessages(); renderAll(); } catch (e) { console.warn(e); } }, 150);
  }

  function liveEntry(id, data) {
    if (!state.live.has(id)) state.live.set(id, { id, type: "assistant", agent: data?.agent, model: data?.model, content: [], _live: true });
    return state.live.get(id);
  }
  function livePart(entry, kind, key) {
    let part = entry.content.find((p) => p.type === kind && p._key === key);
    if (!part) { part = { type: kind, _key: key, text: "" }; entry.content.push(part); }
    return part;
  }

  function onEvent(e) {
    const d = e.data || {};
    if (e.type === "session.renamed" || e.type === "session.created") { loadSessions(); }
    if (d.sessionID !== state.sessionID) return;
    const t = e.type;
    if (/permission|form/.test(t)) loadPermissions();
    switch (t) {
      case "session.execution.started": state.busy = true; state.error = null; break;
      case "session.step.started": liveEntry(d.assistantMessageID, d); break;
      case "session.reasoning.delta": livePart(liveEntry(d.assistantMessageID), "reasoning", "r" + (d.ordinal ?? 0)).text += d.delta || ""; break;
      case "session.text.delta": livePart(liveEntry(d.assistantMessageID), "text", "t" + (d.ordinal ?? 0)).text += d.delta || ""; break;
      case "session.tool.input.started": {
        const entry = liveEntry(d.assistantMessageID);
        entry.content.push({ type: "tool", id: d.id, name: d.name, state: { status: "running" } });
        break;
      }
      case "session.tool.called":
      case "session.tool.success":
      case "session.tool.failed":
      case "session.tool.error": {
        const entry = liveEntry(d.assistantMessageID);
        const tool = entry.content.find((p) => p.type === "tool" && p.id === d.id);
        if (tool) {
          if (d.input) tool.state.input = d.input;
          if (t === "session.tool.success") { tool.state.status = "completed"; tool.state.content = d.content; }
          if (t === "session.tool.failed" || t === "session.tool.error") { tool.state.status = "error"; tool.state.error = d.error || d.message; }
        }
        break;
      }
      case "session.step.ended": reloadSoon(); break;
      case "session.execution.succeeded":
      case "session.execution.interrupted":
        state.busy = false; reloadSoon(); loadSessions(); break;
      case "session.execution.failed": {
        state.busy = false;
        const msg = String(d.error?.message || d.message || d.error || "");
        if (isLimitError(msg)) {
          onLimit(msg);
        } else {
          state.error = msg || "حصلت مشكلة والرد موقف.";
        }
        reloadSoon(); break;
      }
      default: return;
    }
    scheduleRender();
  }

  // ---------- rendering ----------
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; renderAll(); });
  }

  function agentColor(id) { return state.agents.find((a) => a.id === id)?.color || "var(--accent)"; }
  function agentLabel(id) { const a = state.agents.find((x) => x.id === id); return a ? agentName(a) : AGENT_LABELS[id] || id || "DESHA"; }

  function toolSummary(input) {
    if (!input) return "";
    return input.command || input.path || input.filePath || input.pattern || input.url || input.query || "";
  }

  function renderPart(part) {
    if (part.type === "text") {
      const div = document.createElement("div");
      div.className = "md";
      div.innerHTML = window.renderMarkdown(part.text);
      return div;
    }
    if (part.type === "reasoning") {
      if (!part.text?.trim()) return null;
      const det = document.createElement("details");
      det.className = "thinking";
      det.innerHTML = `<summary>${icon("i-sparkle")} بيفكّر</summary><div class="thinking-text"></div>`;
      det.querySelector(".thinking-text").textContent = part.text;
      return det;
    }
    if (part.type === "tool") {
      const st = part.state || {};
      const status = st.status === "completed" ? "done" : st.status === "error" ? "error" : "running";
      const det = document.createElement("details");
      det.className = "tool";
      const label = TOOL_LABELS[part.name] || "استخدم أداة";
      det.innerHTML = `<summary><span class="tool-state ${status}"></span><span></span><span class="tool-name" dir="ltr"></span></summary><pre></pre>`;
      det.querySelector("summary span:nth-child(2)").textContent = label;
      det.querySelector(".tool-name").textContent = [part.name, toolSummary(st.input)].filter(Boolean).join(" · ");
      const output = Array.isArray(st.content) ? st.content.map((c) => c.text || "").join("\n") : "";
      det.querySelector("pre").textContent = [st.input ? JSON.stringify(st.input, null, 2) : "", output, st.error ? String(st.error?.message || st.error) : ""].filter(Boolean).join("\n\n— — —\n\n");
      return det;
    }
    return null;
  }

  function renderAll() {
    const atBottom = els.scroll.scrollHeight - els.scroll.scrollTop - els.scroll.clientHeight < 80;
    const list = [...state.messages, ...[...state.live.values()].filter((l) => !state.messages.some((m) => m.id === l.id))];
    els.app.classList.toggle("has-chat", list.length > 0 || state.busy);
    els.messages.innerHTML = "";
    let group = null;
    for (const m of list) {
      if (m.type === "user") {
        group = null;
        const div = document.createElement("div");
        div.className = "msg-user";
        div.dir = "auto";
        // hide the "[ملف مرفق: path]" lines we add for the agent; the chips show them instead
        div.textContent = (m.text ?? m.payload?.text ?? "").replace(/\n*\[ملف مرفق: [^\]]+\]/g, "").trim();
        const used = m.skills || [];
        if (used.length) {
          const row = document.createElement("div");
          row.className = "msg-files";
          for (const k of used) {
            const chip = document.createElement("span");
            chip.className = "attach-chip skill-chip";
            chip.innerHTML = icon("i-book") + "<span></span>";
            chip.querySelector("span").textContent = k.name || k.id;
            row.appendChild(chip);
          }
          div.appendChild(row);
        }
        const files = m.files || [];
        if (files.length) {
          const row = document.createElement("div");
          row.className = "msg-files";
          for (const f of files) row.appendChild(messageFile(f));
          div.appendChild(row);
        }
        els.messages.appendChild(div);
      } else if (m.type === "assistant") {
        if (!group) {
          const wrap = document.createElement("div");
          wrap.className = "msg-assistant";
          wrap.innerHTML = `<img class="msg-avatar" src="logo.png" alt=""><div class="msg-body"><div class="msg-meta"><span class="dot"></span><span class="who"></span></div></div>`;
          wrap.querySelector(".dot").style.background = agentColor(m.agent);
          wrap.querySelector(".who").textContent = `${agentLabel(m.agent)}${m.model ? " · " + modelName(m.model) : ""}`;
          els.messages.appendChild(wrap);
          group = wrap.querySelector(".msg-body");
        }
        for (const p of m.content || []) { const node = renderPart(p); if (node) group.appendChild(node); }
        if (m.error) { const err = document.createElement("div"); err.className = "error-box"; err.textContent = m.error.message || String(m.error); group.appendChild(err); }
      } else if (m.type === "idle" && m.outcome === "failed") {
        group = null;
      }
    }
    if (state.busy) {
      const typing = document.createElement("div");
      typing.className = "typing";
      typing.innerHTML = "<span></span><span></span><span></span>";
      if (group) group.appendChild(typing);
      else {
        const wrap = document.createElement("div");
        wrap.className = "msg-assistant";
        wrap.innerHTML = `<img class="msg-avatar" src="logo.png" alt=""><div class="msg-body"></div>`;
        wrap.querySelector(".msg-body").appendChild(typing);
        els.messages.appendChild(wrap);
      }
    }
    if (state.error) {
      const err = document.createElement("div");
      err.className = "error-box";
      err.textContent = String(state.error);
      // an action only belongs to the error it was made for
      if (state.errorAction?.for === state.error) {
        const row = document.createElement("div");
        row.className = "error-actions";
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn";
        b.textContent = state.errorAction.label;
        b.addEventListener("click", state.errorAction.run);
        row.appendChild(b);
        err.appendChild(row);
      }
      els.messages.appendChild(err);
    }
    updateSendButton();
    if (atBottom) scrollToBottom();
  }
  function scrollToBottom(force) {
    requestAnimationFrame(() => { els.scroll.scrollTop = els.scroll.scrollHeight; });
  }
  function showError(e) {
    state.error = e?.message || String(e);
    renderAll();
  }

  // ---------- permissions & questions ----------
  // Disha waits on these, so they must always be shown: permission requests and question forms.
  let pendingTimer = null;
  function watchPending() {
    clearInterval(pendingTimer);
    pendingTimer = setInterval(() => { if (state.busy) loadPermissions(); }, 3000);
  }

  async function loadPermissions() {
    if (!state.sessionID) return;
    const sid = state.sessionID;
    try {
      const [perms, forms] = await Promise.all([
        api("GET", `/api/session/${sid}/permission`).catch(() => ({ data: [] })),
        api("GET", `/api/session/${sid}/form`).catch(() => ({ data: [] })),
      ]);
      if (sid !== state.sessionID) return;
      const shown = new Set([...els.permissions.children].map((n) => n.dataset.id));
      const wanted = new Set([...(perms.data || []), ...(forms.data || [])].map((x) => x.id));
      for (const node of [...els.permissions.children]) if (!wanted.has(node.dataset.id)) node.remove();
      for (const p of perms.data || []) if (!shown.has(p.id)) els.permissions.appendChild(permissionCard(p));
      for (const f of forms.data || []) if (!shown.has(f.id)) els.permissions.appendChild(formCard(f));
    } catch (e) { console.warn("pending", e); }
  }

  function permissionCard(p) {
    const box = document.createElement("div");
    box.className = "permission";
    box.dataset.id = p.id;
    box.innerHTML = `<strong>ديشا محتاج إذنك</strong><pre></pre><div class="permission-actions"><button type="button" class="primary" data-d="once">اسمح مرة</button><button type="button" data-d="always">اسمح دايمًا</button><button type="button" data-d="reject">ارفض</button></div>`;
    box.querySelector("pre").textContent = [p.message, `${p.action}: ${(p.resources || []).join(", ")}`].filter(Boolean).join("\n");
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", async () => {
      try { await api("POST", `/api/session/${state.sessionID}/permission/${p.id}/reply`, { decision: b.dataset.d }); box.remove(); }
      catch (e) { showError(e); }
    }));
    return box;
  }

  function formCard(f) {
    const box = document.createElement("form");
    box.className = "permission question";
    box.dataset.id = f.id;
    const title = document.createElement("strong");
    title.textContent = !f.title || /^questions?$/i.test(f.title) ? "ديشا عنده سؤال" : f.title;
    box.appendChild(title);
    const answer = {};
    const fields = (f.fields || []).filter((x) => !x.hidden);

    for (const field of fields) {
      const wrap = document.createElement("div");
      wrap.className = "q-field";
      if (field.title && (fields.length > 1 || field.title !== f.title)) {
        const t = document.createElement("div");
        t.className = "q-title";
        t.textContent = field.title;
        wrap.appendChild(t);
      }
      if (field.description) {
        const d = document.createElement("div");
        d.className = "q-desc";
        d.textContent = field.description;
        wrap.appendChild(d);
      }
      const options = field.options || [];
      if (field.type === "external") {
        const d = document.createElement("div");
        d.className = "q-desc";
        d.textContent = field.url;
        wrap.appendChild(d);
      } else if (field.type === "boolean" || (field.type === "string" && options.length)) {
        const opts = field.type === "boolean" ? [{ value: true, label: "أيوه" }, { value: false, label: "لأ" }] : options;
        const row = document.createElement("div");
        row.className = "q-options";
        for (const o of opts) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "q-option";
          b.textContent = o.label;
          if (o.description) b.title = o.description;
          b.addEventListener("click", () => {
            answer[field.key] = o.value;
            row.querySelectorAll(".q-option").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
            if (fields.length === 1) submit();
          });
          row.appendChild(b);
        }
        wrap.appendChild(row);
        if (field.type === "string" && field.custom !== false) {
          const input = document.createElement("input");
          input.className = "q-input";
          input.placeholder = "أو اكتب إجابتك...";
          input.addEventListener("input", () => { if (input.value.trim()) answer[field.key] = input.value.trim(); });
          wrap.appendChild(input);
        }
      } else if (field.type === "multiselect") {
        answer[field.key] = [...(field.default || [])];
        const row = document.createElement("div");
        row.className = "q-options";
        for (const o of options) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "q-option";
          b.textContent = o.label;
          b.setAttribute("aria-pressed", String(answer[field.key].includes(o.value)));
          b.addEventListener("click", () => {
            const list = answer[field.key];
            const i = list.indexOf(o.value);
            if (i >= 0) list.splice(i, 1); else list.push(o.value);
            b.setAttribute("aria-pressed", String(i < 0));
          });
          row.appendChild(b);
        }
        wrap.appendChild(row);
      } else {
        const input = document.createElement("input");
        input.className = "q-input";
        input.type = field.type === "number" || field.type === "integer" ? "number" : "text";
        input.placeholder = field.placeholder || "اكتب إجابتك...";
        if (field.default != null) { input.value = field.default; answer[field.key] = field.default; }
        input.addEventListener("input", () => {
          answer[field.key] = input.type === "number" ? Number(input.value) : input.value;
        });
        wrap.appendChild(input);
      }
      box.appendChild(wrap);
    }

    const actions = document.createElement("div");
    actions.className = "permission-actions";
    actions.innerHTML = `<button type="submit" class="primary">ابعت</button><button type="button" data-skip>تخطّي</button>`;
    box.appendChild(actions);

    async function submit() {
      try {
        await api("POST", `/api/session/${state.sessionID}/form/${f.id}/reply`, { answer });
        box.remove();
      } catch (e) { showError(e); }
    }
    box.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
    actions.querySelector("[data-skip]").addEventListener("click", async () => {
      try {
        await api("DELETE", `/api/session/${state.sessionID}/form/${f.id}?message=${encodeURIComponent("المستخدم تخطّى السؤال، كمّل باختيارك الأنسب.")}`);
        box.remove();
      } catch (e) { showError(e); }
    });
    return box;
  }

  // ---------- composer ----------
  function updateSendButton() {
    const empty = !els.input.value.trim() && !attachments.length && !pendingSkills.length;
    els.send.classList.toggle("stop", state.busy && empty);
    els.send.setAttribute("aria-label", state.busy && empty ? "إيقاف" : "إرسال");
    els.send.innerHTML = state.busy && empty
      ? '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    els.send.disabled = !state.busy && empty;
  }
  function autosize() {
    els.input.style.height = "auto";
    els.input.style.height = Math.min(els.input.scrollHeight, 220) + "px";
  }

  async function send() {
    let text = els.input.value.trim();
    const pending = [...attachments];
    const chosenSkills = [...pendingSkills];
    if (!text && !pending.length && !chosenSkills.length) {
      if (state.busy && state.sessionID) { try { await api("POST", `/api/session/${state.sessionID}/interrupt`); } catch (e) { showError(e); } }
      return;
    }
    if (pending.some((a) => a.status === "uploading")) { showError(new Error("استنى لحد ما الملفات تخلص رفع.")); return; }
    if (!text && pending.length) text = pending.length === 1 ? "اتفضل الملف ده." : "اتفضل الملفات دي.";
    if (!text) text = "اتفضل، استخدم السكيل دي.";
    autoSwitches = 0;
    els.input.value = "";
    autosize();
    state.error = null;
    try {
      await ensureModelSees(pending);
      if (!state.sessionID) {
        const res = await api("POST", "/api/session", { agent: state.agent?.id ?? null, model: state.model ?? null, location: state.project ? { directory: state.project.canonical } : null });
        state.sessionID = res.data.id;
        state.messages = [];
        loadSessions();
      }
      // documents were saved in the project: tell the agent where, so it reads them with its tools
      const docs = pending.filter((a) => a.path);
      const fullText = docs.length ? `${text}\n\n${docs.map((d) => `[ملف مرفق: ${d.path}]`).join("\n")}` : text;
      const files = pending.map((a) => ({ uri: a.uri, name: a.name }));
      pendingSkills = [];
      clearAttachments();
      state.messages.push({ id: "pending-" + Date.now(), type: "user", text: fullText, files: pending.map((a) => ({ name: a.name, mime: a.mime, preview: a.preview })), skills: chosenSkills });
      state.busy = true;
      renderAll();
      scrollToBottom(true);
      const body = { text: fullText };
      if (files.length) body.files = files;
      if (chosenSkills.length) body.skills = chosenSkills.map((k) => ({ id: k.id }));
      await api("POST", `/api/session/${state.sessionID}/prompt`, body);
    } catch (e) {
      state.busy = false;
      showError(e);
    }
  }

  // A file shown inside a sent message: images as thumbnails, everything else as a chip.
  function messageFile(f) {
    const mime = f.mime || "";
    const src = f.preview || (mime.startsWith("image/") && f.data ? `data:${mime};base64,${f.data}` : "");
    if (src) {
      const img = document.createElement("img");
      img.className = "msg-image";
      img.src = src;
      img.alt = f.name || "";
      return img;
    }
    const chip = document.createElement("span");
    chip.className = "attach-chip";
    chip.textContent = `${fileIcon(mime)} ${f.name || "ملف"}`;
    return chip;
  }

  // ---------- when a model hits its limit ----------
  // The user picks the model. On a limit, Disha offers the next free model that is not itself
  // limited lately; with "auto switch" on in Settings it moves and continues by itself.
  let autoSwitches = 0;
  const RECENT_LIMIT = 60 * 60e3;
  function nextModel() {
    const limits = readStore(LIMITS_KEY, {});
    const has = (state.models.find((m) => sameModel(modelRef(m), state.model))?.capabilities?.input) || ["text"];
    const ok = state.models.filter((m) => {
      const ref = modelRef(m);
      if (sameModel(ref, state.model) || m.providerID === "ollama") return false;
      if (m.capabilities && m.capabilities.tools === false) return false;
      const hit = limits[modelKey(ref)];
      return !(hit && Date.now() - hit.at < RECENT_LIMIT);
    });
    // prefer the one that can do most of what the current model does (images, files...);
    // the sort is stable, so the catalog order (OpenCode first) breaks ties
    const shared = (m) => has.filter((k) => (m.capabilities?.input || ["text"]).includes(k)).length;
    return ok.sort((x, y) => shared(y) - shared(x))[0];
  }
  async function continueWith(m) {
    await selectModel(modelRef(m));
    state.error = null;
    state.messages.push({ id: "pending-" + Date.now(), type: "user", text: "كمّل" });
    state.busy = true;
    renderAll();
    scrollToBottom(true);
    try {
      await api("POST", `/api/session/${state.sessionID}/prompt`, { text: "كمّل الرد على رسالتي اللي فاتت (الموديل اللي قبلك وصل للحد)." });
    } catch (e) { state.busy = false; showError(e); }
  }
  function onLimit(msg) {
    const was = modelName(state.model);
    recordLimit(state.model, msg);
    const alt = nextModel();
    // the agent that uses a local model never moves to the cloud on its own
    if (alt && settings.autoSwitch && state.model?.providerID !== "ollama" && autoSwitches < 2) {
      autoSwitches++;
      continueWith(alt);
      return;
    }
    state.error = alt
      ? `${was} وصل للحد بتاعه دلوقتي. تقدر تكمّل بـ ${alt.name || alt.id}، أو تختار موديل تاني من القايمة.`
      : `${was} وصل للحد بتاعه دلوقتي، وكل الموديلات التانية وصلت للحد في آخر ساعة. استنى شوية وجرّب تاني.`;
    state.errorAction = alt ? { for: state.error, label: `كمّل بـ ${alt.name || alt.id}`, run: () => continueWith(alt) } : null;
  }

  // ---------- attachments ----------
  // Images, audio and video go inline (data: URL) so the model sees them. Everything else is
  // saved to <project>/attachments/ and attached as a file: URL the agent can open.
  const MAX_FILE = 20 * 1024 * 1024;
  const INLINE = /^(image|audio|video)\//;
  let attachments = [];
  let pendingSkills = []; // skills picked with "/" for the next message: [{ id, name }]
  const fileInput = $("fileInput");
  $("attachBtn").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });

  const composerBox = $("composerBox");
  ["dragenter", "dragover"].forEach((t) => document.addEventListener(t, (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    composerBox.classList.add("dropping");
  }));
  ["dragleave", "drop"].forEach((t) => document.addEventListener(t, (e) => {
    if (t === "dragleave" && e.relatedTarget) return;
    composerBox.classList.remove("dropping");
  }));
  document.addEventListener("drop", (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });
  els.input.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files.map((f, i) => (f.name && f.name !== "image.png") ? f : new File([f], `screenshot-${Date.now()}-${i + 1}.${(f.type.split("/")[1] || "png")}`, { type: f.type })));
  });

  const readDataUrl = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

  async function addFiles(list) {
    // copy first: a FileList from the input empties when the input is reset
    for (const file of [...list]) {
      if (file.size > MAX_FILE) { showError(new Error(`"${file.name}" أكبر من 20 ميجا.`)); continue; }
      const a = { id: crypto.randomUUID(), name: file.name || "file", mime: file.type || "application/octet-stream", size: file.size, status: "uploading" };
      attachments.push(a);
      renderAttachments();
      try {
        if (INLINE.test(a.mime)) {
          a.uri = await readDataUrl(file);
          if (a.mime.startsWith("image/")) a.preview = a.uri;
        } else {
          const dir = state.project?.canonical || settings.workspace || "";
          const res = await fetch(`/disha/upload?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(a.name)}`, { method: "POST", body: file });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          a.uri = data.uri;
          a.path = data.path;
        }
        a.status = "ready";
      } catch (e) {
        attachments = attachments.filter((x) => x !== a);
        showError(new Error(`مش قادر أرفع "${a.name}": ${e.message || e}`));
      }
      renderAttachments();
    }
    els.input.focus();
    updateSendButton();
  }

  function clearAttachments() { attachments = []; renderAttachments(); }

  function fileIcon(mime) {
    if (mime.startsWith("image/")) return "i-image";
    if (mime.startsWith("video/")) return "i-film";
    if (mime.startsWith("audio/")) return "i-music";
    if (mime.includes("pdf")) return "i-file";
    if (/sheet|excel|csv/.test(mime)) return "i-table";
    return "i-file";
  }

  function renderAttachments() {
    const box = $("attachments");
    box.hidden = !attachments.length && !pendingSkills.length;
    box.innerHTML = "";
    for (const k of pendingSkills) {
      const chip = document.createElement("div");
      chip.className = "attach-chip skill-chip";
      chip.innerHTML = `<span class="attach-icon" aria-hidden="true">${icon("i-book")}</span><span class="attach-name"></span><button type="button" class="attach-remove">×</button>`;
      chip.querySelector(".attach-name").textContent = k.name || k.id;
      const x = chip.querySelector(".attach-remove");
      x.setAttribute("aria-label", `شيل ${k.name || k.id}`);
      x.addEventListener("click", () => { pendingSkills = pendingSkills.filter((y) => y !== k); renderAttachments(); updateSendButton(); });
      box.appendChild(chip);
    }
    for (const a of attachments) {
      const chip = document.createElement("div");
      chip.className = "attach-chip" + (a.status === "uploading" ? " uploading" : "");
      if (a.preview) {
        const img = document.createElement("img");
        img.src = a.preview;
        img.alt = "";
        chip.appendChild(img);
      } else {
        const i = document.createElement("span");
        i.className = "attach-icon";
        i.innerHTML = icon(fileIcon(a.mime));
        chip.appendChild(i);
      }
      const name = document.createElement("span");
      name.className = "attach-name";
      name.textContent = a.status === "uploading" ? `${a.name} ...` : a.name;
      name.title = a.path || a.name;
      chip.appendChild(name);
      const x = document.createElement("button");
      x.type = "button";
      x.className = "attach-remove";
      x.setAttribute("aria-label", `شيل ${a.name}`);
      x.textContent = "×";
      x.addEventListener("click", () => { attachments = attachments.filter((y) => y !== a); renderAttachments(); updateSendButton(); });
      chip.appendChild(x);
      box.appendChild(chip);
    }
  }

  // If the chosen model can't see what's attached, move to an agent whose model can.
  async function ensureModelSees(list) {
    const kinds = new Set(list.filter((a) => INLINE.test(a.mime)).map((a) => a.mime.split("/")[0]));
    if (!kinds.size) return;
    const caps = (ref) => state.models.find((m) => sameModel(modelRef(m), ref))?.capabilities?.input || [];
    if ([...kinds].every((k) => caps(state.model).includes(k))) return;
    const agent = state.agents.find((a) => a.model && [...kinds].every((k) => caps(a.model).includes(k)));
    if (!agent) throw new Error("مفيش موديل عندك بيفهم نوع الملف ده.");
    await selectAgent(agent.id);
  }

  els.composer.addEventListener("submit", (e) => { e.preventDefault(); send(); });
  els.input.addEventListener("input", () => { autosize(); updateSendButton(); });
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && e.shiftKey && !e.target.closest?.(".menu")) { e.preventDefault(); cycleAgent(1); }
  });
  els.newChat.addEventListener("click", newChat);

  // ---------- events ----------
  function connectEvents() {
    const es = new EventSource("/api/event");
    es.onmessage = (msg) => { try { onEvent(JSON.parse(msg.data)); } catch {} };
    es.onerror = () => { es.close(); setTimeout(connectEvents, 2000); };
  }

  // ---------- start ----------
  async function waitForServer() {
    for (let i = 0; i < 180; i++) {
      try { await api("GET", "/api/info"); return; } catch {
        if (i === 2) els.greeting.textContent = "DESHA بيصحى...";
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    throw new Error("سيرفر ديشا مش راضي يشتغل.");
  }

  // ---------- usage ----------
  // Free OpenCode models publish no quota, so limits are learned: each time a model refuses
  // with a rate-limit error, Disha records when, and the Usage tab shows it.
  const LIMITS_KEY = "disha.limits";
  const isLimitError = (msg) => /\b429\b|rate.?limit|too many requests|quota|usage limit|limit (reached|exceeded)/i.test(msg);
  const modelKey = (ref) => ref ? `${ref.providerID}/${ref.id}` : "";
  function recordLimit(ref, message) {
    if (!ref) return;
    const all = readStore(LIMITS_KEY, {});
    all[modelKey(ref)] = { at: Date.now(), message: message.slice(0, 300) };
    writeStore(LIMITS_KEY, all);
  }
  const fmtNum = (n) => new Intl.NumberFormat("ar-EG", { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n || 0);
  const fmtWhen = (ms) => new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
  function fmtAgo(ms) {
    const min = Math.round((Date.now() - ms) / 60000);
    if (min < 1) return "من دقيقة";
    if (min < 60) return `من ${fmtNum(min)} دقيقة`;
    const h = Math.round(min / 60);
    if (h < 24) return `من ${fmtNum(h)} ساعة`;
    return fmtWhen(ms);
  }

  // Usage and Tools are full pages that replace the chat until "back" is pressed.
  function showPage(id) {
    for (const p of ["usageView", "toolsView", "skillsView", "tasksView"]) $(p).hidden = p !== id;
    document.querySelector(".app").classList.toggle("show-usage", Boolean(id));
    if (!id) els.input.focus();
  }
  let usageDays = 1;
  function openUsage() { showPage("usageView"); loadUsage(); }
  $("openUsage").addEventListener("click", openUsage);
  $("closeUsage").addEventListener("click", () => showPage(null));
  els.newChat.addEventListener("click", () => showPage(null));
  document.querySelectorAll(".usage-range button").forEach((b) => b.addEventListener("click", () => {
    usageDays = Number(b.dataset.days);
    document.querySelectorAll(".usage-range button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    loadUsage();
  }));

  async function loadUsage() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (usageDays - 1));
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const loc = state.project?.canonical ? `&${locQuery(state.project.canonical)}` : "";
    $("usageCards").innerHTML = `<p class="usage-note">بيحمّل...</p>`;
    try {
      const [stats, limits, openrouter] = await Promise.all([
        api("GET", `/api/experimental/session/stats?from=${start.getTime()}&to=${Date.now()}&timezone=${encodeURIComponent(tz)}&tools=summary`),
        api("GET", `/api/experimental/usage/limits?${loc.slice(1)}`).catch(() => ({ data: null })),
        settings.hasOpenrouterKey ? openrouterUsage() : null,
      ]);
      renderUsage(stats.data, limits.data, openrouter);
    } catch (e) {
      $("usageCards").innerHTML = "";
      const p = document.createElement("p");
      p.className = "usage-note";
      p.textContent = "مش قادر أجيب الاستخدام: " + (e.message || e);
      $("usageCards").appendChild(p);
    }
  }

  function renderUsage(s, limits, openrouter) {
    const tokensIn = (s.tokens.input || 0) + (s.tokens.cache?.read || 0);
    const cards = [
      ["رسايلك", s.prompts],
      ["ردود الموديلات", s.steps],
      ["توكنز داخلة", tokensIn],
      ["توكنز طالعة", (s.tokens.output || 0) + (s.tokens.reasoning || 0)],
      ["أدوات اتشغّلت", s.tools?.totals?.calls ?? 0],
      ["التكلفة", null, s.cost ? `$${s.cost.toFixed(2)}` : "مجاني"],
    ];
    const box = $("usageCards");
    box.innerHTML = "";
    for (const [label, n, text] of cards) {
      const c = document.createElement("div");
      c.className = "usage-card";
      c.innerHTML = `<span class="usage-num"></span><span class="usage-label"></span>`;
      c.querySelector(".usage-num").textContent = text ?? fmtNum(n);
      c.querySelector(".usage-label").textContent = label;
      box.appendChild(c);
    }

    // one row per model: OpenCode reports a model with and without a variant separately
    const rows = new Map();
    for (const m of s.models || []) {
      const key = `${m.model.providerID}/${m.model.id}`;
      const r = rows.get(key) || { ref: { id: m.model.id, providerID: m.model.providerID }, steps: 0, input: 0, output: 0 };
      r.steps += m.steps;
      r.input += (m.tokens.input || 0) + (m.tokens.cache?.read || 0);
      r.output += (m.tokens.output || 0) + (m.tokens.reasoning || 0);
      rows.set(key, r);
    }
    const hits = readStore(LIMITS_KEY, {});
    for (const key of Object.keys(hits)) if (!rows.has(key)) {
      const [providerID, ...rest] = key.split("/");
      rows.set(key, { ref: { providerID, id: rest.join("/") }, steps: 0, input: 0, output: 0 });
    }
    const body = $("usageModels");
    body.innerHTML = "";
    const sorted = [...rows.entries()].sort((a, b) => b[1].steps - a[1].steps);
    if (!sorted.length) body.innerHTML = `<tr><td colspan="5" class="usage-empty">مفيش استخدام في الفترة دي.</td></tr>`;
    for (const [key, r] of sorted) {
      const tr = document.createElement("tr");
      const hit = hits[key];
      const cells = [modelName(r.ref), fmtNum(r.steps), fmtNum(r.input), fmtNum(r.output), hit ? fmtAgo(hit.at) : "—"];
      for (const v of cells) { const td = document.createElement("td"); td.textContent = v; tr.appendChild(td); }
      if (hit) { tr.lastChild.className = "usage-hit"; tr.lastChild.title = hit.message; }
      body.appendChild(tr);
    }

    const lim = $("usageLimits");
    lim.innerHTML = "";
    const meters = limits ? [
      ...(limits.go ? [["كل 5 ساعات", limits.go.rolling], ["أسبوعي", limits.go.weekly], ["شهري", limits.go.monthly]] : []),
      ...(limits.budgets || []).map((b) => [b.id, { percent: b.limit ? Math.min(100, (b.spent / b.limit) * 100) : 0, resetsAt: b.resetsAt, limited: b.spent >= b.limit }]),
    ] : [];
    const daily = openrouter?.daily;
    if (daily?.limit) {
      // OpenRouter's free-model count resets at 00:00 UTC
      const reset = new Date(); reset.setUTCHours(24, 0, 0, 0);
      meters.push(["OpenRouter — طلبات مجانية النهاردة", {
        percent: Math.min(100, (daily.used / daily.limit) * 100), resetsAt: reset.getTime(), limited: daily.remaining <= 0,
        text: `${fmtNum(daily.used)} من ${fmtNum(daily.limit)}`,
      }]);
    }
    if (meters.length) {
      for (const [label, m] of meters) {
        const row = document.createElement("div");
        row.className = "usage-meter";
        row.innerHTML = `<div class="usage-meter-top"><span></span><span></span></div><div class="bar"><span></span></div>`;
        const [l, r] = row.querySelectorAll(".usage-meter-top span");
        l.textContent = label;
        r.textContent = (m.text || `${fmtNum(Math.round(m.percent))}%`) + (m.resetsAt ? ` · بيتجدد ${fmtWhen(m.resetsAt)}` : "");
        row.querySelector(".bar span").style.width = `${m.percent}%`;
        if (m.limited) row.classList.add("limited");
        lim.appendChild(row);
      }
    }
    if (!limits?.go && !(limits?.budgets || []).length) {
      const p = document.createElement("p");
      p.className = "usage-note";
      p.textContent = "الموديلات المجانية في OpenCode مش بتعلن الحد بتاعها، وغالبًا بيكون عدد طلبات في الساعة أو اليوم. ديشا بيسجّل كل مرة موديل يقول \"وصلت للحد\" وبيظهرها في الجدول فوق، ولما ده يحصل اختار موديل تاني من القايمة لحد ما يتجدد.";
      lim.appendChild(p);
    }

    const act = $("usageActivity");
    act.innerHTML = "";
    const days = s.activity || [];
    const max = Math.max(1, ...days.map((d) => d.steps));
    if (!days.length) act.innerHTML = `<p class="usage-note">مفيش نشاط في الفترة دي.</p>`;
    for (const d of days) {
      const row = document.createElement("div");
      row.className = "usage-day";
      row.innerHTML = `<span class="usage-day-date"></span><div class="bar"><span></span></div><span class="usage-day-n"></span>`;
      row.querySelector(".usage-day-date").textContent = new Intl.DateTimeFormat("ar-EG", { weekday: "short", day: "numeric", month: "short" }).format(new Date(d.date + "T00:00"));
      row.querySelector(".bar span").style.width = `${(d.steps / max) * 100}%`;
      row.querySelector(".usage-day-n").textContent = fmtNum(d.steps);
      act.appendChild(row);
    }
  }

  // ---------- tools (MCP servers) ----------
  const TOOL_INFO = {
    gmail: { icon: "i-mail", name: "Gmail", desc: "يدوّر في الإيميل، يقرا، يكتب درافت، ويبعت بعد موافقتك" },
    drive: { icon: "i-folder", name: "Google Drive", desc: "يدوّر في الملفات، يقراها، ويرفع ملفات جديدة" },
    calendar: { icon: "i-calendar", name: "Google Calendar", desc: "يشوف مواعيدك، يلاقي وقت فاضي، ويضيف أو يغيّر مواعيد بعد موافقتك" },
    docs: { icon: "i-doc", name: "Google Docs", desc: "يقرا ويكتب مستندات، وأي تعديل على مستند موجود بعد موافقتك" },
    sheets: { icon: "i-table", name: "Google Sheets", desc: "يقرا الشيتات ويعمل جديدة، وأي تعديل على شيت موجود بعد موافقتك" },
    slides: { icon: "i-slides", name: "Google Slides", desc: "يقرا البريزنتيشنز ويعمل جديدة، وأي تعديل بعد موافقتك" },
    canva: { icon: "i-palette", name: "Canva", desc: "يدوّر في تصميماتك، يعمل تصميم من قالب، ويجيب ألوان البراند" },
  };
  const GOOGLE_ORDER = ["gmail", "drive", "calendar", "docs", "sheets", "slides"];
  const APP_INFO = {
    canva: { link: "https://www.canva.com", note: "سجّل دخول بحساب Canva بتاعك." },
  };
  const STATUS_TEXT = { connected: "متوصّل", needs_auth: "محتاج تسجيل دخول", pending: "بيتوصّل...", failed: "فيه مشكلة", disabled: "مقفول" };

  function openTools() { showPage("toolsView"); loadTools(); }
  $("openTools").addEventListener("click", openTools);
  $("closeTools").addEventListener("click", () => showPage(null));

  const loc = () => locQuery(state.project?.canonical || settings.workspace || "");

  async function loadTools() {
    const list = $("toolList");
    list.innerHTML = `<p class="usage-note">بيحمّل...</p>`;
    let servers = [];
    try { servers = (await api("GET", `/api/mcp?${loc()}`)).data || []; } catch {}
    // OpenCode can call a server "connected" before anyone signed in; the integration's
    // saved connections say whether a Google account is really linked.
    await Promise.all(servers.map(async (s) => {
      if (!s.integrationID) return;
      try {
        const integ = (await api("GET", `/api/integration/${encodeURIComponent(s.integrationID)}?${loc()}`)).data;
        s.signedIn = (integ?.connections || []).length > 0;
        s.canSignIn = (integ?.methods || []).some((m) => m.type === "oauth");
      } catch {}
    }));
    list.innerHTML = "";
    if (!servers.length) list.innerHTML = `<p class="usage-note">لسه مفيش أدوات متوصّلة. ابدأ بجوجل من تحت.</p>`;
    for (const s of servers) list.appendChild(toolRow(s));
    clearTimeout(loadTools.timer);
    if (servers.some((s) => s.status?.status === "pending") && !$("toolsView").hidden) loadTools.timer = setTimeout(loadTools, 3000);

    $("googleClientId").value = settings.googleClientId || "";
    $("googleClientSecret").value = "";
    $("googleClientSecret").placeholder = settings.hasGoogleSecret ? "محفوظ — سيبه فاضي عشان ميتغيّرش" : "";
    $("googleRemove").hidden = !settings.googleClientId;
    $("googleState").textContent = settings.googleClientId
      ? "جوجل متظبط. أي خدمة مكتوب جنبها \"محتاج تسجيل دخول\" فوق، دوس وصّل جنبها."
      : "محتاج تعمل مرة واحدة OAuth client على Google Cloud (مجاني، 5 دقايق):";
    renderGoogleServices();
    renderApps();
    loadOpenrouter();
  }

  function renderGoogleServices() {
    const box = $("googleServices");
    const on = new Set(settings.googleServices || []);
    box.innerHTML = "";
    for (const name of GOOGLE_ORDER) {
      const info = TOOL_INFO[name];
      const label = document.createElement("label");
      label.className = "check";
      label.innerHTML = `<input type="checkbox" /><span></span>`;
      label.querySelector("input").value = name;
      label.querySelector("input").checked = on.has(name);
      label.querySelector("span").innerHTML = icon(info.icon) + "<b></b>";
      label.querySelector("span b").textContent = info.name.replace("Google ", "");
      box.appendChild(label);
    }
  }
  const chosenGoogleServices = () => [...$("googleServices").querySelectorAll("input:checked")].map((i) => i.value);

  function renderApps() {
    const box = $("appList");
    const on = new Set(settings.apps || []);
    box.innerHTML = "";
    for (const [name, extra] of Object.entries(APP_INFO)) {
      const info = TOOL_INFO[name];
      const row = document.createElement("div");
      row.className = "tool-row";
      row.innerHTML = `<span class="tool-icon" aria-hidden="true"></span><div class="tool-text"><strong></strong><span class="tool-desc"></span></div>`;
      row.querySelector(".tool-icon").innerHTML = icon(info.icon);
      row.querySelector("strong").textContent = info.name;
      const desc = row.querySelector(".tool-desc");
      desc.textContent = `${info.desc}. ${extra.note} `;
      const a = document.createElement("a");
      a.href = extra.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = "افتح الموقع";
      desc.appendChild(a);
      const b = document.createElement("button");
      b.type = "button";
      b.className = on.has(name) ? "btn" : "btn-primary";
      b.textContent = on.has(name) ? "اقفل" : "شغّل";
      b.addEventListener("click", async () => {
        b.disabled = true;
        b.textContent = "بيعيد تشغيل ديشا...";
        const next = on.has(name) ? [...on].filter((n) => n !== name) : [...on, name];
        try { await saveSettings({ apps: next }); } catch (err) { showToolError(err); }
        loadTools();
      });
      row.appendChild(b);
      box.appendChild(row);
    }
  }

  function toolRow(s) {
    const info = TOOL_INFO[s.name] || { icon: "i-plug", name: s.title || s.name, desc: "" };
    let st = s.status?.status || "pending";
    if (s.canSignIn && !s.signedIn && st !== "failed" && st !== "disabled") st = "needs_auth";
    const row = document.createElement("div");
    row.className = `tool-row tool-${st}`;
    row.innerHTML = `<span class="tool-icon" aria-hidden="true"></span><div class="tool-text"><strong></strong><span class="tool-desc"></span></div><span class="tool-status"></span>`;
    row.querySelector(".tool-icon").innerHTML = icon(info.icon);
    row.querySelector("strong").textContent = info.name;
    row.querySelector(".tool-desc").textContent = st === "failed" && s.status.error ? s.status.error : info.desc;
    row.querySelector(".tool-status").textContent = STATUS_TEXT[st] || st;
    if (st === "needs_auth" || st === "failed") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-primary";
      b.textContent = st === "needs_auth" ? "وصّل" : "حاول تاني";
      b.addEventListener("click", () => (st === "needs_auth" && s.integrationID ? signIn(s, b) : reconnect(s, b)));
      row.appendChild(b);
    }
    return row;
  }

  async function reconnect(s, btn) {
    btn.disabled = true;
    try { await api("POST", `/api/experimental/mcp/${encodeURIComponent(s.name)}/connect?${loc()}`); } catch (e) { showToolError(e); }
    loadTools();
  }

  // Sign-in goes through OpenCode's OAuth flow: it gives a Google URL, catches the
  // redirect on 127.0.0.1, and stores the tokens itself. We only open the page and wait.
  async function signIn(s, btn) {
    btn.disabled = true;
    btn.textContent = "كمّل في المتصفح...";
    try {
      const integ = (await api("GET", `/api/integration/${encodeURIComponent(s.integrationID)}?${loc()}`)).data;
      const method = (integ?.methods || []).find((m) => m.type === "oauth");
      if (!method) throw new Error("الأداة دي مش بتدعم تسجيل الدخول من هنا.");
      const attempt = (await api("POST", `/api/integration/${encodeURIComponent(s.integrationID)}/connect/oauth?${loc()}`, { methodID: method.id })).data;
      window.open(attempt.url, "_blank", "noopener");
      for (let i = 0; i < 300; i++) { // up to 10 minutes
        await new Promise((r) => setTimeout(r, 2000));
        const st = (await api("GET", `/api/integration/${encodeURIComponent(s.integrationID)}/connect/oauth/${attempt.attemptID}?${loc()}`)).data;
        if (st.status === "complete") break;
        if (st.status === "failed") throw new Error(st.message || "تسجيل الدخول فشل.");
      }
      await api("POST", `/api/experimental/mcp/${encodeURIComponent(s.name)}/connect?${loc()}`).catch(() => {});
    } catch (e) { showToolError(e); }
    loadTools();
  }

  function showToolError(e) {
    const p = document.createElement("p");
    p.className = "usage-note tool-error";
    p.textContent = "مشكلة: " + (e.message || e);
    $("toolList").prepend(p);
  }

  async function saveSettings(patch) {
    const res = await api("PUT", "/disha/settings", patch);
    settings = { ...settings, ...res };
    if (res.restarted) {
      // OpenCode restarted with the new tools: wait for it, then reload what depends on it
      await new Promise((r) => setTimeout(r, 800));
      await waitForServer();
      await loadModels();
      await loadAgents(state.project?.canonical || settings.workspace);
      if (state.agent && !state.busy) await selectAgent(state.agent.id);
      refreshPickers();
    }
    greet();
    return res;
  }

  $("googleForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("googleClientId").value.trim();
    if (!id) { $("googleClientId").focus(); return; }
    const services = chosenGoogleServices();
    if (!services.length) { $("googleState").textContent = "اختار خدمة واحدة على الأقل."; return; }
    const patch = { googleClientId: id, googleServices: services };
    if ($("googleClientSecret").value.trim()) patch.googleClientSecret = $("googleClientSecret").value.trim();
    $("googleState").textContent = "بيحفظ وبيعيد تشغيل ديشا...";
    try { await saveSettings(patch); } catch (err) { showToolError(err); }
    loadTools();
  });
  async function loadOpenrouter() {
    const st = $("openrouterState");
    $("openrouterKey").value = "";
    $("openrouterKey").placeholder = settings.hasOpenrouterKey ? "محفوظ — اكتب مفتاح جديد لو عايز تغيّره" : "sk-or-v1-...";
    $("openrouterRemove").hidden = !settings.hasOpenrouterKey;
    if (!settings.hasOpenrouterKey) { st.textContent = "مش متوصّل. حط مفتاح مجاني وهتلاقي موديلاته في القايمة تحت \"OpenRouter مجاني\"."; return; }
    st.textContent = "بيتأكد من المفتاح...";
    const r = await openrouterUsage();
    const count = state.models.filter((m) => m.providerID === "openrouter").length;
    if (r?.valid === false) st.textContent = "المفتاح ده مش شغال. اعمل مفتاح جديد من صفحة المفاتيح وحطه هنا.";
    else if (r?.valid && r.daily) st.textContent = `متوصّل، و${fmtNum(count)} موديل مجاني ظهروا في القايمة. النهاردة استخدمت ${fmtNum(r.daily.used)} من ${fmtNum(r.daily.limit)} طلب مجاني.`;
    else if (r?.valid) st.textContent = `متوصّل، و${fmtNum(count)} موديل مجاني ظهروا في القايمة.`;
    else st.textContent = `المفتاح محفوظ، بس مش قادر أوصل لـ OpenRouter دلوقتي${r?.error ? ` (${r.error})` : ""}.`;
  }
  const openrouterUsage = () => api("GET", "/disha/openrouter").catch(() => null);

  $("openrouterForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = $("openrouterKey").value.trim();
    if (!key) { $("openrouterKey").focus(); return; }
    $("openrouterState").textContent = "بيحفظ وبيعيد تشغيل ديشا...";
    try { await saveSettings({ openrouterKey: key }); } catch (err) { showToolError(err); }
    loadOpenrouter();
  });
  $("openrouterRemove").addEventListener("click", async () => {
    $("openrouterState").textContent = "بيفصل OpenRouter...";
    try { await saveSettings({ openrouterKey: "" }); } catch (err) { showToolError(err); }
    loadOpenrouter();
  });

  $("googleRemove").addEventListener("click", async () => {
    $("googleState").textContent = "بيفصل جوجل...";
    try { await saveSettings({ googleClientId: "", googleClientSecret: "" }); } catch (err) { showToolError(err); }
    loadTools();
  });

  // ---------- scheduled tasks ----------
  // Each task is an OpenCode automation that prompts its own chat, so every run's result
  // stays in one place the user can open. The chat's agent decides the model and skills.
  const DAYS = ["الحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
  const OUTCOME = { fired: "اشتغلت", late: "اشتغلت متأخر", skipped: "اتخطّت", failed: "فشلت", expired: "خلص ميعادها", disabled: "مقفولة" };
  const taskDir = () => state.project?.canonical || settings.workspace || "";
  const fmtTaskTime = (t) => new Date(t).toLocaleString("ar-EG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const time12 = (h, m) => new Date(2000, 0, 1, h, m).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });

  function describeTrigger(t) {
    if (t.type === "every") return `كل ${t.every.replace(/hours?/, "ساعة").replace(/minutes?/, "دقيقة")}`;
    if (t.type === "at") return "مرة واحدة";
    if (t.type === "cron") {
      const m = t.cron.trim().match(/^(\d+) (\d+) \* \* (\*|\d)$/);
      if (m) return `${m[3] === "*" ? "كل يوم" : `كل ${DAYS[Number(m[3])]}`} الساعة ${time12(Number(m[2]), Number(m[1]))}`;
      return t.cron;
    }
    return t.type;
  }

  async function loadTasks() {
    const box = $("taskList");
    let list = [];
    try { list = (await api("GET", `/api/experimental/automation?directory=${encodeURIComponent(taskDir())}`)).data || []; }
    catch (e) { box.innerHTML = ""; const p = document.createElement("p"); p.className = "usage-note"; p.textContent = `مش قادر أجيب المهام: ${e.message}`; box.appendChild(p); return; }
    box.innerHTML = "";
    if (!list.length) box.innerHTML = `<p class="usage-note">لسه مفيش مهام. ضيف أول واحدة من تحت.</p>`;
    for (const a of list) box.appendChild(taskRow(a));
    clearTimeout(loadTasks.timer);
    if (!$("tasksView").hidden) loadTasks.timer = setTimeout(loadTasks, 20000);
  }

  function taskRow(a) {
    const row = document.createElement("div");
    row.className = `tool-row task-${a.status}`;
    row.innerHTML = `<span class="tool-icon" aria-hidden="true">${icon("i-clock")}</span><div class="tool-text"><strong></strong><span class="tool-desc"></span></div><div class="task-actions"></div>`;
    row.querySelector("strong").textContent = a.name;
    const bits = [describeTrigger(a.trigger)];
    if (a.status === "paused") bits.push("متوقفة");
    else if (a.status === "done") bits.push("خلصت");
    else if (a.running) bits.push("شغّالة دلوقتي...");
    else if (a.nextDueAt) bits.push(`الجاية: ${fmtTaskTime(a.nextDueAt)}`);
    if (a.lastRunAt) bits.push(`آخر مرة: ${fmtTaskTime(a.lastRunAt)} (${OUTCOME[a.lastOutcome] || a.lastOutcome || "—"})`);
    row.querySelector(".tool-desc").textContent = bits.join(" · ");
    const actions = row.querySelector(".task-actions");
    const add = (label, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = cls; b.textContent = label;
      b.addEventListener("click", async () => { b.disabled = true; try { await fn(); } catch (e) { showError(e); } loadTasks(); });
      actions.appendChild(b);
    };
    if (a.sessionID) add("افتح النتايج", "btn", async () => { showPage(null); await loadSessions(); await openSession(a.sessionID); });
    if (a.status !== "done") add("شغّلها دلوقتي", "btn", () => api("POST", `/api/experimental/automation/${a.id}/run`));
    if (a.status === "active") add("وقّفها", "btn", () => api("POST", `/api/experimental/automation/${a.id}/pause`));
    if (a.status === "paused") add("كمّلها", "btn", () => api("POST", `/api/experimental/automation/${a.id}/resume`));
    add("امسحها", "btn", async () => {
      if (!confirm(`تمسح مهمة "${a.name}"؟ مش هتشتغل تاني، بس محادثة نتايجها هتفضل موجودة.`)) return;
      await api("DELETE", `/api/experimental/automation/${a.id}`);
    });
    return row;
  }

  function syncTaskForm() {
    const repeat = $("taskRepeat").value;
    for (const f of document.querySelectorAll("#taskForm [data-for]")) f.hidden = !f.dataset.for.split(" ").includes(repeat);
  }

  function taskTrigger() {
    const repeat = $("taskRepeat").value;
    if (repeat === "hours") return { type: "every", every: `${Math.min(24, Math.max(1, Number($("taskHours").value) || 1))} hours` };
    if (repeat === "once") {
      if (!$("taskAt").value) throw new Error("اختار إمتى المهمة تشتغل.");
      if (new Date($("taskAt").value) <= new Date()) throw new Error("الميعاد ده فات، اختار ميعاد جاي.");
      return { type: "at", at: $("taskAt").value };
    }
    const [h, m] = ($("taskTime").value || "09:00").split(":").map(Number);
    return { type: "cron", cron: `${m} ${h} * * ${repeat === "weekly" ? $("taskDay").value : "*"}` };
  }

  function openTasks() {
    showPage("tasksView");
    const sel = $("taskAgent");
    sel.innerHTML = "";
    for (const a of state.agents) {
      const o = document.createElement("option");
      o.value = a.id; o.textContent = agentName(a);
      o.selected = a.id === state.agent?.id;
      sel.appendChild(o);
    }
    syncTaskForm();
    $("taskState").textContent = "";
    loadTasks();
  }
  $("openTasks").addEventListener("click", openTasks);
  $("closeTasks").addEventListener("click", () => showPage(null));
  $("taskRepeat").addEventListener("change", syncTaskForm);
  $("taskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("taskName").value.trim();
    const prompt = $("taskPrompt").value.trim();
    if (!name || !prompt) return;
    const st = $("taskState");
    let trigger;
    try { trigger = taskTrigger(); } catch (err) { st.textContent = err.message; return; }
    st.textContent = "بيضيف المهمة...";
    let sessionID;
    try {
      const s = (await api("POST", "/api/session", { agent: $("taskAgent").value, title: `مهمة: ${name}`, location: { directory: taskDir() } })).data;
      sessionID = s.id;
      await api("POST", "/api/experimental/automation", { name, sessionID, trigger, action: { type: "prompt", prompt } });
      $("taskName").value = ""; $("taskPrompt").value = "";
      st.textContent = `اتضافت. هتلاقي نتايجها في محادثة "مهمة: ${name}".`;
      loadSessions();
    } catch (err) {
      if (sessionID) api("DELETE", `/api/session/${sessionID}`).catch(() => {});
      st.textContent = `مقدرتش أضيفها: ${err.message}`;
    }
    loadTasks();
  });

  // ---------- skills ----------
  let skills = [];
  let skillsAt = 0;
  let skillDraft = null; // { agentId: Set(skillIds) } while the Skills page is open
  const ownPrefix = () => settings.ownSkillPrefix || "disha-";
  const isOwnSkill = (sk) => sk.id.startsWith(ownPrefix());
  const agentSkills = (id) => settings.agentSkills?.[id] ?? settings.defaultSkills?.[id] ?? [];

  async function loadSkills(force) {
    if (!force && skills.length && Date.now() - skillsAt < 30000) return;
    const r = await api("GET", `/api/skill?${loc()}`);
    skills = (r.data || []).sort((a, b) => (isOwnSkill(b) - isOwnSkill(a)) || a.id.localeCompare(b.id));
    skillsAt = Date.now();
  }
  function skillSource(sk) {
    const p = sk.path || "";
    if (isOwnSkill(sk)) return "سكيل الشركة";
    if (p.startsWith("skill://")) return "مدمجة في OpenCode";
    if (/\\.claude\\skills\\synced\\/i.test(p)) return "من Claude (متزامنة)";
    if (/\\.claude\\skills\\/i.test(p)) return "من Claude";
    if (/\\.agents\\skills\\/i.test(p)) return "من فولدر agents";
    return "";
  }

  async function openSkills() {
    showPage("skillsView");
    $("skillList").innerHTML = `<p class="usage-note">بيحمّل...</p>`;
    try { await loadSkills(true); } catch (e) { $("skillList").textContent = "مش قادر أجيب السكيلز: " + (e.message || e); return; }
    skillDraft = Object.fromEntries(state.agents.map((a) => [a.id, new Set(agentSkills(a.id))]));
    renderSkills();
  }
  $("openSkills").addEventListener("click", openSkills);
  $("closeSkills").addEventListener("click", () => showPage(null));
  $("skillSearch").addEventListener("input", () => renderSkills());

  const skillsDirty = () => state.agents.some((a) => {
    const now = skillDraft[a.id], was = new Set(agentSkills(a.id));
    return now.size !== was.size || [...now].some((id) => !was.has(id));
  });
  function renderSkillCounts() {
    const box = $("skillCounts");
    box.innerHTML = "";
    for (const a of state.agents) {
      const n = skills.filter((sk) => isOwnSkill(sk) || skillDraft[a.id].has(sk.id)).length;
      const span = document.createElement("span");
      span.innerHTML = `<span class="dot"></span>`;
      span.querySelector(".dot").style.background = a.color || "var(--accent)";
      span.append(`${agentName(a)}: ${fmtNum(n)}`);
      box.appendChild(span);
    }
    const dirty = skillsDirty();
    const customized = Object.keys(settings.agentSkills || {}).length > 0;
    $("skillsSave").hidden = !dirty && !customized;
    $("skillsResetBtn").hidden = !customized;
    $("skillsSaveBtn").hidden = !dirty;
    $("skillsSaveText").textContent = dirty
      ? "فيه تغييرات لسه ما اتحفظتش. الحفظ بيعيد تشغيل ديشا في ثواني."
      : "إنت مغيّر السكيلز عن الافتراضي.";
  }
  function renderSkills() {
    const q = $("skillSearch").value.trim().toLowerCase();
    const list = $("skillList");
    list.innerHTML = "";
    const shown = skills.filter((sk) => !q || sk.id.toLowerCase().includes(q) || (sk.description || "").toLowerCase().includes(q));
    if (!shown.length) list.innerHTML = `<p class="usage-note">مفيش سكيل بالاسم ده.</p>`;
    let group = null;
    for (const sk of shown) {
      const g = isOwnSkill(sk) ? "سكيلز الشركة — شغّالة مع كل الإيجنتس" : "باقي السكيلز";
      if (g !== group) {
        group = g;
        const h = document.createElement("h2");
        h.className = "skill-group";
        h.textContent = g;
        list.appendChild(h);
      }
      const row = document.createElement("div");
      row.className = "skill-row";
      row.innerHTML = `<div class="skill-top"><span class="skill-name"></span><span class="skill-source"></span></div><div class="skill-desc"></div><div class="skill-agents" role="group"></div>`;
      row.querySelector(".skill-name").textContent = sk.name || sk.id;
      row.querySelector(".skill-source").textContent = skillSource(sk);
      row.querySelector(".skill-desc").textContent = sk.description || "";
      row.querySelector(".skill-desc").title = sk.description || "";
      const agents = row.querySelector(".skill-agents");
      agents.setAttribute("aria-label", `الإيجنتس اللي بيشوفوا ${sk.id}`);
      for (const a of state.agents) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "skill-agent";
        b.innerHTML = `<span class="dot"></span>`;
        b.querySelector(".dot").style.background = a.color || "var(--accent)";
        b.append(agentName(a));
        const on = isOwnSkill(sk) || skillDraft[a.id].has(sk.id);
        b.setAttribute("aria-pressed", String(on));
        if (isOwnSkill(sk)) { b.disabled = true; b.title = "سكيلز الشركة شغّالة مع كل الإيجنتس"; }
        else b.addEventListener("click", () => {
          const set = skillDraft[a.id];
          set.has(sk.id) ? set.delete(sk.id) : set.add(sk.id);
          b.setAttribute("aria-pressed", String(set.has(sk.id)));
          renderSkillCounts();
        });
        agents.appendChild(b);
      }
      list.appendChild(row);
    }
    renderSkillCounts();
  }
  $("skillsSaveBtn").addEventListener("click", async () => {
    const agentSkillsPatch = Object.fromEntries(state.agents.map((a) => [a.id, [...skillDraft[a.id]]]));
    $("skillsSaveText").textContent = "بيحفظ وبيعيد تشغيل ديشا...";
    $("skillsSaveBtn").disabled = true;
    try { await saveSettings({ agentSkills: agentSkillsPatch }); } catch (e) { showError(e); }
    $("skillsSaveBtn").disabled = false;
    renderSkillCounts();
  });
  $("skillsResetBtn").addEventListener("click", async () => {
    $("skillsSaveText").textContent = "بيرجّع الافتراضي وبيعيد تشغيل ديشا...";
    try { await saveSettings({ agentSkills: {} }); settings.agentSkills = undefined; } catch (e) { showError(e); }
    skillDraft = Object.fromEntries(state.agents.map((a) => [a.id, new Set(agentSkills(a.id))]));
    renderSkills();
  });

  // "/" at the start of the message opens a skill menu; the chosen skill rides with the message.
  const slashMenu = $("slashMenu");
  let slashItems = [];
  let slashActive = 0;
  const slashQuery = () => { const m = /^\/(\S*)$/.exec(els.input.value); return m ? m[1].toLowerCase() : null; };
  function closeSlash() { slashMenu.hidden = true; slashItems = []; }
  async function updateSlash() {
    const q = slashQuery();
    if (q === null) { closeSlash(); return; }
    try { await loadSkills(); } catch {}
    if (slashQuery() !== q) return; // typed on while loading
    const mine = new Set(state.agent ? agentSkills(state.agent.id) : []);
    const score = (sk) => (sk.id.toLowerCase().startsWith(q) ? 0 : 2) + (mine.has(sk.id) || isOwnSkill(sk) ? 0 : 1);
    const found = skills
      .filter((sk) => !q || sk.id.toLowerCase().includes(q) || (sk.description || "").toLowerCase().includes(q))
      .sort((a, b) => score(a) - score(b))
      .slice(0, 30)
      .map((sk) => ({ skill: sk, name: "/" + sk.id, desc: sk.description || "" }));
    const save = { action: "save", name: "احفظ المحادثة دي كسكيل", desc: "DESHA يكتب سكيل جديدة من اللي عملتوه هنا" };
    slashItems = (!q || /^(save|حفظ|احفظ|sk|سك)/.test(q)) ? [save, ...found] : found;
    if (!slashItems.length) slashItems = [{ empty: true, name: "مفيش سكيل بالاسم ده" }];
    slashActive = 0;
    slashMenu.innerHTML = "";
    slashItems.forEach((it, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.i = i;
      li.innerHTML = `<div><div class="item-name"></div>${it.desc ? '<div class="item-desc"></div>' : ""}</div>`;
      li.querySelector(".item-name").textContent = it.name;
      if (it.desc) li.querySelector(".item-desc").textContent = it.desc;
      if (!it.empty) li.addEventListener("mousedown", (e) => { e.preventDefault(); pickSlash(it); });
      slashMenu.appendChild(li);
    });
    slashMenu.hidden = false;
    highlightSlash();
  }
  function highlightSlash() {
    [...slashMenu.children].forEach((li, i) => { li.classList.toggle("active", i === slashActive); li.setAttribute("aria-selected", String(i === slashActive)); });
    slashMenu.children[slashActive]?.scrollIntoView({ block: "nearest" });
  }
  function pickSlash(it) {
    if (!it || it.empty) return;
    els.input.value = "";
    closeSlash();
    autosize();
    if (it.action === "save") { saveChatAsSkill(); return; }
    if (!pendingSkills.some((k) => k.id === it.skill.id)) pendingSkills.push({ id: it.skill.id, name: it.skill.name || it.skill.id });
    renderAttachments();
    updateSendButton();
    els.input.focus();
  }
  els.input.addEventListener("input", updateSlash);
  els.input.addEventListener("blur", () => setTimeout(closeSlash, 150));
  // capture: runs before the composer's own Enter-to-send
  els.input.addEventListener("keydown", (e) => {
    if (slashMenu.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      slashActive = (slashActive + (e.key === "ArrowDown" ? 1 : -1) + slashItems.length) % slashItems.length;
      highlightSlash();
    } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
      e.preventDefault();
      e.stopImmediatePropagation();
      pickSlash(slashItems[slashActive]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSlash();
    }
  }, true);

  // Disha writes a reusable SKILL.md from the current chat into its own skills folder.
  async function saveChatAsSkill() {
    if (!state.sessionID || !state.messages.length) { showError(new Error("ابدأ محادثة الأول، وبعد ما تخلّصوا الشغل احفظها كسكيل.")); return; }
    const dir = settings.skillsDir;
    const p = ownPrefix();
    const text = [
      "حوّل اللي عملناه في المحادثة دي لسكيل أقدر أستخدمها تاني.",
      "- اسألني الأول (بأداة الأسئلة) على اسم قصير ليها بالإنجليزي: حروف صغيرة وشُرَط بس.",
      `- اكتبها في الملف ده بالظبط: ${dir}\\${p}<الاسم>\\SKILL.md`,
      `- أول الملف frontmatter فيه name: ${p}<الاسم> و description بالإنجليزي في سطر واحد بيقول السكيل بتعمل إيه وإمتى تتستخدم.`,
      "- اكتب الخطوات واضحة وعامة، تنفع لأي مرة جاية مش للمحادثة دي بس، ومن غير أي باسورد أو مفتاح أو بيانات سرية.",
      "- لما تخلص قولّي اسمها، وإنها بقت شغّالة مع كل الإيجنتس.",
    ].join("\n");
    const withCreator = skills.some((sk) => sk.id === "skill-creator") ? [{ id: "skill-creator", name: "skill-creator" }] : [];
    state.messages.push({ id: "pending-" + Date.now(), type: "user", text, skills: withCreator });
    state.busy = true;
    state.error = null;
    renderAll();
    scrollToBottom(true);
    try {
      await api("POST", `/api/session/${state.sessionID}/prompt`, withCreator.length ? { text, skills: [{ id: "skill-creator" }] } : { text });
      skillsAt = 0; // the new skill shows in the list next time
    } catch (e) { state.busy = false; showError(e); }
  }

  // ---------- settings ----------
  let settings = { userName: "", company: "", remotionStarter: "", workspace: "" };
  function greet() {
    const h = new Date().getHours();
    const part = h < 12 ? "صباح الخير" : "مساء الخير";
    els.greeting.textContent = settings.userName ? `${part} يا ${settings.userName}` : part;
  }
  async function loadSettings() {
    try { settings = { ...settings, ...(await api("GET", "/disha/settings")) }; } catch {}
  }
  function openSettings() {
    const d = $("settingsDialog");
    $("setUserName").value = settings.userName || "";
    $("setCompany").value = settings.company || "";
    $("setStarter").value = settings.remotionStarter || "";
    renderAgentModels();
    $("setAutoSwitch").checked = Boolean(settings.autoSwitch);
    d.showModal();
    $("setUserName").focus();
  }
  $("openSettings").addEventListener("click", openSettings);

  // One list per agent: "default" (the model Disha ships with) or any model in the catalog.
  function renderAgentModels() {
    const box = $("agentModels");
    box.innerHTML = "";
    const picked = settings.agentModels || {};
    for (const a of state.agents) {
      const label = document.createElement("label");
      label.className = "field";
      const name = document.createElement("span");
      name.textContent = agentName(a);
      const sel = document.createElement("select");
      sel.dataset.agent = a.id;
      const def = document.createElement("option");
      def.value = "";
      def.textContent = "الافتراضي";
      sel.appendChild(def);
      const groups = new Map();
      for (const m of state.models) {
        const g = PROVIDER_LABELS[m.providerID] || m.providerID;
        if (!groups.has(g)) { const og = document.createElement("optgroup"); og.label = g; groups.set(g, og); sel.appendChild(og); }
        const o = document.createElement("option");
        o.value = `${m.providerID}/${m.modelID ?? m.id}`;
        o.textContent = (m.name || m.id) + (state.newModels.has(modelKey(modelRef(m))) ? " (جديد)" : "");
        groups.get(g).appendChild(o);
      }
      const current = picked[a.id] || "";
      if (current && ![...sel.options].some((o) => o.value === current)) {
        // picked earlier but no longer offered: keep it visible so saving doesn't drop it silently
        const o = document.createElement("option");
        o.value = current;
        o.textContent = `${current.split("/").slice(1).join("/")} (مش متاح دلوقتي)`;
        sel.appendChild(o);
      }
      sel.value = current;
      label.append(name, sel);
      box.appendChild(label);
    }
  }
  $("settingsDialog").addEventListener("close", async () => {
    if ($("settingsDialog").returnValue !== "save") return;
    try {
      const agentModels = {};
      document.querySelectorAll("#agentModels select").forEach((sel) => { if (sel.value) agentModels[sel.dataset.agent] = sel.value; });
      await saveSettings({
        userName: $("setUserName").value,
        company: $("setCompany").value,
        remotionStarter: $("setStarter").value,
        agentModels,
        autoSwitch: $("setAutoSwitch").checked,
      });
    } catch (e) { showError(e); }
  });

  // ---------- models ----------
  const NEW_FOR = 7 * 24 * 3600e3; // a model added to the catalog shows "جديد" for a week
  const PROVIDER_RANK = { opencode: 0, openrouter: 1, ollama: 2 };
  async function loadModels() {
    // right after OpenCode starts, providers join the catalog one by one: wait until the
    // free OpenCode models are in and the list has stopped growing (up to ~10 seconds)
    let models = await api("GET", "/api/model");
    for (let i = 0, still = 0; i < 20; i++) {
      const list = models.data || [];
      if (list.some((m) => m.providerID === "opencode") && still >= 2) break;
      await new Promise((r) => setTimeout(r, 500));
      const next = await api("GET", "/api/model");
      still = (next.data || []).length === list.length ? still + 1 : 0;
      models = next;
    }
    state.models = (models.data || [])
      .filter((m) => !m.type || m.type === "chat")
      // OpenRouter lists hundreds of paid models; Disha only offers its free ones
      .filter((m) => m.providerID !== "openrouter" || /:free$/.test(m.modelID ?? m.id))
      .sort((a, b) => (PROVIDER_RANK[a.providerID] ?? 9) - (PROVIDER_RANK[b.providerID] ?? 9));
    markNewModels();
  }
  // Remember when each model was first seen. The very first run, and a provider seen for the
  // first time (OpenRouter right after its key is added), mark nothing as new.
  function markNewModels() {
    const seen = readStore(STORE.seenModels, null);
    const now = Date.now();
    const knownProviders = new Set(Object.keys(seen || {}).map((k) => k.split("/")[0]));
    const all = { ...(seen || {}) };
    for (const m of state.models) {
      const k = modelKey(modelRef(m));
      if (!(k in all)) all[k] = seen && knownProviders.has(m.providerID) ? now : 0;
    }
    writeStore(STORE.seenModels, all);
    state.newModels = new Set(state.models.map((m) => modelKey(modelRef(m))).filter((k) => all[k] && now - all[k] < NEW_FOR));
  }

  async function init() {
    greet();
    updateSendButton();
    try {
      await waitForServer();
      await loadSettings();
      greet();
      if (!settings.userName) openSettings(); // first run: ask for a name once
      const loc = await api("GET", "/api/location");
      await loadModels();
      // start in the last project used, else the Disha folder itself
      const saved = readStore(STORE.current, null);
      const home = loc?.project ? { id: loc.project.id, canonical: loc.project.canonical || loc.directory, time: {} } : null;
      state.project = saved?.id ? saved : home;
      await loadSessions();
      if (state.project && !state.projects.some((p) => p.id === state.project.id)) state.project = home;
      await loadAgents(state.project?.canonical || loc.directory);
      await selectAgent(state.agents[0]?.id);
      connectEvents();
      watchPending();
      renderSessions();
      renderAll();
      els.input.focus();
    } catch (e) { showError(e); }
  }
  init();
})();
