# Disha · ديشا

مساعد ذكاء اصطناعي على جهازك للمهام المتكررة، والفيديوهات بـ Remotion، والماركتنج. بيتكلم مصري، ومبني على [OpenCode](https://github.com/anomalyco/opencode) بموديلات مجانية.

A local AI assistant for repeated tasks, Remotion videos and marketing copy. It speaks Egyptian Arabic and runs on OpenCode with free models.

## التسطيب

1. نزّل `Disha-Setup-x.y.z.exe` من صفحة [Releases](../../releases).
2. شغّله. ويندوز ممكن يقول "Windows protected your PC" لإن البرنامج مش موقّع: دوس **More info** وبعدين **Run anyway**.
3. افتح ديشا من أيقونة سطح المكتب، أو من أي مكان بـ **Ctrl+Alt+D**.

أول مرة بيسألك اسمك. ولو قفلت النافذة، ديشا بيفضل جنب الساعة، وتقفله خالص من أيقونته هناك.

## إزاي تستخدمه

- **ابدأ بسرعة**: كروت الصفحة الرئيسية بتختار الإيجنت والموديل المناسب للشغلانة.
- **الإيجنتس**: ديشا (عام)، فيديو (Remotion)، ماركتنج، رؤية (صور)، خاص (لوكال). بتبدّل بينهم من القايمة أو بـ Shift+Tab.
- **المشاريع**: ＋ جنب "المشاريع" تختار فولدر، وكل محادثة فيه بتشتغل على ملفاته.
- **أسئلة ديشا**: لما يحتاج قرار منك، السؤال بيظهر كارت فوق خانة الكتابة باختيارات.
- **الإعدادات** (تحت في القايمة): اسمك، اسم الشركة، وفولدر ستارتر Remotion لو عندك واحد.

## خصوصيتك

- الموديلات المجانية بتاعة OpenCode بتشتغل على سيرفرات برّه جهازك، **وممكن تستخدم المحادثات في تدريب الموديلات**. متبعتلهاش بيانات سرية.
- للحاجات السرية استخدم إيجنت **خاص**: بيشتغل على جهازك بس، ومحتاج [Ollama](https://ollama.com) وموديل اسمه `disha` (شوف [Modelfile](Modelfile)).
- الموديلات المجانية ليها حد استخدام يومي.

## للمطورين

```powershell
cd app
npm install
npm start          # يفتح نسخة Electron
npm run serve      # أو السيرفر بس على http://127.0.0.1:4310
npm run dist       # يبني Disha-Setup.exe في app/dist
```

| الملف | دوره |
|---|---|
| `app/server.mjs` | يشغّل OpenCode بباسورد عشوائي، ويقدّم الواجهة، ويمرّر `/api/*` |
| `app/agents.mjs` | تعريف الإيجنتس الخمسة، بيتبني من الإعدادات |
| `app/public/` | الواجهة (HTML/CSS/JS من غير framework) |
| `app/desktop/main.mjs` | Electron: نافذة واحدة، أيقونة جنب الساعة، Ctrl+Alt+D |
| `video/` | ستارتر Remotion للفيديوهات |

الإصدار الجديد: غيّر `version` في `app/package.json` وادفع tag زي `v0.2.0`، وGitHub Actions هيبني الـ installer ويحطه في Releases.

## License

MIT. OpenCode is MIT-licensed and bundled inside the installer.
