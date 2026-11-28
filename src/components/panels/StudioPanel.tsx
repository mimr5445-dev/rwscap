import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  CarModelId,
  DEFAULT_STUDIO_CONFIG,
  ExportSettings,
  PersonModelId,
  ProjectState,
  SceneActor,
  StudioConfig,
} from '../../types/editor';
import { getVaultActorPreviewUrl } from '../../utils/actorRenderer';
import {
  PRODUCTION_TEMPLATES,
  ProductionTemplateId,
  runVideoDirectorAudit,
} from '../../utils/productionManifest';
import {
  buildActionTimelineLog,
  CAR_VAULT,
  PERSON_VAULT,
} from '../../utils/sceneActors';
import {
  AUTO_DIRECTOR_SCENARIOS,
  AutoDirectorScenarioId,
  STUDIO_CAMERA_PRESETS,
  STUDIO_EASE_PRESETS,
  STUDIO_FILM_STYLES,
  STUDIO_LIGHTING_PRESETS,
} from '../../utils/studioEngine';
import { formatTimecode } from '../../utils/time';
import { ToolSheet } from './ToolSheet';

interface StudioPanelProps {
  project: ProjectState;
  exportSettings: ExportSettings;
  actors: SceneActor[];
  studioConfig: StudioConfig;
  selectedActorId: string | null;
  currentTime: number;
  totalDuration: number;
  isRecordingMotion: boolean;
  onSelectActor: (id: string | null) => void;
  onSpawnCar: (modelId: CarModelId) => void;
  onSpawnPerson: (modelId: PersonModelId) => void;
  onUpdateActor: (id: string, patch: Partial<SceneActor>) => void;
  onUpdateStudioConfig: (patch: Partial<StudioConfig>) => void;
  onApplyAutoDirector: (scenarioId: AutoDirectorScenarioId) => void;
  onApplyProductionTemplate: (templateId: ProductionTemplateId, customTitle?: string) => void;
  onClearActorPath: (id: string) => void;
  onDeleteActor: (id: string) => void;
  onToggleRecordMotion: () => void;
  onJumpToTime: (time: number) => void;
  onUseDesertStationBackdrop: () => void;
  onUploadSceneImage: (file: File) => void;
  onExtendDuration: (extraSec: number) => void;
  onClose: () => void;
}

type StudioTab = 'director' | 'cars' | 'people' | 'production' | 'scene';

export const StudioPanel: React.FC<StudioPanelProps> = ({
  project,
  exportSettings,
  actors,
  studioConfig,
  selectedActorId,
  currentTime,
  totalDuration,
  isRecordingMotion,
  onSelectActor,
  onSpawnCar,
  onSpawnPerson,
  onUpdateActor,
  onUpdateStudioConfig,
  onApplyAutoDirector,
  onApplyProductionTemplate,
  onClearActorPath,
  onDeleteActor,
  onToggleRecordMotion,
  onJumpToTime,
  onUseDesertStationBackdrop,
  onUploadSceneImage,
  onExtendDuration,
  onClose,
}) => {
  const [tab, setTab] = useState<StudioTab>('director');
  const [templateTitle, setTemplateTitle] = useState('');
  const backdropInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const cfg = studioConfig ?? DEFAULT_STUDIO_CONFIG;
  const selectedActor = actors.find((a) => a.id === selectedActorId) || null;
  const actionLog = useMemo(() => buildActionTimelineLog(actors), [actors]);
  const qaReport = useMemo(
    () => runVideoDirectorAudit(project, exportSettings),
    [project, exportSettings],
  );

  // Smooth GSAP GPU-only stagger reveal on tab switch (honoring prefers-reduced-motion)
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const items = el.querySelectorAll('[data-gsap-card]');
    if (items.length === 0) return;
    const tween = gsap.fromTo(
      items,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.24, stagger: 0.025, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
    return () => {
      tween.kill();
    };
  }, [tab]);

  return (
    <ToolSheet title="استوديو المشهد · Three.js 3D + GSAP" onClose={onClose}>
      <input
        ref={backdropInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadSceneImage(f);
          e.target.value = '';
        }}
      />

      {/* 5-Tab Pro Studio Switcher */}
      <div className="grid grid-cols-5 gap-1 mb-3 bg-[#141517] p-1 rounded-xl">
        {(
          [
            ['director', 'الإخراج'],
            ['cars', `سيارات (${CAR_VAULT.length})`],
            ['people', `أشخاص (${PERSON_VAULT.length})`],
            ['production', `قوالب/QA`],
            ['scene', `السجل (${actionLog.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-1.5 px-1 rounded-lg text-[10.5px] font-medium transition-colors cursor-pointer truncate ${
              tab === id
                ? 'bg-[#00CAE0] text-[#09181C] font-semibold'
                : 'text-[#BDBDBD] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Interactive Tip & Live Record Toggle */}
      <div className="flex items-center justify-between gap-2 mb-3 px-2.5 py-2 rounded-xl bg-[#24272B] border border-white/5">
        <p className="text-[11px] text-[#CFCFCF] leading-snug">
          {selectedActor
            ? `المحدد: «${selectedActor.name}» — المس الصورة لتوجيهه أو اسحبه لتسجيل المسار.`
            : 'اختر إخراجاً جاهزاً أو أضف سيارة/شخصاً من الخزنة ثم المس الصورة للتحريك.'}
        </p>
        <button
          type="button"
          onClick={onToggleRecordMotion}
          className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
            isRecordingMotion
              ? 'bg-[#E53945] text-white'
              : 'bg-[#32363C] text-[#EAEAEA] hover:bg-[#3D4249]'
          }`}
        >
          {isRecordingMotion ? '● إيقاف' : '● تسجيل بالمس'}
        </button>
      </div>

      <div ref={contentRef}>
        {/* TAB 1: 3D DIRECTOR (Three.js + GSAP + Anatomy Reveal + Shotcraft + MG-Styles-15) */}
        {tab === 'director' && (
          <div className="space-y-3.5">
            {/* Engine + Particles Quick Controls */}
            <div data-gsap-card className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ engine: '3d' })}
                className={`py-2 px-2 rounded-xl text-[11.5px] font-semibold border transition cursor-pointer ${
                  cfg.engine === '3d'
                    ? 'bg-[#00CAE0]/18 border-[#00CAE0] text-[#7DF3FF]'
                    : 'bg-[#24272B] border-white/5 text-[#BDBDBD]'
                }`}
              >
                محرك 3D Three.js
              </button>
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ engine: '2d' })}
                className={`py-2 px-2 rounded-xl text-[11.5px] font-semibold border transition cursor-pointer ${
                  cfg.engine === '2d'
                    ? 'bg-[#00CAE0]/18 border-[#00CAE0] text-[#7DF3FF]'
                    : 'bg-[#24272B] border-white/5 text-[#BDBDBD]'
                }`}
              >
                كلاسيك 2D
              </button>
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ particles: !cfg.particles })}
                className={`py-2 px-2 rounded-xl text-[11.5px] font-medium border transition cursor-pointer ${
                  cfg.particles
                    ? 'bg-[#2B373B] border-[#00CAE0]/50 text-[#C8F5FA]'
                    : 'bg-[#24272B] border-white/5 text-[#9A9A9A]'
                }`}
              >
                غبار 3D: {cfg.particles ? 'مفعّل' : 'مغلق'}
              </button>
            </div>

            {/* One-Tap Auto Director Choreography Presets */}
            <div data-gsap-card className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9A9A9A]">
                <span>إخراج تلقائي بضغطة واحدة (Shotcraft + Anatomy + MG-15)</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {AUTO_DIRECTOR_SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => onApplyAutoDirector(sc.id)}
                    className="text-right p-2 rounded-xl bg-[#25282D] hover:bg-[#2F343B] border border-white/5 hover:border-[#00CAE0]/60 transition active:scale-[0.98] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11.5px] font-semibold text-white truncate">
                        {sc.title}
                      </span>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-[#00CAE0]/15 text-[#00CAE0] shrink-0">
                        {sc.badge}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#9A9A9A] mt-0.5 line-clamp-1">{sc.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Anatomy Reveal — 3D Exploded Parts Control */}
            <div
              data-gsap-card
              className="p-2.5 rounded-xl bg-[#22262B] border border-white/5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#EAEAEA]">
                  تفكيك الأجزاء 3D (Anatomy Reveal) · {Math.round(cfg.explodeAmount * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateStudioConfig({
                      engine: '3d',
                      autoExplodePulse: !cfg.autoExplodePulse,
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium transition cursor-pointer ${
                    cfg.autoExplodePulse
                      ? 'bg-[#00CAE0] text-[#09181C]'
                      : 'bg-[#31363D] text-[#D0D0D0]'
                  }`}
                >
                  {cfg.autoExplodePulse ? 'نبض تلقائي ✓' : 'نبض تلقائي'}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={Math.round(cfg.explodeAmount * 100)}
                onChange={(e) =>
                  onUpdateStudioConfig({
                    engine: '3d',
                    explodeAmount: Number(e.target.value) / 100,
                  })
                }
                className="cap-slider w-full"
                dir="ltr"
                aria-label="نسبة التفكيك ثلاثي الأبعاد"
              />
            </div>

            {/* 3D Lighting Mood */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#9A9A9A]">إضاءة المشهد ثلاثية الأبعاد</div>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_LIGHTING_PRESETS.map((lt) => {
                  const active = cfg.lighting === lt.id;
                  return (
                    <button
                      key={lt.id}
                      type="button"
                      onClick={() => onUpdateStudioConfig({ lighting: lt.id })}
                      className={`flex items-center gap-2 p-2 rounded-xl border text-right transition cursor-pointer ${
                        active
                          ? 'bg-[#17363D]/80 border-[#00CAE0] text-white'
                          : 'bg-[#25272B] border-white/5 text-[#CCCCCC] hover:border-white/20'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                        style={{ background: lt.swatch }}
                      />
                      <span className="text-[11px] font-medium truncate">{lt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* GSAP Cinematic Camera Shots */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#9A9A9A]">لقطات الكاميرا السينمائية (GSAP Director)</div>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_CAMERA_PRESETS.map((cam) => {
                  const active = cfg.cameraPreset === cam.id;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => onUpdateStudioConfig({ cameraPreset: cam.id })}
                      className={`py-1.5 px-2 rounded-xl border text-center transition cursor-pointer ${
                        active
                          ? 'bg-[#00CAE0] border-[#00CAE0] text-[#09181C] font-semibold'
                          : 'bg-[#25272B] border-white/5 text-[#DCDCDC] hover:bg-[#2F3338]'
                      }`}
                    >
                      <div className="text-[11px] truncate">{cam.label}</div>
                      <div
                        className={`text-[9.5px] ${
                          active ? 'text-[#0B2D35]' : 'text-[#888888]'
                        }`}
                      >
                        {cam.badge}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Film & Motion-Design Styles (mg-styles-15 + lemo-opuscar + Anatomy) */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#9A9A9A]">الأساليب البصرية (MG-Styles-15 · Lemo-Opuscar)</div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {STUDIO_FILM_STYLES.map((st) => {
                  const active = cfg.filmStyle === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onUpdateStudioConfig({ filmStyle: st.id })}
                      className={`shrink-0 w-[82px] p-1.5 rounded-xl border text-center transition cursor-pointer ${
                        active
                          ? 'bg-[#17363D] border-[#00CAE0]'
                          : 'bg-[#25272B] border-white/5 hover:border-white/20'
                      }`}
                    >
                      <div
                        className="w-full h-7 rounded-lg mb-1 border border-white/10"
                        style={{ background: st.swatch }}
                      />
                      <div className="text-[10.5px] font-medium text-white truncate">{st.label}</div>
                      <div className="text-[9px] text-[#8FAAB0]">{st.sourceSkill}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* GSAP Motion Easing Curves */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#9A9A9A]">منحنى حركة العناصر (GSAP Easing)</div>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_EASE_PRESETS.map((ez) => {
                  const active = cfg.motionEase === ez.id;
                  return (
                    <button
                      key={ez.id}
                      type="button"
                      onClick={() => onUpdateStudioConfig({ motionEase: ez.id })}
                      className={`py-1.5 px-2 rounded-lg border text-[10.5px] transition cursor-pointer ${
                        active
                          ? 'bg-[#17363D] border-[#00CAE0] text-[#7DF3FF] font-semibold'
                          : 'bg-[#24262A] border-white/5 text-[#CCCCCC]'
                      }`}
                    >
                      {ez.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CARS VAULT */}
        {tab === 'cars' && (
          <div className="grid grid-cols-3 gap-2">
            {CAR_VAULT.map((car) => {
              const thumb = getVaultActorPreviewUrl('car', car.modelId);
              return (
                <button
                  key={car.modelId}
                  data-gsap-card
                  type="button"
                  onClick={() => onSpawnCar(car.modelId)}
                  className="group flex flex-col items-center p-2 rounded-xl bg-[#26282C] hover:bg-[#30343A] border border-white/5 hover:border-[#00CAE0]/60 active:scale-95 transition cursor-pointer"
                >
                  <div className="w-full h-[54px] flex items-center justify-center overflow-hidden rounded-lg bg-[#1D1F22]">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={car.name}
                        className="w-full h-full object-contain"
                        draggable={false}
                      />
                    ) : (
                      <span
                        className="w-8 h-4 rounded"
                        style={{ backgroundColor: car.primaryColor }}
                      />
                    )}
                  </div>
                  <span className="text-[11.5px] font-medium text-[#EFEFEF] mt-1.5 truncate max-w-full">
                    {car.name}
                  </span>
                  <span className="text-[10px] text-[#8E8E8E]">{car.subtitle}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 3: PEOPLE VAULT */}
        {tab === 'people' && (
          <div className="grid grid-cols-3 gap-2">
            {PERSON_VAULT.map((person) => {
              const thumb = getVaultActorPreviewUrl('person', person.modelId);
              return (
                <button
                  key={person.modelId}
                  data-gsap-card
                  type="button"
                  onClick={() => onSpawnPerson(person.modelId)}
                  className="group flex flex-col items-center p-2 rounded-xl bg-[#26282C] hover:bg-[#30343A] border border-white/5 hover:border-[#00CAE0]/60 active:scale-95 transition cursor-pointer"
                >
                  <div className="w-full h-[54px] flex items-center justify-center overflow-hidden rounded-lg bg-[#1D1F22]">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={person.name}
                        className="w-full h-full object-contain"
                        draggable={false}
                      />
                    ) : (
                      <span
                        className="w-5 h-7 rounded-full"
                        style={{ backgroundColor: person.primaryColor }}
                      />
                    )}
                  </div>
                  <span className="text-[11.5px] font-medium text-[#EFEFEF] mt-1.5 truncate max-w-full">
                    {person.name}
                  </span>
                  <span className="text-[10px] text-[#8E8E8E]">{person.subtitle}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 4: REUSABLE TEMPLATES, VIDEO MANIFEST & VIDEO DIRECTOR QA */}
        {tab === 'production' && (
          <div className="space-y-3">
            {/* Manifest Viewer Link & Custom Template Title Input */}
            <div data-gsap-card className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#22262B] border border-white/5">
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white truncate">
                  منظومة الإنتاج (Video Manifest + QA)
                </div>
                <div className="text-[10px] text-[#9A9A9A]">
                  قوالب قابلة لإعادة الاستخدام + مدقق Video Director المستقل
                </div>
              </div>
              <a
                href="/manifest-viewer.html"
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[#17363D] border border-[#00CAE0]/60 text-[#7DF3FF] text-[10.5px] font-semibold hover:bg-[#1E4750]"
              >
                فتح Manifest ↗
              </a>
            </div>

            {/* Reusable Production Templates (Section 13 Priorities 3 & 4) */}
            <div data-gsap-card className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#9A9A9A]">
                  المشهد المرجعي والقوالب (فصل المحتوى عن الحركة):
                </span>
              </div>
              <input
                type="text"
                value={templateTitle}
                onChange={(e) => setTemplateTitle(e.target.value)}
                placeholder="عنوان مخصص اختياري (يُحقن داخل القالب)..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#191B1E] border border-white/10 text-[11.5px] text-white placeholder-[#777] focus:outline-none focus:border-[#00CAE0]"
              />
              <div className="space-y-1.5">
                {PRODUCTION_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onApplyProductionTemplate(tpl.id, templateTitle.trim() || undefined)}
                    className="w-full text-right p-2.5 rounded-xl bg-[#25282D] hover:bg-[#2F343B] border border-white/5 hover:border-[#00CAE0]/70 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-white truncate">
                        {tpl.name}
                      </span>
                      <span
                        className={`text-[9.5px] px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                          tpl.isReferenceScene
                            ? 'bg-[#00CAE0] text-[#09181C]'
                            : 'bg-[#00CAE0]/15 text-[#7DF3FF]'
                        }`}
                      >
                        {tpl.badge}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#9A9A9A] mt-0.5">{tpl.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Video Director Independent QA Report (Sections 9, 10 & 15) */}
            <div data-gsap-card className="p-2.5 rounded-xl bg-[#202327] border border-white/5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#EAEAEA]">
                  تقرير Video Director QA للمشروع الحالي
                </span>
                <div className="flex items-center gap-1 text-[10px] tabular-nums">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    PASS {qaReport.summary.passedGates}
                  </span>
                  {qaReport.summary.failedGates > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300">
                      FAIL {qaReport.summary.failedGates}
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                    NOT TESTED {qaReport.summary.notTestedGates}
                  </span>
                </div>
              </div>

              {/* Acceptance Gates */}
              <div className="space-y-1">
                {qaReport.acceptanceGates.map((gate) => (
                  <div
                    key={gate.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#191B1F] text-[10.5px]"
                  >
                    <span className="text-[#D8D8D8] truncate">{gate.label}</span>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                        gate.status === 'PASS'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : gate.status === 'FAIL'
                            ? 'bg-red-500/20 text-red-300'
                            : gate.status === 'NOT_TESTED'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-white/10 text-[#A8A8A8]'
                      }`}
                    >
                      {gate.status}
                    </span>
                  </div>
                ))}
              </div>

              {/* Timestamped Findings */}
              {qaReport.findings.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-white/10">
                  <div className="text-[10.5px] text-[#9A9A9A]">
                    ملاحظات المراجعة ({qaReport.findings.length}) — اضغط للانتقال للوقت:
                  </div>
                  {qaReport.findings.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onJumpToTime(f.time)}
                      className="w-full text-right p-2 rounded-lg bg-[#272A30] hover:bg-[#30343B] transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-semibold text-white truncate">
                          [{f.severity}] {f.scene}
                        </span>
                        <span className="text-[10px] text-[#00CAE0] tabular-nums shrink-0" dir="ltr">
                          {formatTimecode(f.time)}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#C8C8C8] mt-0.5">{f.description}</p>
                      <p className="text-[9.5px] text-[#8FAAB0] mt-0.5">التعديل: {f.fix}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: SCENE ACTORS, SETTINGS & RECORDED ACTIONS LOG */}
        {tab === 'scene' && (
          <div className="space-y-3">
            {/* Scene Backdrop & Duration Controls */}
            <div data-gsap-card className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onUseDesertStationBackdrop}
                className="py-2 px-2 rounded-xl bg-[#26292E] hover:bg-[#31353B] text-[11px] text-[#00CAE0] font-medium cursor-pointer"
              >
                محطة الصحراء
              </button>
              <button
                type="button"
                onClick={() => backdropInputRef.current?.click()}
                className="py-2 px-2 rounded-xl bg-[#26292E] hover:bg-[#31353B] text-[11px] text-[#EAEAEA] font-medium cursor-pointer"
              >
                تغيير الصورة
              </button>
              <button
                type="button"
                onClick={() => onExtendDuration(5)}
                className="py-2 px-2 rounded-xl bg-[#26292E] hover:bg-[#31353B] text-[11px] text-[#EAEAEA] font-medium tabular-nums cursor-pointer"
              >
                +5ث ({Math.round(totalDuration)}s)
              </button>
            </div>

            {/* Active Actors in Scene */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#8E8E8E]">
                العناصر داخل المشهد ({actors.length}) — الوقت الحالي {formatTimecode(currentTime)}:
              </div>
              {actors.length === 0 ? (
                <p className="text-[12px] text-[#7D7D7D] py-3 text-center bg-[#232529] rounded-xl">
                  لا توجد سيارات أو أشخاص بعد. أضفهم من الخزنة!
                </p>
              ) : (
                actors.map((actor) => {
                  const isSel = actor.id === selectedActorId;
                  return (
                    <div
                      key={actor.id}
                      onClick={() => onSelectActor(actor.id)}
                      className={`p-2.5 rounded-xl border transition cursor-pointer ${
                        isSel
                          ? 'bg-[#17363D]/80 border-[#00CAE0]'
                          : 'bg-[#25272B] border-white/5 hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: actor.primaryColor }}
                          />
                          <span className="text-[12.5px] font-medium text-white truncate">
                            {actor.name}
                          </span>
                          <span className="text-[10.5px] text-[#9AC9D1] tabular-nums shrink-0">
                            ({actor.keyframes.length} نقاط)
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearActorPath(actor.id);
                            }}
                            className="text-[10.5px] text-[#FFD447] hover:underline cursor-pointer"
                          >
                            مسح المسار
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteActor(actor.id);
                            }}
                            className="text-[10.5px] text-[#FF7B7B] hover:underline cursor-pointer"
                          >
                            حذف
                          </button>
                        </div>
                      </div>

                      {isSel && (
                        <div
                          className="grid grid-cols-2 gap-3 mt-2.5 pt-2 border-t border-white/10"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label className="flex flex-col gap-1 text-[10.5px] text-[#C4DDE2]">
                            <span>الحجم {Math.round(actor.scale * 100)}%</span>
                            <input
                              type="range"
                              min={60}
                              max={170}
                              step={5}
                              value={Math.round(actor.scale * 100)}
                              onChange={(e) =>
                                onUpdateActor(actor.id, { scale: Number(e.target.value) / 100 })
                              }
                              className="cap-slider"
                              dir="ltr"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-[10.5px] text-[#C4DDE2]">
                            <span>السرعة {Math.round(actor.speed)}</span>
                            <input
                              type="range"
                              min={5}
                              max={35}
                              step={1}
                              value={Math.round(actor.speed)}
                              onChange={(e) =>
                                onUpdateActor(actor.id, { speed: Number(e.target.value) })
                              }
                              className="cap-slider"
                              dir="ltr"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Chronological Recorded Action Log */}
            {actionLog.length > 0 && (
              <div data-gsap-card className="space-y-1.5 pt-1 border-t border-[#2C2E32]">
                <div className="text-[11px] text-[#8E8E8E]">
                  سجل الإجراءات المسجّلة على الخط الزمني (اضغط للانتقال للوقت):
                </div>
                <div className="space-y-1 max-h-[140px] overflow-y-auto no-scrollbar">
                  {actionLog.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        onSelectActor(entry.actorId);
                        onJumpToTime(entry.fromTime);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#23262A] hover:bg-[#2E3238] text-right transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: entry.primaryColor }}
                        />
                        <span className="text-[11.5px] text-[#EFEFEF] truncate">
                          {entry.actorName}: {entry.label}
                        </span>
                      </div>
                      <span className="text-[10.5px] text-[#00CAE0] tabular-nums shrink-0" dir="ltr">
                        {formatTimecode(entry.fromTime)} → {formatTimecode(entry.toTime)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ToolSheet>
  );
};
