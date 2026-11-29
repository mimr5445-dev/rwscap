# PROJECT_STATE.md — ذاكرة المشروع المعتمدة (Tier L2)

> مُدار وفق مهارتي `agent-memory` و`memory-engineering`.
> **سياسة النسيان (Forgetting Policy F1)**: احذف أو حدّث أي بند بمجرد تغيّر المعمارية أو زوال قيده. لا تُضِف سجلات محادثة خام هنا (تُحفظ الحقائق الموثّقة فقط).

## حقائق المشروع المؤكدة (Verified Facts)

- **المنتج**: `RWSCap` — محرر فيديو عربي احترافي متجاوب للهواتف بواجهة CapCut المظلمة (React 19 + TypeScript 5.7 + Vite 6 + Tailwind CSS v4).
- **الفرع النشط**: `arena/316aab97-rwscap` · بعد دمج PRs #1–#8 في `main`.
- **خادم التطوير**: `npm run dev` يعمل على `0.0.0.0:5173` مع `server.allowedHosts: true` في `vite.config.ts` لدعم المعاينة المباشرة.
- **محرك الحركة الطبيعية وإصلاح التشوهات (Motion Kinematics & Isometric/3D Projection v4)**:
  - `src/utils/sceneActors.ts`: استبدال الاستيفاء الخطي المضلّع بمنحنيات **Centripetal Catmull-Rom** (`alpha = 0.5`) مع استيفاء زمني أحادي الرتابة **$C^1$ Fritsch-Carlson Monotone Cubic Hermite** وتوجيه مماسي حقيقي (`atan2(dy/ds, dx/ds)`) يضمن انعدام الانحراف الجانبي (crab-walking) وانعدام القفزات المفاجئة للزوايا عند التوقف والانطلاق، ومزامنة خطوات المشاة (`walkPhase = movedDist * 2.4`)، وتصدير `sampleActorSmoothPath` لرسم المسار المنحني الفعلي.
  - `src/utils/threeStudioRenderer.ts`: فصل `shadowPivot` في فضاء الشمس العالمي الثابت (`tiltGroup`) بحيث لا يدور ظل الشمس مع دوران المركبة أبداً، ترقية مقصورة المركبات 3D بزجاج أمامي وخلفي مائل حقيقي (`ExtrudeGeometry`) وعجلات ملساء متزامنة الدوران مع المسافة، حصر دوران `orbitYawDeg` بوضع التفكيك 3D لمنع انزلاق السيارات عرضياً عن الطرق المسطحة، وتنعيم غبار الطريق الخلفي.
  - `src/utils/actorRenderer.ts`: معايرة الإسقاط الإيزومتري 2D المتعامد بدقة `35.5°` (`sinIso ≈ 0.581, cosIso ≈ 0.814`) مع إزالة التمدد الرأسي `cos(pitch)`، فرز الأوجه المرئية بمتجه الكاميرا الحقيقي وترتيب Painter الخلفي-الأمامي لـ `drawIsoBox` ولأقسام `truck`/`pickup` لمنع تداخل الأوجه المعكوسة أثناء الدوران، ومواءمة زاوية إهليلج العجلات مع اتجاه المركبة.
  - `src/utils/projectStorage.ts` (`rwscap-project-v4`) + `src/App.tsx` + `src/utils/studioEngine.ts` + `src/utils/productionManifest.ts`: تحديث المسارات الافتراضية والسيناريوهات والقوالب بمسار دخول/خروج مقوّس طبيعي لمحطة الصحراء وتقاطع الكنيسة مع صفر تجاوز للرصيف أو المضخات.
- **مكتبة المشاهد (5 خلفيات) + الآليات والأشخاص والمباني + فيزياء الطريق والرصيف**:
  - `src/utils/sceneCatalog.ts` + `public/scenes/{desert-station,desert-station-clean,night-farm,country-chapel,smart-campus-3d,highway-convoy}.jpg`: معرض 5 مشاهد استوديو جاهزة (`محطة وقود الصحراء`, `مزرعة الليل الإيزومترية`, `تقاطع الكنيسة والسهول`, `المجمّع الذكي 3D HUD`, `موكب الطريق السريع التكتيكي`) مع معايرة مسارات وطرق مستقلة لكل مشهد وتبديل تلقائي لنسبة العرض والإضاءة والأسلوب.
  - `public/assets/isometric-buildings-kit.jpg` + `public/assets/props/{house-dark,townhouse-dark,villa-dark,street-lamp,iso-tree,park-bench,trash-bin}.png`: 7 أصول مباني وعناصر إيزومترية داكنة مستخرجة بخلفية شفافة RGBA PNG قابلة للوضع والتحجيم والتوقيت فوق أي مشهد.
  - `public/manifest/vehicles-people-library.json` + `src/utils/assetLibrary.ts`: ملف مخصص مستقل للآليات (**11 آلية** بـ 8 أشكال، تشمل السيدان القرمزية الريفية والـ SUV التكتيكي الكحلي والسيدان البيضاء الإيزومترية) والأشخاص (**7 شخصيات** تشمل العميل التكتيكي القرمزي) والمباني/العناصر (**7 أصول PNG شفافة**) مع **12 ملف صوتي إجرائي مرافق**، وعمليات **إنشاء أصل جديد وحذف أصول** وحفظ دائم في `localStorage` (`rwscap-asset-library-v2`) وتصدير/استيراد JSON.
  - `public/scenes/desert-station-clean.jpg` (`736×981`): نسخة نظيفة من محطة الصحراء تمت فيها إزالة السيارة الثابتة وظلها مع الحفاظ على عمود الكهرباء والأسلاك، مع مبدّل «إخفاء الثابتة» (`hideStaticCar`) للمقارنة أو الإخفاء الفوري.
  - `src/utils/roadPhysics.ts`: معايرة دقيقة لخط ومساري شارع محطة الصحراء (`32.7°`، مسار سفلي ذهاب ومسار علوي إياب، ساحة وقود مقوسة، تفادي مضخات الوقود ومبنى المتجر)، منع مطلق لصعود الآليات على الرصيف (`constrainVehicleToRoad`)، توجيه منعطفات المحطة تلقائياً (`buildNaturalRoadRoute`)، وحساس تباعد وفرملة بين المركبات (`computeTrafficYieldMap`).
  - `src/utils/actorRenderer.ts` و`src/utils/threeStudioRenderer.ts`: إعادة معايرة كاملة لأسلوب الرسم 2D والـ 3D ليطابق السيارة الثابتة الأصلية في الخلفية (تظليل إيزومتري مطفي، ظل أرضي مسطح موحّد الاتجاه، نوافذ رمادية سماوية، إطارات بحواف كريمية، مقاس متناسب مع حارة واحدة، وسرعة طبيعية هادئة مع فرملة ناعمة).
  - `src/utils/audioSynth.ts` و`src/utils/exportVideo.ts`: معاينة فورية لصوت كل آلية/شخص (`previewActorSound`) وتشغيل ومزج أصوات المحركات/الدورية/الخطوات متزامنة مع سرعة الحركة الحقيقية أثناء التشغيل وتصدير `.webm`.
- **استوديو المشاهد ثلاثي الأبعاد (`Three.js` + `GSAP` + `Anatomy Reveal` + `Shotcraft` + `MG-Styles-15`)**:
  - `public/scenes/desert-station.jpg`: صورة محطة الصحراء المرفقة (`736×981` بنسبة `3:4`) كخلفية مشهد الاستوديو الافتراضية.
  - `src/utils/threeStudioRenderer.ts`: محرك **Three.js WebGL 3D** حقيقي (Offscreen شفاف مدمج داخل Canvas المعاينة وتصدير `.webm`) لبناء كل 6 سيارات (عجلات دوّارة، مصابيح ليلية، أضواء دورية) و6 شخصيات (أطراف مشي متحركة وإكسسوارات 3D) مع **تفكيك الأجزاء 3D (`Anatomy Reveal`)** وإضاءة 3D ديناميكية (`نهار / غروب / ليل`) وجسيمات غبار صحراوية 3D، مع تراجع سلس لوضع `2D` عند غياب WebGL.
  - `src/utils/studioEngine.ts`: محرك الإخراج الحتمي المعتمد على **GSAP (`gsap.parseEase`)** لـ 6 منحنيات حركة، و6 لقطات كاميرا سينمائية (`كاميرا ثابتة / تتبع العنصر / افتتاحية سينمائية / دوران 360° / دولي زوم / طيران درون`)، وتحويل عكسي دقيق لإحداثيات اللمس (`screenPercentToScenePercent`)، و4 سيناريوهات **إخراج تلقائي بضغطة واحدة**.
  - `src/utils/studioStylesRenderer.ts`: 7 أساليب بصرية مستوحاة من `mg-styles-15` و`lemo-opuscar` و`Anatomy` (`إيزومتري 3D`, `نقي`, `مخطط تفكيكي`, `رادار HUD`, `سينثويف 80s`, `فيلم 35mm`, `خطوط حركة`) مدمجة في المعاينة والتصدير.
  - `src/utils/sceneActors.ts` و`src/utils/actorRenderer.ts` و`src/components/panels/StudioPanel.tsx`: خزنة السيارات (6) والأشخاص (6)، لوحة الإخراج 3D بـ 4 تبويبات وحركات دخول GSAP، التوجيه بالمس، تسجيل المسار الحي، وسجل الإجراءات الزمني.
- **معمارية الكود الاحترافية**:
  - `src/types/editor.ts`: نماذج البيانات الاحترافية (انتقالات المقاطع، التحويل المكاني، تحريك المقاطع وKen Burns، تحريك النصوص/الملصقات، تجميد الإطار، وتلاشي الصوت).
  - `src/utils/easing.ts`: منحنيات تخفيف مقيدة (`easeOutCubic`, `easeInOutCubic`, `easeOutBack`)، محرك حركة الطبقات (`typewriter`, `pop`, `slide-up`, `fade`)، حركة المقاطع (`ken-burns` وغيرها)، كشف نافذة الانتقالات، والمحاذاة المغناطيسية 50%.
  - `src/utils/timelineOps.ts`: دوال نقية ومختبرة لعمليات المقاطع (split, trim, duplicate, delete, speed, reorder, transform, transition, animation, freeze-frame).
  - `src/utils/projectStorage.ts`: حفظ تلقائي فوري في `localStorage` + تصدير/استيراد ملفات `.rwscap.json` مع تحقق أمني صارم ضد القيم الفاسدة وتنقية روابط `blob:` المؤقتة.
  - `src/utils/demoRenderer.ts`: محرك الرسم والتركيب الموحد (Canvas 2D) مع مزج 6 انتقالات سينمائية، تحويلات مكانية، حركات مقاطع وطبقات، وفلاتر.
  - `src/utils/audioSynth.ts`: محرك Web Audio مع تلاشي دخول/خروج (`fadeIn`/`fadeOut`)، مقياس ذروة صوتي حي، وبث `MediaStreamDestination` لدمج الصوت في التصدير.
  - `src/utils/exportVideo.ts`: مصدّر فيديو + صوت حقيقي عبر `Canvas.captureStream` + `Web Audio MediaStream` + `MediaRecorder` (.webm) مع تحرير تلقائي للذاكرة.
  - `src/components/panels/`: `TransitionPanel`, `TransformPanel`, `AnimationPanel`, `TextPanel` (مع تعديل فوري وتحريك), `StickersPanel` (مع تحريك), `AudioPanel` (مع تلاشي صوتي), بالإضافة إلى ألواح CapCut الأصلية.
- **نظام المهارات المدمج**: **126 مهارة (`SKILL.md`)** عبر 8 حزم + 12 قاعدة هندسية + خادم `blender-mcp` + حزمة `mg-styles-15` تحت `.agents/` (بما في ذلك حزمة `video-motion-repos` من GitHub: `anatomy-reveal`, `anatomy`, `blender-mcp`, `video-shotcraft`, `huashu-motion`, `animate`, `lemo-opuscar`, `mg-styles-15`) + مكتبتا **`three` (`@types/three`)** و**`gsap`** في `package.json`. مفهرسة في `.agents/skills/registry.json` و`.agents/skills/video-motion-repos/CATALOG.md`.
- **منظومة الإنتاج والـ Video Manifest (`ai-motion-master-architect` + `ai-motion-production-architect`)**:
  - `.agents/skills/ai-motion-master-architect/SKILL.md` و`.agents/skills/ai-motion-production-architect/SKILL.md`: المهارتان مسجّلتان في `.agents/skills/registry.json` (**128 مهارة** عبر 10 حزم) وموجّهتان مع أوامر التشغيل الثمانية (`/interview-me`, `/analyze-project`, `/deconstruct-ref`, `/build-manifest`, `/plan-timeline`, `/render-preview`, `/director-review`, `/learn-feedback`) في `AGENTS.md`.
  - `public/manifest/{video-manifest,assets-catalog,motion-specs,templates-catalog,review-log}.json` + `public/manifest/video-manifest.md` + `public/manifest-viewer.html`: بنية Video Manifest معيارية تضم `Reference Motion Specs`، قاموس الأصول الدلالي (`tags`, `approved_contexts`, `forbidden_contexts`)، وعارض HTML تفاعلي (`/manifest-viewer.html`).
  - `src/utils/productionManifest.ts`: المشهد المرجعي الكامل (`desert-station-reference`) + 3 قوالب قابلة لإعادة الاستخدام + لوحة Storyboard من 4 لقطات (`buildStoryboardBeats` — قاعدة No Blind Renders) + سجل التعلم الدائم (`/learn-feedback` عبر `rwscap-manifest-learned-rules-v1`) + مدقق **Video Director QA** الآلي (`runVideoDirectorAudit`) المدمج في تبويب «قوالب/QA» داخل `StudioPanel.tsx`.
- **الاختبارات والتحقق**: Vitest مُعدّ (`npm test` مع `vitest.config.ts`) بـ **63 اختباراً** للوحدات النقية (تشمل فحص نعومة الحركة والتوجيه المماسي والسرعة والالتزام بالطريق عبر 720 إطاراً بسرعة 60fps، وفحص لوحة Storyboard وقاموس الأصول وسجل التعلم الدائم) + `npm run typecheck` + `npm run build`.

## حدود البيئة المعروفة (Environment Facts)

- Node v22 + npm 10 + Python 3.11 + ImageMagick متوفرة في الـ sandbox.
- متصفح Chromium / Playwright غير مثبت محلياً في الـ sandbox؛ التحقق الآلي يعتمد على Vitest + `tsc --noEmit` + `vite build` + فحص HTTP للخادم.
