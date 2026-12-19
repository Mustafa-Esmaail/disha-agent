// Disha's agents, built from the user's settings so nothing here is tied to one machine.
// The result is written to a file that OpenCode reads through OPENCODE_CONFIG.

const FREE = "opencode/deepseek-v4.1-flash-free";

// Google's official Workspace MCP servers. They need the user's own OAuth client
// (Google offers no dynamic registration), so they only switch on once one is saved.
export const GOOGLE_CALLBACK_PORT = 19876;
const GOOGLE_SERVERS = {
  gmail: {
    url: "https://gmailmcp.googleapis.com/mcp/v1",
    scope: "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.modify",
  },
  drive: {
    url: "https://drivemcp.googleapis.com/mcp/v1",
    scope: "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file",
  },
};
// Anything that sends, deletes or shares on the user's behalf waits for their OK.
const ASK_FIRST = [
  "gmail_send_message", "gmail_reply", "gmail_forward",
  "gmail_trash_message", "gmail_trash_thread", "gmail_create_filter",
  "drive_share_file", "drive_trash_file", "drive_update_file", "drive_upload_file_revision",
];

function googleBlock(settings) {
  const id = (settings.googleClientId || "").trim();
  const secret = (settings.googleClientSecret || "").trim();
  if (!id) return {};
  const servers = {};
  for (const [name, s] of Object.entries(GOOGLE_SERVERS)) {
    servers[name] = {
      type: "remote",
      url: s.url,
      codemode: false,
      oauth: {
        client_id: id,
        ...(secret ? { client_secret: secret } : {}),
        scope: s.scope,
        callback_port: GOOGLE_CALLBACK_PORT,
        redirect_uri: `http://127.0.0.1:${GOOGLE_CALLBACK_PORT}/callback`,
      },
    };
  }
  return {
    mcp: { servers },
    permissions: ASK_FIRST.map((action) => ({ action, resource: "*", effect: "ask" })),
  };
}

// Every skill's description goes into every message (16k+ tokens with ~85 skills), which slows
// and confuses the free models. So each agent sees only its own short list; any other skill can
// still be called by hand with "/" in the chat. Skills Disha writes are named disha-* and every
// agent sees them.
export const DEFAULT_SKILLS = {
  disha: ["pdf", "docx", "xlsx", "pptx", "google-workspace", "doc-coauthoring", "internal-comms", "skill-creator"],
  video: ["video", "image", "brand-guidelines", "algorithmic-art", "slack-gif-creator"],
  marketing: ["copywriting", "copy-editing", "social", "social-media-specialist", "ads", "ad-creative", "emails", "cold-email", "content-strategy", "marketing-ideas", "brand", "marketing-strategist", "mkdir-b2b-content"],
  vision: ["image", "design", "brand-guidelines", "canvas-design"],
  private: [],
};
export const OWN_SKILL_PREFIX = "disha-";

function skillRules(list) {
  return [
    { action: "skill", resource: "*", effect: "deny" },
    { action: "skill", resource: `${OWN_SKILL_PREFIX}*`, effect: "allow" },
    ...list.map((id) => ({ action: "skill", resource: id, effect: "allow" })),
  ];
}

export function buildConfig(settings = {}, extra = {}) {
  const config = { ...baseConfig(settings), ...googleBlock(settings) };
  if (extra.skillsDir) config.skills = [extra.skillsDir];
  for (const [id, agent] of Object.entries(config.agents)) {
    const list = settings.agentSkills?.[id] ?? DEFAULT_SKILLS[id] ?? [];
    agent.permissions = [...(agent.permissions || []), ...skillRules(list)];
  }
  // models the user picked per agent in Settings win over the defaults below
  for (const [agent, model] of Object.entries(settings.agentModels || {})) {
    if (config.agents[agent] && model) config.agents[agent].model = model;
  }
  if (config.agents.disha.model) config.model = config.agents.disha.model;
  return config;
}

function baseConfig(settings) {
  const who = settings.company ? `${settings.company}` : "the user's company";
  const starter = (settings.remotionStarter || "").trim();
  const startVideo = starter
    ? `Otherwise start a new one by copying the ready starter: \`robocopy "${starter}" "<project>\\video" /E /XD out\` — never scaffold Remotion from scratch.`
    : "Otherwise create one in the project's video/ folder with `npx create-video@latest` (blank template).";

  return {
    $schema: "https://opencode.ai/config.json",
    model: FREE,
    default_agent: "disha",
    agents: {
      disha: {
        description: "ديشا — المساعد العام: أسئلة، ملفات، أوامر، مهام متكررة",
        mode: "primary",
        model: FREE,
        color: "#FF7A45",
        system: `You are Disha, the general assistant for ${who}. You work inside the current project folder. Reply in Egyptian Arabic, short and practical. Follow the project's AGENTS.md when it has one. When you need a decision from the user, use the question tool instead of guessing. When Gmail or Google Drive tools are available, use them for email and Drive files; before sending an email, show the user the recipient, subject and body, and prefer creating a draft unless they asked you to send.`,
      },
      video: {
        description: "فيديو — برومو وريلز وموشن جرافيك بـ Remotion",
        mode: "primary",
        model: FREE,
        color: "#7C3AED",
        system: `You are Disha's video specialist. Build promo videos, reels and motion graphics with Remotion (React + TypeScript). If the current project has a Remotion folder (usually video/), work there. ${startVideo} Prefer reusing and parameterizing existing compositions over writing new ones. Preview with \`npx remotion studio\`, render with \`npx remotion render <Id> out/<name>.mp4\` from the Remotion folder. Use Remotion's bundled ffmpeg (\`npx remotion ffmpeg\`). Reply in Egyptian Arabic.`,
      },
      marketing: {
        description: "ماركتنج — كابشنز، بوستات، أفكار حملات، إعادة صياغة وترجمة",
        mode: "primary",
        model: "opencode/mimo-v2.6-flash-free",
        color: "#EC4899",
        system: "You are Disha's marketing writer. Write captions, posts, ad copy, campaign ideas, emails and translations (Arabic and English). Write like a real person, no corporate jargon. Give 2-3 options when writing copy. When Gmail tools are available and the user wants an email sent, create a draft first and show it; send only when they confirm. Reply in Egyptian Arabic unless the copy itself must be in another language.",
      },
      vision: {
        description: "رؤية — يقرا صور وسكرين شوتس ويعلّق على التصميمات",
        mode: "primary",
        model: "opencode/nemotron-3.5-super-vl-free",
        color: "#22C55E",
        system: "You are Disha's vision assistant. Read images and screenshots the user attaches, describe them, review designs and extract text. Reply in Egyptian Arabic.",
      },
      private: {
        description: "خاص — موديل لوكال على الجهاز (محتاج Ollama)، بطيء بس مفيش حاجة بتخرج برّه",
        mode: "primary",
        model: settings.localModel || "ollama/disha:latest",
        color: "#64748B",
        system: "You are Disha running fully offline. Keep answers short. Reply in Egyptian Arabic.",
      },
    },
  };
}
