import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ActorKind,
  ActorSoundId,
  CarModelId,
  DEFAULT_STUDIO_CONFIG,
  ExportSettings,
  LibraryAsset,
  PersonModelId,
  ProjectState,
  PropModelId,
  SceneActor,
  SceneBackdropId,
  StudioConfig,
} from '../../types/editor';
import { getVaultActorPreviewUrl } from '../../utils/actorRenderer';
import {
  ACTOR_SOUND_PROFILES,
  AssetLibraryState,
  CreateAssetInput,
  DEFAULT_PROPS_LIBRARY,
  DESERT_EDITORIAL_SWATCHES,
  getDefaultSoundForModel,
  getSoundProfile,
} from '../../utils/assetLibrary';
import { audioEngine } from '../../utils/audioSynth';
import {
  appendLearnedManifestRule,
  buildStoryboardBeats,
  deleteLearnedManifestRule,
  LearnedManifestRule,
  loadLearnedManifestRules,
  PRODUCTION_TEMPLATES,
  ProductionTemplateId,
  runVideoDirectorAudit,
} from '../../utils/productionManifest';
import { buildActionTimelineLog } from '../../utils/sceneActors';
import { detectSceneBackdropId, SCENE_CATALOG } from '../../utils/sceneCatalog';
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
  assetLibrary: AssetLibraryState;
  studioConfig: StudioConfig;
  selectedActorId: string | null;
  currentTime: number;
  totalDuration: number;
  isRecordingMotion: boolean;
  onSelectActor: (id: string | null) => void;
  onSpawnLibraryAsset: (asset: LibraryAsset) => void;
  onCreateLibraryAsset: (input: CreateAssetInput) => void;
  onDeleteLibraryAsset: (assetId: string) => void;
  onResetAssetLibrary: () => void;
  onExportAssetLibraryFile: () => void;
  onImportAssetLibraryFile: (file: File) => void;
  onUpdateActor: (id: string, patch: Partial<SceneActor>) => void;
  onUpdateStudioConfig: (patch: Partial<StudioConfig>) => void;
  onApplyAutoDirector: (scenarioId: AutoDirectorScenarioId) => void;
  onApplyProductionTemplate: (templateId: ProductionTemplateId, customTitle?: string) => void;
  onClearActorPath: (id: string) => void;
  onDeleteActor: (id: string) => void;
  onToggleRecordMotion: () => void;
  onJumpToTime: (time: number) => void;
  onSelectSceneBackdrop: (sceneId: SceneBackdropId) => void;
  onUseDesertStationBackdrop: () => void;
  onUploadSceneImage: (file: File) => void;
  onExtendDuration: (extraSec: number) => void;
  onClose: () => void;
}

type StudioTab = 'director' | 'cars' | 'people' | 'props' | 'production' | 'scene';

const PROP_SHAPES: Array<{ id: PropModelId; label: string; spriteUrl: string }> = [
  { id: 'house_dark', label: 'منزل داكن', spriteUrl: '/assets/props/house-dark.png' },
  { id: 'townhouse_dark', label: 'عمارة 3 طوابق', spriteUrl: '/assets/props/townhouse-dark.png' },
  { id: 'villa_dark', label: 'فيلا داكنة', spriteUrl: '/assets/props/villa-dark.png' },
  { id: 'street_lamp', label: 'عمود إنارة', spriteUrl: '/assets/props/street-lamp.png' },
  { id: 'iso_tree', label: 'شجرة إيزومترية', spriteUrl: '/assets/props/iso-tree.png' },
  { id: 'park_bench', label: 'مقعد رصيف', spriteUrl: '/assets/props/park-bench.png' },
  { id: 'trash_bin', label: 'سلة مهملات', spriteUrl: '/assets/props/trash-bin.png' },
];

const CAR_SHAPES: Array<{ id: CarModelId; label: string }> = [
  { id: 'sedan', label: 'سيدان أصلية' },
  { id: 'pickup', label: 'بيك-أب' },
  { id: 'suv', label: 'جيب SUV' },
  { id: 'truck', label: 'شاحنة نقل' },
  { id: 'van', label: 'فان رحلات' },
  { id: 'sport', label: 'كوبيه رياضية' },
  { id: 'police', label: 'دورية طريق' },
  { id: 'moto', label: 'دراجة صحراوية' },
];

const PERSON_SHAPES: Array<{ id: PersonModelId; label: string }> = [
  { id: 'traveler', label: 'مسافر بحقيبة' },
  { id: 'attendant', label: 'عامل محطة' },
  { id: 'driver', label: 'سائق' },
  { id: 'explorer', label: 'مستكشف' },
  { id: 'photographer', label: 'مصوّر' },
  { id: 'biker', label: 'راكب دراجة' },
];

export const StudioPanel: React.FC<StudioPanelProps> = ({
  project,
  exportSettings,
  actors,
  assetLibrary,
  studioConfig,
  selectedActorId,
  currentTime,
  totalDuration,
  isRecordingMotion,
  onSelectActor,
  onSpawnLibraryAsset,
  onCreateLibraryAsset,
  onDeleteLibraryAsset,
  onResetAssetLibrary,
  onExportAssetLibraryFile,
  onImportAssetLibraryFile,
  onUpdateActor,
  onUpdateStudioConfig,
  onApplyAutoDirector,
  onApplyProductionTemplate,
  onClearActorPath,
  onDeleteActor,
  onToggleRecordMotion,
  onJumpToTime,
  onSelectSceneBackdrop,
  onUseDesertStationBackdrop,
  onUploadSceneImage,
  onExtendDuration,
  onClose,
}) => {
  const [tab, setTab] = useState<StudioTab>('cars');
  const [templateTitle, setTemplateTitle] = useState('');
  const [playingSoundKey, setPlayingSoundKey] = useState<string | null>(null);
  const [creatorOpen, setCreatorOpen] = useState<ActorKind | null>(null);

  // Asset creator form state
  const [newName, setNewName] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newCarModel, setNewCarModel] = useState<CarModelId>('sedan');
  const [newPersonModel, setNewPersonModel] = useState<PersonModelId>('traveler');
  const [newPropModel, setNewPropModel] = useState<PropModelId>('house_dark');
  const [newPropSpriteUrl, setNewPropSpriteUrl] = useState<string>('/assets/props/house-dark.png');
  const [newPrimary, setNewPrimary] = useState('#CBBBA2');
  const [newAccent, setNewAccent] = useState('#5E564E');
  const [newSpeed, setNewSpeed] = useState<number>(8.5);
  const [newScale, setNewScale] = useState<number>(1.0);
  const [newSoundId, setNewSoundId] = useState<ActorSoundId>('engine_sedan');

  const backdropInputRef = useRef<HTMLInputElement>(null);
  const libraryImportRef = useRef<HTMLInputElement>(null);
  const propUploadRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const soundTimerRef = useRef<number | null>(null);

  const [learnedRules, setLearnedRules] = useState<LearnedManifestRule[]>(() =>
    loadLearnedManifestRules(),
  );
  const [newFeedbackRule, setNewFeedbackRule] = useState('');

  const cfg = studioConfig ?? DEFAULT_STUDIO_CONFIG;
  const activeSceneId = detectSceneBackdropId(project.clips[0]?.srcUrl);
  const selectedActor = actors.find((a) => a.id === selectedActorId) || null;
  const actionLog = useMemo(() => buildActionTimelineLog(actors), [actors]);
  const storyboardBeats = useMemo(() => buildStoryboardBeats(project), [project]);
  const qaReport = useMemo(
    () => runVideoDirectorAudit(project, exportSettings),
    [project, exportSettings],
  );

  useEffect(() => {
    return () => {
      audioEngine.stopSoundPreview();
      if (soundTimerRef.current) window.clearTimeout(soundTimerRef.current);
    };
  }, []);

  const handleToggleSoundPreview = (
    key: string,
    soundId: ActorSoundId,
    customSoundUrl?: string,
  ) => {
    if (playingSoundKey === key) {
      audioEngine.stopSoundPreview();
      setPlayingSoundKey(null);
      return;
    }
    if (soundTimerRef.current) window.clearTimeout(soundTimerRef.current);
    const started = audioEngine.previewActorSound(soundId, customSoundUrl);
    if (started) {
      setPlayingSoundKey(key);
      soundTimerRef.current = window.setTimeout(() => {
        setPlayingSoundKey((cur) => (cur === key ? null : cur));
      }, 1850);
    }
  };

  const openCreatorFor = (kind: ActorKind) => {
    if (creatorOpen === kind) {
      setCreatorOpen(null);
      return;
    }
    setCreatorOpen(kind);
    setNewName('');
    setNewSubtitle('');
    if (kind === 'car') {
      setNewCarModel('sedan');
      setNewPrimary('#CBBBA2');
      setNewAccent('#6E655A');
      setNewSpeed(8.5);
      setNewScale(1.0);
      setNewSoundId('engine_sedan');
    } else if (kind === 'person') {
      setNewPersonModel('traveler');
      setNewPrimary('#4C828C');
      setNewAccent('#D9C9AE');
      setNewSpeed(2.8);
      setNewScale(0.95);
      setNewSoundId('person_footsteps');
    } else {
      setNewPropModel('house_dark');
      setNewPropSpriteUrl('/assets/props/house-dark.png');
      setNewPrimary('#34353C');
      setNewAccent('#F2F4F8');
      setNewSpeed(0);
      setNewScale(1.0);
      setNewSoundId('silent');
    }
  };

  const handleSaveNewAsset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatorOpen || !newName.trim()) return;
    const modelId =
      creatorOpen === 'car'
        ? newCarModel
        : creatorOpen === 'person'
          ? newPersonModel
          : newPropModel;
    onCreateLibraryAsset({
      kind: creatorOpen,
      name: newName.trim(),
      subtitle: newSubtitle.trim() || undefined,
      modelId,
      primaryColor: newPrimary,
      accentColor: newAccent,
      defaultSpeed: creatorOpen === 'prop' ? 0 : newSpeed,
      defaultScale: newScale,
      soundId: creatorOpen === 'prop' ? 'silent' : newSoundId,
      spriteUrl: creatorOpen === 'prop' ? newPropSpriteUrl : undefined,
    });
    setCreatorOpen(null);
    setNewName('');
    setNewSubtitle('');
  };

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
      { opacity: 1, y: 0, duration: 0.22, stagger: 0.02, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
    return () => {
      tween.kill();
    };
  }, [tab]);

  const renderAssetLibraryTab = (kind: ActorKind) => {
    const items =
      kind === 'car'
        ? assetLibrary.vehicles
        : kind === 'person'
          ? assetLibrary.people
          : assetLibrary.props ?? DEFAULT_PROPS_LIBRARY;
    const isCreating = creatorOpen === kind;
    const relevantSounds = ACTOR_SOUND_PROFILES.filter(
      (s) => s.category === (kind === 'car' ? 'vehicle' : 'person') || s.id === 'silent',
    );
    const livePreviewThumb = isCreating
      ? kind === 'prop'
        ? newPropSpriteUrl
        : getVaultActorPreviewUrl(
            kind,
            kind === 'car' ? newCarModel : newPersonModel,
            newPrimary,
            newAccent,
          )
      : '';

    return (
      <div className="space-y-2.5">
        {/* Top Library Actions Bar: Create New Asset + Export/Import JSON + Reset */}
        <div
          data-gsap-card
          className="flex flex-wrap items-center justify-between gap-1.5 p-2 rounded-xl bg-[#202328] border border-white/5"
        >
          <button
            type="button"
            onClick={() => openCreatorFor(kind)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
              isCreating
                ? 'bg-[#363B42] text-white'
                : 'bg-[#00CAE0] text-[#09181C] hover:bg-[#19D4E8]'
            }`}
          >
            {isCreating
              ? '✕ إغلاق النموذج'
              : kind === 'car'
                ? '+ إنشاء آلية جديدة'
                : kind === 'person'
                  ? '+ إنشاء شخص جديد'
                  : '+ إنشاء مبنى/عنصر'}
          </button>

          <div className="flex items-center gap-1">
            <a
              href="/manifest/vehicles-people-library.json"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-lg bg-[#2A2E34] text-[#9FDCE3] hover:text-white text-[10px]"
              title="فتح ملف الآليات والأشخاص والأصوات الأصلي"
            >
              ملف الأصول ↗
            </a>
            <button
              type="button"
              onClick={onExportAssetLibraryFile}
              className="px-2 py-1 rounded-lg bg-[#2A2E34] hover:bg-[#343940] text-[#D8D8D8] text-[10px] cursor-pointer"
            >
              حفظ JSON
            </button>
            <button
              type="button"
              onClick={() => libraryImportRef.current?.click()}
              className="px-2 py-1 rounded-lg bg-[#2A2E34] hover:bg-[#343940] text-[#D8D8D8] text-[10px] cursor-pointer"
            >
              استيراد
            </button>
            <button
              type="button"
              onClick={onResetAssetLibrary}
              className="px-2 py-1 rounded-lg bg-[#2A2E34] hover:bg-[#3A3032] text-[#E6B8B8] text-[10px] cursor-pointer"
              title="استعادة الأصول الافتراضية"
            >
              استعادة
            </button>
          </div>
        </div>

        {/* Inline Asset Creator Form (Create custom vehicles or people with paired sound!) */}
        {isCreating && (
          <form
            onSubmit={handleSaveNewAsset}
            className="p-3 rounded-xl bg-[#1A2126] border border-[#00CAE0]/50 space-y-2.5"
          >
            <div className="flex items-center gap-3">
              <div className="w-[82px] h-[56px] rounded-lg bg-[#14171A] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                {livePreviewThumb && (
                  <img
                    src={livePreviewThumb}
                    alt="معاينة الأصل"
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
              <div className="flex-1 space-y-1.5 min-w-0">
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={kind === 'car' ? 'اسم الآلية (مثال: صهريج وقود)...' : 'اسم الشخص (مثال: مهندس صيانة)...'}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#121518] border border-white/10 text-[11.5px] text-white placeholder-[#777] focus:outline-none focus:border-[#00CAE0]"
                />
                <input
                  type="text"
                  value={newSubtitle}
                  onChange={(e) => setNewSubtitle(e.target.value)}
                  placeholder="وصف قصير (اختياري)..."
                  className="w-full px-2.5 py-1 rounded-lg bg-[#121518] border border-white/10 text-[10.5px] text-[#DCDCDC] placeholder-[#666] focus:outline-none focus:border-[#00CAE0]"
                />
              </div>
            </div>

            {/* Structural Archetype Shape Selector */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <div className="text-[10.5px] text-[#9EB6BC]">
                  {kind === 'car'
                    ? 'شكل الهيكل (مطابق لمنظور الشارع):'
                    : kind === 'person'
                      ? 'هيئة الشخصية:'
                      : 'نموذج المبنى / العنصر الإيزومتري:'}
                </div>
                {kind === 'prop' && (
                  <button
                    type="button"
                    onClick={() => propUploadRef.current?.click()}
                    className="px-2 py-0.5 rounded bg-[#273840] text-[#7DF3FF] text-[10px] hover:bg-[#304752] cursor-pointer"
                  >
                    + رفع صورة PNG
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(kind === 'car'
                  ? CAR_SHAPES
                  : kind === 'person'
                    ? PERSON_SHAPES
                    : PROP_SHAPES
                ).map((sh) => {
                  const active =
                    (kind === 'car'
                      ? newCarModel
                      : kind === 'person'
                        ? newPersonModel
                        : newPropModel) === sh.id;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => {
                        if (kind === 'car') {
                          const cid = sh.id as CarModelId;
                          setNewCarModel(cid);
                          setNewSoundId(getDefaultSoundForModel('car', cid));
                        } else if (kind === 'person') {
                          const pid = sh.id as PersonModelId;
                          setNewPersonModel(pid);
                          setNewSoundId(getDefaultSoundForModel('person', pid));
                        } else {
                          const prid = sh.id as PropModelId;
                          setNewPropModel(prid);
                          const hit = PROP_SHAPES.find((p) => p.id === prid);
                          if (hit) setNewPropSpriteUrl(hit.spriteUrl);
                        }
                      }}
                      className={`py-1 px-1 rounded-lg text-[10px] border transition cursor-pointer truncate ${
                        active
                          ? 'bg-[#00CAE0] border-[#00CAE0] text-[#09181C] font-semibold'
                          : 'bg-[#22272C] border-white/5 text-[#D2D2D2]'
                      }`}
                    >
                      {sh.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Colors matching Desert Station editorial palette + custom pickers */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <label className="flex items-center gap-1 text-[10.5px] text-[#B8CCD0]">
                  <span>أساسي</span>
                  <input
                    type="color"
                    value={newPrimary}
                    onChange={(e) => setNewPrimary(e.target.value)}
                    className="w-6 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10.5px] text-[#B8CCD0]">
                  <span>ثانوي</span>
                  <input
                    type="color"
                    value={newAccent}
                    onChange={(e) => setNewAccent(e.target.value)}
                    className="w-6 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1">
                {DESERT_EDITORIAL_SWATCHES.slice(0, 7).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewPrimary(hex)}
                    className={`w-4 h-4 rounded-full border cursor-pointer ${
                      newPrimary.toUpperCase() === hex ? 'border-[#00CAE0] scale-110' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`لون ${hex}`}
                  />
                ))}
              </div>
            </div>

            {/* Paired Sound Selector + Instant Preview Button */}
            <div className="flex items-center gap-1.5">
              <select
                value={newSoundId}
                onChange={(e) => setNewSoundId(e.target.value as ActorSoundId)}
                className="flex-1 px-2 py-1.5 rounded-lg bg-[#121518] border border-white/10 text-[11px] text-white focus:outline-none focus:border-[#00CAE0]"
                aria-label="اختيار صوت الأصل"
              >
                {relevantSounds.map((s) => (
                  <option key={s.id} value={s.id}>
                    🔊 {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleToggleSoundPreview('creator-preview', newSoundId)}
                className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-semibold shrink-0 cursor-pointer ${
                  playingSoundKey === 'creator-preview'
                    ? 'bg-[#E53945] text-white'
                    : 'bg-[#2A353B] text-[#7DF3FF] hover:bg-[#33434A]'
                }`}
              >
                {playingSoundKey === 'creator-preview' ? '■ إيقاف' : '🔊 تجربة'}
              </button>
            </div>

            {/* Natural Speed & Scale Sliders */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-[#B8CCD0]">
                <span>السرعة الطبيعية: {newSpeed.toFixed(1)}</span>
                <input
                  type="range"
                  min={kind === 'car' ? 5 : 1.8}
                  max={kind === 'car' ? 15 : 5}
                  step={0.2}
                  value={newSpeed}
                  onChange={(e) => setNewSpeed(Number(e.target.value))}
                  className="cap-slider"
                  dir="ltr"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-[#B8CCD0]">
                <span>الحجم: {Math.round(newScale * 100)}%</span>
                <input
                  type="range"
                  min={80}
                  max={135}
                  step={5}
                  value={Math.round(newScale * 100)}
                  onChange={(e) => setNewScale(Number(e.target.value) / 100)}
                  className="cap-slider"
                  dir="ltr"
                />
              </label>
            </div>

            <button
              type="submit"
              className="w-full py-1.5 rounded-lg bg-[#00CAE0] hover:bg-[#19D4E8] text-[#09181C] text-[11.5px] font-bold cursor-pointer"
            >
              حفظ الأصل في المكتبة وإضافته للقائمة
            </button>
          </form>
        )}

        {/* Asset Cards List — EACH Vehicle/Person has its Paired Sound Preview Button right beside it + Delete! */}
        {items.length === 0 ? (
          <div className="text-center py-5 px-3 rounded-xl bg-[#22252A] border border-white/5 space-y-2">
            <p className="text-[11.5px] text-[#9A9A9A]">
              لا توجد عناصر في هذه القائمة حالياً.
            </p>
            <button
              type="button"
              onClick={onResetAssetLibrary}
              className="px-3 py-1 rounded-lg bg-[#00CAE0]/20 text-[#7DF3FF] text-[11px] font-semibold cursor-pointer"
            >
              استعادة الأصول الافتراضية
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            {items.map((asset) => {
              const thumb =
                asset.kind === 'prop'
                  ? asset.spriteUrl || ''
                  : getVaultActorPreviewUrl(
                      asset.kind,
                      asset.modelId as CarModelId | PersonModelId,
                      asset.primaryColor,
                      asset.accentColor,
                    );
              const soundProf = getSoundProfile(asset.soundId);
              const soundKey = `lib-${asset.id}`;
              const isPlayingThisSound = playingSoundKey === soundKey;

              return (
                <div
                  key={asset.id}
                  data-gsap-card
                  className="flex items-center gap-2 p-2 rounded-xl bg-[#25282D] hover:bg-[#2C3036] border border-white/5 hover:border-[#00CAE0]/45 transition"
                >
                  {/* Isometric Preview Thumbnail */}
                  <button
                    type="button"
                    onClick={() => onSpawnLibraryAsset(asset)}
                    className="w-[70px] h-[50px] shrink-0 rounded-lg bg-[#1A1D21] border border-white/5 flex items-center justify-center overflow-hidden cursor-pointer"
                    title={`إضافة ${asset.name} إلى المشهد`}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={asset.name}
                        className="w-full h-full object-contain"
                        draggable={false}
                      />
                    ) : (
                      <span
                        className="w-7 h-4 rounded"
                        style={{ backgroundColor: asset.primaryColor }}
                      />
                    )}
                  </button>

                  {/* Asset Identity + Paired Sound Control right beside it */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-white truncate">
                        {asset.name}
                      </span>
                      {!asset.builtIn && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-[#00CAE0]/20 text-[#7DF3FF] shrink-0">
                          مخصص
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[#9A9A9A] truncate">
                      {asset.kind === 'prop'
                        ? asset.subtitle
                        : `${asset.subtitle} · سرعة ${asset.defaultSpeed.toFixed(1)}`}
                    </div>
                    {asset.kind !== 'prop' ? (
                      <div className="flex items-center gap-1.5 mt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSoundPreview(soundKey, asset.soundId, asset.customSoundUrl)
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium transition cursor-pointer ${
                            isPlayingThisSound
                              ? 'bg-[#00CAE0] text-[#09181C]'
                              : 'bg-[#1A2429] text-[#8CE6F0] border border-[#00CAE0]/30 hover:bg-[#22323A]'
                          }`}
                          title="تشغيل صوت الآلية أو الشخص"
                        >
                          <span>{isPlayingThisSound ? '■ إيقاف الصوت' : '🔊'}</span>
                          <span className="truncate max-w-[130px]">{soundProf.name}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="text-[9.5px] text-[#7FB0B8] mt-0.5">
                        PNG شفاف · اسحب وضعه في أي مكان بالمشهد
                      </div>
                    )}
                  </div>

                  {/* Spawn & Delete Controls */}
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSpawnLibraryAsset(asset)}
                      className="px-2.5 py-1 rounded-lg bg-[#00CAE0] hover:bg-[#19D4E8] text-[#09181C] text-[10.5px] font-bold cursor-pointer"
                    >
                      + للمشهد
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteLibraryAsset(asset.id)}
                      className="px-2.5 py-0.5 rounded-lg bg-[#342527] hover:bg-[#492C30] text-[#FF8C8C] text-[10px] font-medium cursor-pointer"
                      aria-label={`حذف ${asset.name}`}
                    >
                      حذف
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <ToolSheet title="استوديو المشهد · الآليات والأشخاص والفيزياء" onClose={onClose}>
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
      <input
        ref={libraryImportRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportAssetLibraryFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={propUploadRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                setNewPropSpriteUrl(reader.result);
                setNewPropModel('custom_prop');
              }
            };
            reader.readAsDataURL(f);
          }
          e.target.value = '';
        }}
      />

      {/* 6-Tab Pro Studio Switcher */}
      <div className="grid grid-cols-6 gap-1 mb-3 bg-[#141517] p-1 rounded-xl">
        {(
          [
            ['scene', `مشاهد (${SCENE_CATALOG.length})`],
            ['cars', `آليات (${assetLibrary.vehicles.length})`],
            ['people', `أشخاص (${assetLibrary.people.length})`],
            ['props', `مباني (${(assetLibrary.props ?? []).length})`],
            ['director', 'الإخراج'],
            ['production', 'QA'],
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
            ? `المحدد: «${selectedActor.name}» — المس الشارع لتحريكه طبيعياً (محمي من الرصيف).`
            : 'أضف آلية أو شخصاً وجرّب صوته، ثم المس الشارع لتسجيل حركة طبيعية متفاعلة مع المسار.'}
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
        {/* TAB 1: VEHICLES LIBRARY WITH PAIRED SOUNDS + CREATE/DELETE */}
        {tab === 'cars' && renderAssetLibraryTab('car')}

        {/* TAB 2: PEOPLE LIBRARY WITH PAIRED SOUNDS + CREATE/DELETE */}
        {tab === 'people' && renderAssetLibraryTab('person')}

        {/* TAB 3: ISOMETRIC BUILDINGS & PROPS LIBRARY (PNG CUTOUTS + CREATE/DELETE) */}
        {tab === 'props' && renderAssetLibraryTab('prop')}

        {/* TAB 3: 3D DIRECTOR, ROAD PHYSICS & LIGHTING */}
        {tab === 'director' && (
          <div className="space-y-3.5">
            {/* Road/Curb Physics + Static Car Removal + Live Actor Sounds Controls */}
            <div data-gsap-card className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateStudioConfig({
                    enforceRoadPhysics: !(cfg.enforceRoadPhysics !== false),
                  })
                }
                className={`py-2 px-1.5 rounded-xl text-[10.5px] font-semibold border transition cursor-pointer ${
                  cfg.enforceRoadPhysics !== false
                    ? 'bg-[#14373D] border-[#00CAE0] text-[#8AF4FF]'
                    : 'bg-[#24272B] border-white/5 text-[#A0A0A0]'
                }`}
              >
                حماية الرصيف: {cfg.enforceRoadPhysics !== false ? 'مفعّل' : 'حر'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateStudioConfig({
                    hideStaticCar: !(cfg.hideStaticCar !== false),
                  })
                }
                className={`py-2 px-1.5 rounded-xl text-[10.5px] font-semibold border transition cursor-pointer ${
                  cfg.hideStaticCar !== false
                    ? 'bg-[#14373D] border-[#00CAE0] text-[#8AF4FF]'
                    : 'bg-[#24272B] border-white/5 text-[#A0A0A0]'
                }`}
              >
                إخفاء الثابتة: {cfg.hideStaticCar !== false ? 'نعم' : 'لا'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateStudioConfig({
                    actorSoundsEnabled: !(cfg.actorSoundsEnabled !== false),
                  })
                }
                className={`py-2 px-1.5 rounded-xl text-[10.5px] font-semibold border transition cursor-pointer ${
                  cfg.actorSoundsEnabled !== false
                    ? 'bg-[#14373D] border-[#00CAE0] text-[#8AF4FF]'
                    : 'bg-[#24272B] border-white/5 text-[#A0A0A0]'
                }`}
              >
                صوت الآليات: {cfg.actorSoundsEnabled !== false ? 'مفعّل' : 'صامت'}
              </button>
            </div>

            {/* Engine + Particles Quick Controls */}
            <div data-gsap-card className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ engine: '3d' })}
                className={`py-2 px-2 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                  cfg.engine === '3d'
                    ? 'bg-[#00CAE0]/18 border-[#00CAE0] text-[#7DF3FF]'
                    : 'bg-[#24272B] border-white/5 text-[#BDBDBD]'
                }`}
              >
                محرك 3D إيزومتري
              </button>
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ engine: '2d' })}
                className={`py-2 px-2 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                  cfg.engine === '2d'
                    ? 'bg-[#00CAE0]/18 border-[#00CAE0] text-[#7DF3FF]'
                    : 'bg-[#24272B] border-white/5 text-[#BDBDBD]'
                }`}
              >
                رسم 2D مطابق
              </button>
              <button
                type="button"
                onClick={() => onUpdateStudioConfig({ particles: !cfg.particles })}
                className={`py-2 px-2 rounded-xl text-[11px] font-medium border transition cursor-pointer ${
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
                <span>إخراج تلقائي بمسارات طبيعية ملتزمة بالشارع</span>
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
                      <span className="text-[11px] font-semibold text-white truncate">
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
              <div className="text-[11px] text-[#9A9A9A]">إضاءة المشهد</div>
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

            {/* Film & Motion-Design Styles */}
            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#9A9A9A]">الأساليب البصرية</div>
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
              <div className="text-[11px] text-[#9A9A9A]">منحنى الحركة (GSAP Easing)</div>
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

        {/* TAB 4: REUSABLE TEMPLATES, VIDEO MANIFEST & VIDEO DIRECTOR QA */}
        {tab === 'production' && (
          <div className="space-y-3">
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

            <div data-gsap-card className="space-y-2">
              <span className="text-[11px] text-[#9A9A9A]">
                المشهد المرجعي والقوالب (فصل المحتوى عن الحركة):
              </span>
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

            {/* AI Motion Master Architect — Storyboard Stills (No Blind Renders Rule #2) */}
            <div data-gsap-card className="p-2.5 rounded-xl bg-[#202327] border border-white/5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#EAEAEA]">
                  لوحة Storyboard قبل الرندر (No Blind Renders)
                </span>
                <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-[#00CAE0]/15 text-[#7DF3FF]">
                  4 Beats
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {storyboardBeats.map((beat) => (
                  <button
                    key={beat.id}
                    type="button"
                    onClick={() => onJumpToTime(beat.time)}
                    className="text-right p-2 rounded-lg bg-[#191B1F] hover:bg-[#24282E] border border-white/5 hover:border-[#00CAE0]/50 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10.5px] font-semibold text-white truncate">
                        {beat.label}
                      </span>
                      <span className="text-[9.5px] text-[#00CAE0] tabular-nums shrink-0" dir="ltr">
                        {formatTimecode(beat.time)}
                      </span>
                    </div>
                    <p className="text-[9.5px] text-[#9EB2B7] mt-0.5 line-clamp-2">{beat.note}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* AI Motion Master Architect — Continuous Iteration Feedback Loop (/learn-feedback) */}
            <div data-gsap-card className="p-2.5 rounded-xl bg-[#202327] border border-white/5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#EAEAEA]">
                  سجل التعلم الدائم (/learn-feedback)
                </span>
                <a
                  href="/manifest/video-manifest.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[9.5px] text-[#7DF3FF] hover:underline"
                >
                  video-manifest.md ↗
                </a>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newFeedbackRule}
                  onChange={(e) => setNewFeedbackRule(e.target.value)}
                  placeholder="أضف قاعدة تصحيح دائمة (مثلاً: منع التوهج خلف النص)..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#191B1E] border border-white/10 text-[11px] text-white placeholder-[#777] focus:outline-none focus:border-[#00CAE0]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newFeedbackRule.trim()) return;
                    setLearnedRules((cur) =>
                      appendLearnedManifestRule(cur, newFeedbackRule, 'anti-slop'),
                    );
                    setNewFeedbackRule('');
                  }}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#00CAE0] text-[#0B181C] text-[10.5px] font-bold hover:brightness-110 cursor-pointer"
                >
                  حفظ قاعدة
                </button>
              </div>
              <div className="space-y-1 max-h-[120px] overflow-y-auto no-scrollbar">
                {learnedRules.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#191B1F] text-[10px]"
                  >
                    <div className="min-w-0">
                      <span className="text-[#8FAAB0] ml-1">[{item.date}]</span>
                      <span className="text-[#DADADA]">{item.rule}</span>
                    </div>
                    {!item.builtIn && (
                      <button
                        type="button"
                        onClick={() =>
                          setLearnedRules((cur) => deleteLearnedManifestRule(cur, item.id))
                        }
                        className="shrink-0 text-[#FF7B7B] hover:underline cursor-pointer"
                      >
                        حذف
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: SCENE BACKDROPS GALLERY (6 CURATED SCENES) + ACTIVE ACTORS & ACTION LOG */}
        {tab === 'scene' && (
          <div className="space-y-3">
            {/* Featured 1-Click 1-Minute Zero-Stop Expanded Wide City Launch Card */}
            <div
              data-gsap-card
              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gradient-to-l from-[#12333B] via-[#172830] to-[#1D2228] border border-[#00CAE0]/40"
            >
              <div className="min-w-0 space-y-0.5 text-right">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-[#00CAE0]/20 text-[#5BE7F6] text-[9px] font-bold tabular-nums">
                    01:00 · بلا توقف
                  </span>
                  <span className="text-[11.5px] font-bold text-white truncate">
                    المدينة الواسعة (10 سيارات + 6 مشاة بحركة مستمرة)
                  </span>
                </div>
                <p className="text-[10px] text-[#A8C4CC] leading-snug">
                  دقيقة كاملة بحركة منظّمة متواصلة على 6 جادات ودوار وحديقة بدون أي مشاهد واقفة
                </p>
              </div>
              <button
                type="button"
                onClick={() => onApplyAutoDirector('expanded-city-2min')}
                className="shrink-0 px-3 py-2 rounded-lg bg-[#00CAE0] hover:bg-[#19D4E8] text-[#08171B] text-[11px] font-bold transition cursor-pointer"
              >
                تشغيل 01:00 ▶
              </button>
            </div>

            {/* 6 Curated Studio Scene Backdrops Gallery */}
            <div data-gsap-card className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#D6EAEE]">
                  مكتبة مشاهد الاستوديو ({SCENE_CATALOG.length} خلفيات بمعايرة مسارات)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => backdropInputRef.current?.click()}
                    className="px-2 py-0.5 rounded-md bg-[#26292E] hover:bg-[#31353B] text-[10px] text-[#EAEAEA] cursor-pointer"
                  >
                    + صورة أخرى
                  </button>
                  <button
                    type="button"
                    onClick={() => onExtendDuration(5)}
                    className="px-2 py-0.5 rounded-md bg-[#26292E] hover:bg-[#31353B] text-[10px] text-[#00CAE0] tabular-nums cursor-pointer"
                  >
                    +5ث ({Math.round(totalDuration)}s)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {SCENE_CATALOG.map((scene) => {
                  const isActive = activeSceneId === scene.id;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => onSelectSceneBackdrop(scene.id)}
                      className={`group flex flex-col overflow-hidden rounded-xl border text-right transition cursor-pointer ${
                        isActive
                          ? 'bg-[#17363D]/85 border-[#00CAE0] ring-1 ring-[#00CAE0]/50'
                          : 'bg-[#23262B] border-white/10 hover:border-[#00CAE0]/50'
                      }`}
                    >
                      <div className="relative h-[78px] w-full overflow-hidden bg-[#141517]">
                        <img
                          src={scene.imageUrl}
                          alt={scene.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white tabular-nums">
                          {scene.aspectRatio}
                        </span>
                        {isActive && (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#00CAE0] text-[#09181C] text-[9px] font-bold">
                            نشط ✓
                          </span>
                        )}
                      </div>
                      <div className="p-2 space-y-0.5">
                        <div className="text-[11px] font-semibold text-white truncate">
                          {scene.name}
                        </div>
                        <div className="text-[9.5px] text-[#A2B6BC] line-clamp-1">
                          {scene.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              {/* Keep quick desert station reset button accessible */}
              <button
                type="button"
                onClick={onUseDesertStationBackdrop}
                className="hidden"
                aria-hidden="true"
              >
                محطة الصحراء
              </button>
            </div>

            <div data-gsap-card className="space-y-1.5">
              <div className="text-[11px] text-[#8E8E8E]">
                العناصر داخل المشهد ({actors.length}) — الوقت الحالي {formatTimecode(currentTime)}:
              </div>
              {actors.length === 0 ? (
                <p className="text-[12px] text-[#7D7D7D] py-3 text-center bg-[#232529] rounded-xl">
                  لا توجد آليات أو أشخاص بعد. أضفهم من تبويب الآليات أو الأشخاص!
                </p>
              ) : (
                actors.map((actor) => {
                  const isSel = actor.id === selectedActorId;
                  const actorSoundId =
                    actor.soundId ?? getDefaultSoundForModel(actor.kind, actor.modelId);
                  const soundKey = `scene-${actor.id}`;
                  const isPlayingThisSound = playingSoundKey === soundKey;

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
                              handleToggleSoundPreview(
                                soundKey,
                                actorSoundId,
                                actor.customSoundUrl,
                              );
                            }}
                            className="text-[11px] text-[#7DF3FF] hover:underline cursor-pointer"
                            title="تجربة صوت العنصر"
                          >
                            {isPlayingThisSound ? '■' : '🔊'}
                          </button>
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
                          className="space-y-2 mt-2.5 pt-2 border-t border-white/10"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1 text-[10.5px] text-[#C4DDE2]">
                              <span>الحجم {Math.round(actor.scale * 100)}%</span>
                              <input
                                type="range"
                                min={70}
                                max={145}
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
                              <span>السرعة الطبيعية {actor.speed.toFixed(1)}</span>
                              <input
                                type="range"
                                min={actor.kind === 'car' ? 4.5 : 1.5}
                                max={actor.kind === 'car' ? 15 : 5}
                                step={0.2}
                                value={Number(actor.speed.toFixed(1))}
                                onChange={(e) =>
                                  onUpdateActor(actor.id, { speed: Number(e.target.value) })
                                }
                                className="cap-slider"
                                dir="ltr"
                              />
                            </label>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-[#9EBEC5] shrink-0">الصوت المرافق:</span>
                            <select
                              value={actorSoundId}
                              onChange={(e) =>
                                onUpdateActor(actor.id, { soundId: e.target.value as ActorSoundId })
                              }
                              className="flex-1 px-2 py-1 rounded-lg bg-[#142024] border border-white/10 text-[10.5px] text-white"
                            >
                              {ACTOR_SOUND_PROFILES.filter(
                                (s) =>
                                  s.category === (actor.kind === 'car' ? 'vehicle' : 'person') ||
                                  s.id === 'silent',
                              ).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {actionLog.length > 0 && (
              <div data-gsap-card className="space-y-1.5 pt-1 border-t border-[#2C2E32]">
                <div className="text-[11px] text-[#8E8E8E]">
                  سجل الإجراءات المسجّلة على الخط الزمني:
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
