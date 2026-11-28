# كتالوج مستودعات ومهارات الحركة والفيديو ثلاثية الأبعاد (`video-motion-repos`)

تم جلب جميع المكتبات والمهارات وخادم MCP الظاهرة في قائمة **"My favourite skills and repos"** ودمجها بنظافة داخل المستودع (مع استبعاد ملفات الفيديو التجريبية الضخمة `.mp4`/`.wav`/`.jpg` للحفاظ على خفة Git وإبقاء كامل الكود والـ `SKILL.md` والقوالب والـ prompts متاحة محلياً).

| # | الاسم | النوع | المصدر الرسمي | الموقع المحلي داخل `rwscap` | المحتوى المدمج |
|---|---|---|---|---|---|
| 1 | **Three.js** | `Library` | [mrdoob/three.js](https://github.com/mrdoob/three.js) | `package.json` (`three`, `@types/three`) | مكتبة WebGL / 3D الكاملة جاهزة للاستيراد مباشرة في `src/` |
| 2 | **GSAP** | `Library` | [greensock/GSAP](https://github.com/greensock/GSAP) | `package.json` (`gsap`) | محرك التحريك الاحترافي (Timelines, Tweens, Easing) جاهز في `src/` |
| 3 | **Anatomy Reveal** + **Anatomy** | `Skill` | [annnguyentt/anatomy-reveal-skill](https://github.com/annnguyentt/anatomy-reveal-skill) + [wheresryan22/anatomy](https://github.com/wheresryan22/anatomy) | `.agents/skills/video-motion-repos/anatomy-reveal/` و `anatomy/` | بناء الأجسام والأفكار كنماذج 3D/إيزومترية تفكيكية (`SKILL.md`, `kit/`, `template/`, `references/`, `scripts/`) |
| 4 | **Blender MCP** | `MCP` | [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | `.agents/skills/video-motion-repos/blender-mcp/` | خادم MCP الكامل وإضافة Blender (`addon.py`, `src/`, `.claude-plugin/`, `.codex/`) |
| 5 | **video-shotcraft** | `Skill` | [Vincentwei1021/video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) | `.agents/skills/video-motion-repos/video-shotcraft/` | `SKILL.md` + 137 بطاقة وصفة لقطات سينمائية (`references/`) + `shot-polish/` + `template/` + `workbench/` + `jianying-export/` |
| 6 | **huashu-motion** | `Skill` | [alchaincyf/huashu-motion](https://github.com/alchaincyf/huashu-motion) | `.agents/skills/video-motion-repos/huashu-motion/` | `skills/huashu-motion/SKILL.md` + `runtime/` + `cli/` + `studio/` + `templates/` لأفلام الإطلاق وتعديل الإطارات |
| 7 | **animate** | `Skill` | [cth9191/animate](https://github.com/cth9191/animate) | `.agents/skills/video-motion-repos/animate/` | `plugins/animate/skills/animate/SKILL.md` + 7 أنماط تحريك Canvas/Playwright/FFmpeg |
| 8 | **lemo-opuscar** | `Skill` | [lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) | `.agents/skills/video-motion-repos/lemo-opuscar/` | `plugin/skills/lemo-opuscar/SKILL.md` + `DIRECTOR.md` + `core/` + `tools/` + **99 أسلوباً سينمائياً** (`styles/*/STYLE.md`, `DEMO.md`, `style.json`) |
| 9 | **mg-styles-15** | `Skill / Repo` | [Vincentwei1021/mg-styles-15](https://github.com/Vincentwei1021/mg-styles-15) | `.agents/skills/video-motion-repos/mg-styles-15/` | **15 أسلوب موشن جرافيك** (`prompts/`, `harness/`, `lib/`, وكود الـ 15 ديمو الكامل في `demos/`) |

> كل مجلد فرعي يحتوي على ملف `UPSTREAM_SOURCE.md` يوثّق رابط المستودع الأصلي ورقم الالتزام (`commit SHA`) والرخصة وعدد الملفات.
