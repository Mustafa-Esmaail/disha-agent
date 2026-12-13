// Disha's agents, built from the user's settings so nothing here is tied to one machine.
// The result is written to a file that OpenCode reads through OPENCODE_CONFIG.

const FREE = "opencode/deepseek-v4.1-flash-free";

export function buildConfig(settings = {}) {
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
        system: `You are Disha, the general assistant for ${who}. You work inside the current project folder. Reply in Egyptian Arabic, short and practical. Follow the project's AGENTS.md when it has one. When you need a decision from the user, use the question tool instead of guessing.`,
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
        system: "You are Disha's marketing writer. Write captions, posts, ad copy, campaign ideas and translations (Arabic and English). Write like a real person, no corporate jargon. Give 2-3 options when writing copy. Reply in Egyptian Arabic unless the copy itself must be in another language.",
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
