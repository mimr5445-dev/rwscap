import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveTool,
  ClipAnimation,
  ClipTransform,
  ClipTransition,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CLIP_TRANSFORM,
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_STUDIO_CONFIG,
  ExportSettings,
  LibraryAsset,
  ProjectState,
  SceneActor,
  SceneBackdropId,
  StudioConfig,
  VideoClip,
} from './types/editor';
import {
  AssetLibraryState,
  CreateAssetInput,
  createLibraryAsset,
  deleteLibraryAsset,
  exportAssetLibraryJson,
  getDefaultAssetLibrary,
  importAssetLibraryJson,
  loadAssetLibraryFromStorage,
  saveAssetLibraryToStorage,
} from './utils/assetLibrary';
import {
  CONVOY_ROAD_SLOPE,
  getChapelRoadAY,
  getChapelRoadBY,
  getHighwayCurbs,
  getNightFarmRoadCenterY,
} from './utils/roadPhysics';
import { detectSceneBackdropId, getScenePreset } from './utils/sceneCatalog';
import { createExpandedCityProjectState } from './utils/expandedCityScenario';
import {
  extractVideoMetadataAndThumbs,
  generateDemoThumbnails,
  getActiveClipAtTime,
  getTotalDuration,
  MediaElementCache,
  renderCompositeFrame,
} from './utils/demoRenderer';
import { audioEngine } from './utils/audioSynth';
import {
  changeClipSpeed,
  deleteClipById,
  duplicateClipById,
  insertFreezeFrameAtTime,
  reorderClip,
  setClipAnimation,
  setClipTransform,
  setClipTransition,
  splitClipAtTime,
  trimClipEdge,
} from './utils/timelineOps';
import {
  addActorTapWaypoint,
  clearActorPath,
  createActorFromLibraryAsset,
  createActorFromVault,
  DESERT_STATION_SCENE_URL,
  recordActorKeyframe,
} from './utils/sceneActors';
import {
  AUTO_DIRECTOR_SCENARIOS,
  AutoDirectorScenarioId,
} from './utils/studioEngine';
import {
  instantiateProductionTemplate,
  ProductionTemplateId,
} from './utils/productionManifest';
import {
  clearProjectLocalStorage,
  deserializeProjectJson,
  loadProjectFromLocalStorage,
  saveProjectToLocalStorage,
  serializeProjectJson,
} from './utils/projectStorage';
import { clamp, formatTimecode } from './utils/time';
import { TopBar } from './components/TopBar';
import { PreviewStage } from './components/PreviewStage';
import { TransportBar } from './components/TransportBar';
import { Timeline } from './components/Timeline';
import { BottomToolbar } from './components/BottomToolbar';
import { AdjustPanel } from './components/panels/AdjustPanel';
import { FilterPanel } from './components/panels/FilterPanel';
import { AspectPanel } from './components/panels/AspectPanel';
import { BackgroundPanel } from './components/panels/BackgroundPanel';
import { StickersPanel } from './components/panels/StickersPanel';
import { TextPanel } from './components/panels/TextPanel';
import { CaptionsPanel } from './components/panels/CaptionsPanel';
import { AudioPanel } from './components/panels/AudioPanel';
import { OverlayPanel } from './components/panels/OverlayPanel';
import { SpeedPanel, VolumePanel } from './components/panels/ClipControlsPanel';
import { TransitionPanel } from './components/panels/TransitionPanel';
import { TransformPanel } from './components/panels/TransformPanel';
import { AnimationPanel } from './components/panels/AnimationPanel';
import { StudioPanel } from './components/panels/StudioPanel';
import { ExportModal } from './components/modals/ExportModal';
import { CoverModal } from './components/modals/CoverModal';
import { SearchModal } from './components/modals/SearchModal';
import { MediaAddModal, ProjectModal } from './components/modals/ProjectModal';

function createDesertStationClip(id = 'clip-desert-station'): VideoClip {
  return {
    id,
    type: 'image',
    name: 'محطة الصحراء التفاعلية',
    sourceStart: 0,
    duration: 12,
    maxDuration: 180,
    speed: 1,
    volume: 0,
    srcUrl: DESERT_STATION_SCENE_URL,
    thumbnails: [
      DESERT_STATION_SCENE_URL,
      DESERT_STATION_SCENE_URL,
      DESERT_STATION_SCENE_URL,
      DESERT_STATION_SCENE_URL,
      DESERT_STATION_SCENE_URL,
      DESERT_STATION_SCENE_URL,
    ],
  };
}

function createInitialActors(): SceneActor[] {
  const se = (x: number) => Number(getHighwayCurbs(x).laneSeY.toFixed(2));
  const nw = (x: number) => Number(getHighwayCurbs(x).laneNwY.toFixed(2));

  // Classic desert sedan cruising smoothly down the lower SE lane, curving gracefully into the fuel bay
  // parallel to the canopy (+31°), refueling calmly, and rolling smoothly back onto the SE highway lane!
  let sedan = createActorFromVault('car', 'sedan', 0, { x: 8, y: se(8) }, 'actor-car-initial', 0);
  sedan = recordActorKeyframe(sedan, 2.2, 21, se(21), { actionLabel: 'السير السلس في المسار السفلي' });
  sedan = recordActorKeyframe(sedan, 3.8, 31, 56.6, { actionLabel: 'الانعطاف الطبيعي لمدخل المحطة' });
  sedan = recordActorKeyframe(sedan, 4.9, 36.5, 56.8, { actionLabel: 'الاستقامة بمحاذاة المضخة' });
  sedan = recordActorKeyframe(sedan, 5.8, 41.5, 59.0, { actionLabel: 'التوقف الهادئ عند المضخة' });
  sedan = recordActorKeyframe(sedan, 7.6, 41.5, 59.0, { actionLabel: 'التزود بالوقود' });
  sedan = recordActorKeyframe(sedan, 8.9, 46.8, 62.6, { actionLabel: 'الخروج المتدرج من الساحة' });
  sedan = recordActorKeyframe(sedan, 10.1, 53.5, se(53.5), { actionLabel: 'الاندماج السلس بالشارع' });
  sedan = recordActorKeyframe(sedan, 12.0, 78, se(78), { actionLabel: 'استكمال السير في المسار السفلي' });

  // Pickup truck cruising calmly along the opposite upper NW lane (demonstrating two-way lane interaction!)
  let pickup = createActorFromVault('car', 'pickup', 0.4, { x: 88, y: nw(88) }, 'actor-pickup-initial', 1);
  pickup = recordActorKeyframe(pickup, 11.4, 14, nw(14), { actionLabel: 'مرور طبيعي في المسار العلوي' });

  // Station attendant walking calmly on the raised concrete sidewalk in front of the store
  let attendant = createActorFromVault(
    'person',
    'attendant',
    0,
    { x: 56, y: 50.8 },
    'actor-person-initial',
    0,
  );
  attendant = recordActorKeyframe(attendant, 4.4, 56, 50.8, { actionLabel: 'انتظار على رصيف المتجر' });
  attendant = recordActorKeyframe(attendant, 7.2, 48, 52.4, { actionLabel: 'مشي هادئ نحو المضخة' });

  return [sedan, pickup, attendant];
}

function createInitialProject(): ProjectState {
  return {
    clips: [createDesertStationClip()],
    audioClips: [],
    textItems: [],
    stickers: [],
    overlays: [],
    sceneActors: createInitialActors(),
    studioConfig: { ...DEFAULT_STUDIO_CONFIG },
    mutedMain: false,
    coverTime: 0.4,
    aspectRatio: '3:4',
    background: {
      mode: 'none',
      value: '#000000',
      blurAmount: 18,
    },
    filter: {
      id: 'original',
      intensity: 80,
    },
    adjustments: { ...DEFAULT_ADJUSTMENTS },
  };
}

function hydrateInitialSession(): {
  project: ProjectState;
  exportSettings: ExportSettings;
  savedAt: string | null;
} {
  const restored = loadProjectFromLocalStorage();
  if (restored) {
    const hydratedClips = restored.project.clips.map((c) => {
      if (c.type === 'demo' && c.thumbnails.length === 0) {
        return {
          ...c,
          thumbnails: generateDemoThumbnails(c.demoVariant || 'worldmap', c.duration, 8),
        };
      }
      return c;
    });
    return {
      project: {
        ...restored.project,
        clips: hydratedClips,
        sceneActors: restored.project.sceneActors ?? [],
      },
      exportSettings: restored.exportSettings,
      savedAt: new Date(restored.savedAt).toLocaleTimeString('ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };
  }
  return {
    project: createInitialProject(),
    exportSettings: DEFAULT_EXPORT_SETTINGS,
    savedAt: null,
  };
}

export default function App() {
  const initialSession = useMemo(() => hydrateInitialSession(), []);
  const [project, setProject] = useState<ProjectState>(initialSession.project);
  const [assetLibrary, setAssetLibrary] = useState<AssetLibraryState>(() =>
    loadAssetLibraryFromStorage(),
  );
  const [past, setPast] = useState<ProjectState[]>([]);
  const [future, setFuture] = useState<ProjectState[]>([]);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialSession.savedAt);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [syncEnabled, setSyncEnabled] = useState<boolean>(true);
  const [fullscreen, setFullscreen] = useState<boolean>(false);

  const [exportSettings, setExportSettings] = useState<ExportSettings>(
    initialSession.exportSettings,
  );
  const [activeTool, setActiveTool] = useState<ActiveTool>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [transitionClipId, setTransitionClipId] = useState<string | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  // Interactive Scene Studio state
  const [selectedActorId, setSelectedActorId] = useState<string | null>(
    () => initialSession.project.sceneActors?.[0]?.id ?? null,
  );
  const [isRecordingMotion, setIsRecordingMotion] = useState<boolean>(false);

  const [showExport, setShowExport] = useState(false);
  const [showCover, setShowCover] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [showMediaAdd, setShowMediaAdd] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const mediaCacheRef = useRef<MediaElementCache>({
    videos: new Map(),
    images: new Map(),
  });
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const playRafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const autoSaveTimerRef = useRef<number | null>(null);
  const previewUntilRef = useRef<number | null>(null);

  // Live touch-drag real-time recording refs
  const liveRecRef = useRef<{
    active: boolean;
    actorId: string;
    x: number;
    y: number;
    time: number;
    lastSampleTime: number;
    lastFrameTs: number;
    rafId: number | null;
  } | null>(null);

  const totalDuration = useMemo(() => getTotalDuration(project.clips), [project.clips]);
  const sceneActors = project.sceneActors ?? [];

  const registerObjectUrl = useCallback((url: string) => {
    if (url.startsWith('blob:')) createdObjectUrlsRef.current.add(url);
  }, []);

  const revokeAllObjectUrls = useCallback(() => {
    createdObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    createdObjectUrlsRef.current.clear();
    mediaCacheRef.current.videos.clear();
    mediaCacheRef.current.images.clear();
  }, []);

  useEffect(() => revokeAllObjectUrls, [revokeAllObjectUrls]);

  // Debounced automatic persistence to localStorage (800ms)
  useEffect(() => {
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      if (saveProjectToLocalStorage(project, exportSettings)) {
        setLastSavedAt(
          new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
        );
      }
    }, 800);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [project, exportSettings]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const lastCommitTsRef = useRef<number>(0);

  /** Commit a discrete edit onto the Undo/Redo history stack (coalescing rapid slider drags) */
  const commit = useCallback(
    (updater: (prev: ProjectState) => ProjectState, coalesce = false) => {
      const now = Date.now();
      setProject((prev) => {
        const next = updater(prev);
        if (!coalesce || now - lastCommitTsRef.current > 450) {
          setPast((p) => [...p.slice(-39), prev]);
          setFuture([]);
        }
        lastCommitTsRef.current = now;
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [project, ...f]);
      setProject(previous);
      showToast('تم التراجع');
      return p.slice(0, -1);
    });
  }, [project, showToast]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p, project]);
      setProject(next);
      showToast('تمت الإعادة');
      return f.slice(1);
    });
  }, [project, showToast]);

  // Playback animation loop (supports both full playback and tap-to-go live arrival preview)
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current) cancelAnimationFrame(playRafRef.current);
      audioEngine.stopAll();
      return;
    }

    if (!project.mutedMain && previewUntilRef.current === null) {
      audioEngine.startPlayback(project.audioClips, currentTime, {
        actors: project.sceneActors,
        totalDuration,
        actorSoundsEnabled: project.studioConfig?.actorSoundsEnabled !== false,
      });
    }
    lastFrameTsRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameTsRef.current) / 1000);
      lastFrameTsRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        const stopTarget = previewUntilRef.current;
        if (stopTarget !== null && next >= stopTarget) {
          previewUntilRef.current = null;
          setIsPlaying(false);
          return stopTarget;
        }
        if (next >= totalDuration) {
          previewUntilRef.current = null;
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
      playRafRef.current = requestAnimationFrame(tick);
    };

    playRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (playRafRef.current) cancelAnimationFrame(playRafRef.current);
      audioEngine.stopAll();
    };
  }, [
    isPlaying,
    totalDuration,
    project.audioClips,
    project.mutedMain,
    project.sceneActors,
    project.studioConfig?.actorSoundsEnabled,
  ]);

  // Pause playback & stop live recording when tab moves off-screen
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        previewUntilRef.current = null;
        setIsPlaying(false);
        if (liveRecRef.current?.rafId) {
          cancelAnimationFrame(liveRecRef.current.rafId);
          liveRecRef.current = null;
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Persist custom asset library changes cleanly
  useEffect(() => {
    saveAssetLibraryToStorage(assetLibrary);
  }, [assetLibrary]);

  // ===== INTERACTIVE SCENE STUDIO & ASSET LIBRARY HANDLERS =====
  const enforceRoadPhysics = project.studioConfig?.enforceRoadPhysics !== false;
  const activeSceneId = detectSceneBackdropId(project.clips[0]?.srcUrl);

  const handleSpawnLibraryAsset = useCallback(
    (asset: LibraryAsset) => {
      previewUntilRef.current = null;
      setIsPlaying(false);
      const countOfKind = (project.sceneActors ?? []).filter((a) => a.kind === asset.kind).length;
      const newActor = createActorFromLibraryAsset(
        asset,
        currentTime,
        undefined,
        undefined,
        countOfKind,
        enforceRoadPhysics,
        activeSceneId,
      );
      commit((prev) => ({
        ...prev,
        sceneActors: [...(prev.sceneActors ?? []), newActor],
      }));
      setSelectedActorId(newActor.id);
      setSelectedClipId(null);
      setSelectedLayerId(null);
      showToast(
        asset.kind === 'car'
          ? `تمت إضافة «${newActor.name}» داخل المسار — المس الشارع لتحريكها`
          : asset.kind === 'prop'
            ? `تمت إضافة «${newActor.name}» — اسحبه لوضعه في أي مكان بالمشهد`
            : `تمت إضافة «${newActor.name}» على الرصيف — المس المشهد لتحريكه`,
      );
    },
    [project.sceneActors, currentTime, enforceRoadPhysics, activeSceneId, commit, showToast],
  );

  const handleCreateLibraryAsset = useCallback(
    (input: CreateAssetInput) => {
      const res = createLibraryAsset(assetLibrary, input);
      if (res.error || !res.asset) {
        showToast(res.error || 'تعذر إنشاء الأصل');
        return;
      }
      setAssetLibrary(res.library);
      showToast(`تم إنشاء الأصل «${res.asset.name}» وإضافته للمكتبة`);
    },
    [assetLibrary, showToast],
  );

  const handleDeleteLibraryAsset = useCallback(
    (assetId: string) => {
      const res = deleteLibraryAsset(assetLibrary, assetId);
      if (!res.removed) return;
      setAssetLibrary(res.library);
      showToast(`تم حذف الأصل «${res.removed.name}» من المكتبة`);
    },
    [assetLibrary, showToast],
  );

  const handleResetAssetLibrary = useCallback(() => {
    setAssetLibrary(getDefaultAssetLibrary());
    showToast('تمت استعادة مكتبة الآليات والأشخاص الافتراضية');
  }, [showToast]);

  const handleExportAssetLibraryFile = useCallback(() => {
    const json = exportAssetLibraryJson(assetLibrary);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vehicles-people-library.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('تم حفظ ملف الآليات والأشخاص (vehicles-people-library.json)');
  }, [assetLibrary, showToast]);

  const handleImportAssetLibraryFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = importAssetLibraryJson(String(reader.result || ''));
        if (res.error || !res.library) {
          showToast(res.error || 'تعذر قراءة ملف الأصول');
          return;
        }
        setAssetLibrary(res.library);
        showToast(
          `تم استيراد ${res.library.vehicles.length} آليات و${res.library.people.length} أشخاص`,
        );
      };
      reader.readAsText(file);
    },
    [showToast],
  );

  const handleTapSceneDestination = useCallback(
    (actorId: string, targetX: number, targetY: number) => {
      const targetActor = (project.sceneActors ?? []).find((a) => a.id === actorId);
      if (!targetActor) return;

      // Auto-extend scene duration by +6s if user directs an actor near the very end
      let effectiveTotal = totalDuration;
      const nearEnd = currentTime >= totalDuration - 0.8;
      if (nearEnd) {
        effectiveTotal = totalDuration + 6;
      }

      const result = addActorTapWaypoint(
        targetActor,
        currentTime,
        targetX,
        targetY,
        effectiveTotal,
        enforceRoadPhysics,
        activeSceneId,
      );

      commit((prev) => {
        const nextClips = nearEnd
          ? prev.clips.map((c, idx) =>
              idx === prev.clips.length - 1
                ? {
                    ...c,
                    duration: Number((c.duration + 6).toFixed(2)),
                    maxDuration: Math.max(c.maxDuration, c.duration + 6),
                  }
                : c,
            )
          : prev.clips;

        return {
          ...prev,
          clips: nextClips,
          sceneActors: (prev.sceneActors ?? []).map((a) =>
            a.id === actorId ? result.actor : a,
          ),
        };
      });

      // Immediately play live to the tapped destination so the scene reacts in real time!
      if (targetActor.kind !== 'prop') {
        previewUntilRef.current = result.arrivalTime;
        setIsPlaying(true);
      }
      if (result.clampedToRoad && targetActor.kind === 'car') {
        showToast(
          `تم تثبيت «${targetActor.name}» داخل الشارع (يمنع الصعود فوق الرصيف) → ${result.spotLabel}`,
        );
      } else if (targetActor.kind === 'prop') {
        showToast(`تم وضع «${targetActor.name}» في الموضع الجديد`);
      } else {
        showToast(
          `حركة طبيعية لـ «${targetActor.name}» إلى ${result.spotLabel} (${formatTimecode(currentTime)} → ${formatTimecode(result.arrivalTime)})`,
        );
      }
    },
    [project.sceneActors, currentTime, totalDuration, enforceRoadPhysics, activeSceneId, commit, showToast],
  );

  const handleMoveActorAtCurrentTime = useCallback(
    (actorId: string, x: number, y: number) => {
      previewUntilRef.current = null;
      setIsPlaying(false);
      commit(
        (prev) => ({
          ...prev,
          sceneActors: (prev.sceneActors ?? []).map((a) =>
            a.id === actorId
              ? recordActorKeyframe(a, currentTime, x, y, {
                  enforceRoadPhysics,
                  sceneId: activeSceneId,
                })
              : a,
          ),
        }),
        true,
      );
    },
    [currentTime, enforceRoadPhysics, activeSceneId, commit],
  );

  const handleLiveDragStart = useCallback(
    (actorId: string, x: number, y: number) => {
      previewUntilRef.current = null;
      setIsPlaying(false);

      // Push single undo snapshot before streaming continuous live motion points
      setPast((p) => [...p.slice(-39), project]);
      setFuture([]);

      const startT = currentTime >= totalDuration - 0.2 ? 0 : currentTime;
      setCurrentTime(startT);

      setProject((prev) => ({
        ...prev,
        sceneActors: (prev.sceneActors ?? []).map((a) =>
          a.id === actorId
            ? recordActorKeyframe(a, startT, x, y, {
                truncateFuture: true,
                actionLabel: 'بدء تسجيل الحركة بالمس',
                enforceRoadPhysics,
                sceneId: activeSceneId,
              })
            : a,
        ),
      }));

      const rec = {
        active: true,
        actorId,
        x,
        y,
        time: startT,
        lastSampleTime: startT,
        lastFrameTs: performance.now(),
        rafId: null as number | null,
      };
      liveRecRef.current = rec;

      const step = (now: number) => {
        const cur = liveRecRef.current;
        if (!cur || !cur.active) return;
        const dt = Math.min(0.08, (now - cur.lastFrameTs) / 1000);
        cur.lastFrameTs = now;
        cur.time = Math.min(totalDuration, cur.time + dt);
        setCurrentTime(cur.time);

        if (cur.time - cur.lastSampleTime >= 0.08 || cur.time >= totalDuration) {
          cur.lastSampleTime = cur.time;
          const sampleT = cur.time;
          const sampleX = cur.x;
          const sampleY = cur.y;
          setProject((prev) => ({
            ...prev,
            sceneActors: (prev.sceneActors ?? []).map((a) =>
              a.id === cur.actorId
                ? recordActorKeyframe(a, sampleT, sampleX, sampleY, {
                    enforceRoadPhysics,
                    sceneId: activeSceneId,
                  })
                : a,
            ),
          }));
        }

        if (cur.time >= totalDuration) {
          cur.active = false;
          liveRecRef.current = null;
          showToast(`اكتمل تسجيل المسار حتى ${formatTimecode(totalDuration)}`);
          return;
        }
        cur.rafId = requestAnimationFrame(step);
      };

      rec.rafId = requestAnimationFrame(step);
    },
    [project, currentTime, totalDuration, enforceRoadPhysics, showToast],
  );

  const handleLiveDragMove = useCallback((actorId: string, x: number, y: number) => {
    const cur = liveRecRef.current;
    if (!cur || !cur.active || cur.actorId !== actorId) return;
    cur.x = x;
    cur.y = y;
  }, []);

  const handleLiveDragEnd = useCallback(() => {
    const cur = liveRecRef.current;
    if (!cur) return;
    cur.active = false;
    if (cur.rafId) cancelAnimationFrame(cur.rafId);
    const finalT = cur.time;
    const finalX = cur.x;
    const finalY = cur.y;
    const actorId = cur.actorId;
    liveRecRef.current = null;

    setProject((prev) => ({
      ...prev,
      sceneActors: (prev.sceneActors ?? []).map((a) =>
        a.id === actorId
          ? recordActorKeyframe(a, finalT, finalX, finalY, {
              actionLabel: 'مسار مسجل بالمس',
              enforceRoadPhysics,
              sceneId: activeSceneId,
            })
          : a,
      ),
    }));
    showToast(`تم تسجيل الحركة في الوقت الفعلي حتى ${formatTimecode(finalT)}`);
  }, [enforceRoadPhysics, activeSceneId, showToast]);

  const handleSelectSceneBackdrop = useCallback(
    (sceneId: SceneBackdropId) => {
      if (sceneId === 'expanded-city') {
        const cityProject = createExpandedCityProjectState();
        previewUntilRef.current = null;
        setIsRecordingMotion(false);
        setIsPlaying(false);
        setCurrentTime(0);
        commit((prev) => ({
          ...prev,
          ...cityProject,
        }));
        setSelectedClipId(null);
        setSelectedLayerId(null);
        setSelectedActorId(cityProject.sceneActors?.[0]?.id ?? null);
        showToast('تم تفعيل المدينة الواسعة المنظّمة (02:00) · 10 مركبات و6 مشاة');
        return;
      }

      const preset = getScenePreset(sceneId);
      previewUntilRef.current = null;
      setIsPlaying(false);
      setCurrentTime(0);

      const clip: VideoClip = {
        id: `scene-${sceneId}-${Date.now()}`,
        type: 'image',
        name: preset.name,
        sourceStart: 0,
        duration: 12,
        maxDuration: 180,
        speed: 1,
        volume: 0,
        srcUrl: preset.imageUrl,
        thumbnails: [
          preset.imageUrl,
          preset.imageUrl,
          preset.imageUrl,
          preset.imageUrl,
          preset.imageUrl,
        ],
      };

      // Build curated starter actors aligned strictly to THIS scene's road/lanes!
      let nextActors: SceneActor[];
      if (sceneId === 'desert-station') {
        nextActors = createInitialActors();
      } else if (sceneId === 'night-farm') {
        const redAsset =
          assetLibrary.vehicles.find((v) => v.id === 'builtin-car-night-red') ??
          assetLibrary.vehicles[0];
        let car = createActorFromLibraryAsset(
          redAsset,
          0,
          { x: 14, y: Number(getNightFarmRoadCenterY(14).toFixed(2)) },
          `nf-car-${Date.now()}`,
          0,
          true,
          'night-farm',
        );
        car = recordActorKeyframe(car, 5.2, 41, 51.2, { actionLabel: 'الاقتراب من ممر المزرعة' });
        car = recordActorKeyframe(car, 10.6, 86, Number(getNightFarmRoadCenterY(86).toFixed(2)), {
          actionLabel: 'استكمال الطريق الليلي',
        });
        nextActors = [car];
      } else if (sceneId === 'country-chapel') {
        const redAsset =
          assetLibrary.vehicles.find((v) => v.id === 'builtin-car-night-red') ??
          assetLibrary.vehicles[0];
        const pickupAsset =
          assetLibrary.vehicles.find((v) => v.modelId === 'pickup') ?? assetLibrary.vehicles[0];
        let c1 = createActorFromLibraryAsset(
          redAsset,
          0,
          { x: 14, y: Number(getChapelRoadAY(14).toFixed(2)) },
          `cc-car1-${Date.now()}`,
          0,
          true,
          'country-chapel',
        );
        c1 = recordActorKeyframe(c1, 3.4, 42, Number(getChapelRoadAY(42).toFixed(2)), {
          actionLabel: 'الاقتراب من التقاطع',
        });
        c1 = recordActorKeyframe(c1, 5.4, 55.5, 76.6, { actionLabel: 'عبور تقاطع الطرق الأربعة' });
        c1 = recordActorKeyframe(c1, 7.6, 68, Number(getChapelRoadBY(68).toFixed(2)), {
          actionLabel: 'استكمال الانعطاف السلس',
        });
        c1 = recordActorKeyframe(c1, 10.6, 88, Number(getChapelRoadBY(88).toFixed(2)), {
          actionLabel: 'الانعطاف شمالاً شرقاً',
        });
        let c2 = createActorFromLibraryAsset(
          pickupAsset,
          0.5,
          { x: 86, y: Number(getChapelRoadAY(86).toFixed(2)) },
          `cc-car2-${Date.now()}`,
          1,
          true,
          'country-chapel',
        );
        c2 = recordActorKeyframe(c2, 11.0, 22, Number(getChapelRoadAY(22).toFixed(2)), {
          actionLabel: 'مرور ريفي هادئ',
        });
        nextActors = [c1, c2];
      } else if (sceneId === 'smart-campus-3d') {
        const suvAsset =
          assetLibrary.vehicles.find((v) => v.modelId === 'suv') ?? assetLibrary.vehicles[0];
        let patrol = createActorFromLibraryAsset(
          suvAsset,
          0,
          { x: 20, y: 81.4 },
          `sc-car-${Date.now()}`,
          0,
          true,
          'smart-campus-3d',
        );
        patrol = recordActorKeyframe(patrol, 10.5, 84, 69.2, {
          actionLabel: 'دورية على جادة المجمّع الذكي',
        });
        nextActors = [patrol];
      } else {
        // highway-convoy
        const tacSuv =
          assetLibrary.vehicles.find((v) => v.id === 'builtin-car-tactical-suv') ??
          assetLibrary.vehicles[0];
        const whiteCar =
          assetLibrary.vehicles.find((v) => v.id === 'builtin-car-minimal-white') ??
          assetLibrary.vehicles[0];
        const agent =
          assetLibrary.people.find((p) => p.id === 'builtin-person-tactical-agent') ??
          assetLibrary.people[0];
        let suv = createActorFromLibraryAsset(
          tacSuv,
          0,
          { x: 24, y: Number((64 + CONVOY_ROAD_SLOPE * 24).toFixed(2)) },
          `hc-suv-${Date.now()}`,
          0,
          true,
          'highway-convoy',
        );
        suv = recordActorKeyframe(
          suv,
          9.0,
          76,
          Number((64 + CONVOY_ROAD_SLOPE * 76).toFixed(2)),
          { actionLabel: 'تقدم الموكب في المسار' },
        );
        let sed = createActorFromLibraryAsset(
          whiteCar,
          0,
          { x: 26, y: Number((82 + CONVOY_ROAD_SLOPE * 26).toFixed(2)) },
          `hc-sed-${Date.now()}`,
          1,
          true,
          'highway-convoy',
        );
        sed = recordActorKeyframe(
          sed,
          10.2,
          78,
          Number((82 + CONVOY_ROAD_SLOPE * 78).toFixed(2)),
          { actionLabel: 'سير مركبة مدنية بالموازاة' },
        );
        const ag = createActorFromLibraryAsset(
          agent,
          0.4,
          { x: 46, y: 50 },
          `hc-ag-${Date.now()}`,
          0,
          false,
          'highway-convoy',
        );
        nextActors = [suv, sed, ag];
      }

      commit((prev) => ({
        ...prev,
        aspectRatio: preset.aspectRatio,
        clips: [clip],
        sceneActors: nextActors,
        studioConfig: {
          ...(prev.studioConfig ?? DEFAULT_STUDIO_CONFIG),
          lighting: preset.recommendedLighting,
          filmStyle: preset.recommendedFilmStyle,
          enforceRoadPhysics: true,
        },
      }));
      setSelectedActorId(nextActors[0]?.id ?? null);
      showToast(`تم تفعيل مشهد «${preset.name}» (${preset.aspectRatio})`);
    },
    [assetLibrary, commit, showToast],
  );

  const handleUseDesertStationBackdrop = useCallback(() => {
    handleSelectSceneBackdrop('desert-station');
  }, [handleSelectSceneBackdrop]);

  const handleUploadSceneImage = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      registerObjectUrl(url);
      const customClip: VideoClip = {
        id: `scene-img-${Date.now()}`,
        type: 'image',
        name: file.name.replace(/\.[^.]+$/, ''),
        sourceStart: 0,
        duration: Math.max(12, totalDuration),
        maxDuration: 180,
        speed: 1,
        volume: 0,
        srcUrl: url,
        thumbnails: [url, url, url, url, url],
      };
      commit((prev) => ({ ...prev, clips: [customClip] }));
      showToast('تم تعيين صورة المشهد الجديدة');
    },
    [registerObjectUrl, totalDuration, commit, showToast],
  );

  const handleExtendDuration = useCallback(
    (extraSec: number) => {
      commit((prev) => ({
        ...prev,
        clips: prev.clips.map((c, idx) =>
          idx === prev.clips.length - 1
            ? {
                ...c,
                duration: Number((c.duration + extraSec).toFixed(2)),
                maxDuration: Math.max(c.maxDuration, c.duration + extraSec),
              }
            : c,
        ),
      }));
      showToast(`تم تمديد مدة المشهد +${extraSec} ثوانٍ`);
    },
    [commit, showToast],
  );

  const handleSplitSelectedClip = useCallback(() => {
    const result = splitClipAtTime(project.clips, currentTime);
    if (result.error) {
      showToast(result.error);
      return;
    }
    commit((prev) => ({ ...prev, clips: result.clips }));
    setSelectedClipId(result.newSelectedId);
    showToast('تم تقسيم المقطع');
  }, [project.clips, currentTime, commit, showToast]);

  const handleDeleteClip = useCallback(() => {
    if (!selectedClipId) return;
    const result = deleteClipById(project.clips, selectedClipId);
    if (result.error) {
      showToast(result.error);
      return;
    }
    commit((prev) => ({ ...prev, clips: result.clips }));
    setSelectedClipId(null);
    setActiveTool(null);
    showToast('تم حذف المقطع');
  }, [selectedClipId, project.clips, commit, showToast]);

  // Pro Keyboard Shortcuts (Space, Arrows, S split, M mute, Delete, Ctrl/Cmd+Z, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape' && fullscreen) {
        e.preventDefault();
        setFullscreen(false);
      } else if (e.code === 'Space') {
        e.preventDefault();
        previewUntilRef.current = null;
        setIsPlaying((p) => !p);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        previewUntilRef.current = null;
        setIsPlaying(false);
        setCurrentTime((t) => clamp(Number((t - 0.25).toFixed(2)), 0, totalDuration));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        previewUntilRef.current = null;
        setIsPlaying(false);
        setCurrentTime((t) => clamp(Number((t + 0.25).toFixed(2)), 0, totalDuration));
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitSelectedClip();
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        commit((prev) => ({ ...prev, mutedMain: !prev.mutedMain }));
        showToast(project.mutedMain ? 'تم تشغيل الصوت' : 'تم كتم الصوت');
      } else if (e.key === '?') {
        e.preventDefault();
        setShowProjectMenu(true);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedLayerId) {
          e.preventDefault();
          commit((prev) => ({
            ...prev,
            textItems: prev.textItems.filter((t) => t.id !== selectedLayerId),
            stickers: prev.stickers.filter((s) => s.id !== selectedLayerId),
          }));
          setSelectedLayerId(null);
          showToast('تم حذف الطبقة المحددة');
        } else if (selectedActorId) {
          e.preventDefault();
          commit((prev) => ({
            ...prev,
            sceneActors: (prev.sceneActors ?? []).filter((a) => a.id !== selectedActorId),
          }));
          setSelectedActorId(null);
          showToast('تم حذف العنصر من المشهد');
        } else if (selectedClipId) {
          e.preventDefault();
          handleDeleteClip();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    fullscreen,
    totalDuration,
    handleSplitSelectedClip,
    commit,
    project.mutedMain,
    showToast,
    selectedLayerId,
    selectedActorId,
    selectedClipId,
    handleDeleteClip,
  ]);

  // Cover thumbnail preview
  const coverPreviewUrl = useMemo(() => {
    if (project.customCoverUrl) return project.customCoverUrl;
    if (project.clips[0]?.srcUrl) return project.clips[0].srcUrl;
    if (typeof document === 'undefined') return '';
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    renderCompositeFrame(ctx, 160, 160, project, project.coverTime, mediaCacheRef.current);
    return canvas.toDataURL('image/jpeg', 0.72);
  }, [project.customCoverUrl, project.coverTime, project.clips, project.filter, project.adjustments]);

  // Clamp currentTime if clips shrink
  useEffect(() => {
    if (currentTime > totalDuration) {
      setCurrentTime(totalDuration);
    }
  }, [totalDuration, currentTime]);

  const handleTogglePlay = () => {
    previewUntilRef.current = null;
    if (currentTime >= totalDuration - 0.05) {
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
  };

  const handleImportFiles = async (files: FileList) => {
    const newClips: VideoClip[] = [];
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file);
      registerObjectUrl(url);
      if (file.type.startsWith('video/')) {
        const meta = await extractVideoMetadataAndThumbs(url);
        newClips.push({
          id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'video',
          name: file.name.replace(/\.[^.]+$/, ''),
          sourceStart: 0,
          duration: Math.max(1, meta.duration),
          maxDuration: Math.max(1, meta.duration),
          speed: 1,
          volume: 100,
          srcUrl: url,
          thumbnails: meta.thumbnails,
        });
      } else if (file.type.startsWith('image/')) {
        newClips.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'image',
          name: file.name.replace(/\.[^.]+$/, ''),
          sourceStart: 0,
          duration: 6,
          maxDuration: 180,
          speed: 1,
          volume: 0,
          srcUrl: url,
          thumbnails: [url, url, url, url],
        });
      }
    }

    if (newClips.length > 0) {
      commit((prev) => ({ ...prev, clips: [...prev.clips, ...newClips] }));
      showToast(`تمت إضافة ${newClips.length === 1 ? 'مقطع جديد' : `${newClips.length} مقاطع`}`);
    }
  };

  const handleAddDemoClip = (variant: 'worldmap' | 'radar' | 'horizon') => {
    const labels = {
      worldmap: 'خريطة العالم الرقمية',
      radar: 'مسح الرادار التقني',
      horizon: 'أفق ليلي سينمائي',
    };
    const thumbs = generateDemoThumbnails(variant, 5, 6);
    commit((prev) => ({
      ...prev,
      clips: [
        ...prev.clips,
        {
          id: `demo-${Date.now()}`,
          type: 'demo',
          name: labels[variant],
          sourceStart: 0,
          duration: 5,
          maxDuration: 15,
          speed: 1,
          volume: 100,
          demoVariant: variant,
          thumbnails: thumbs,
        },
      ],
    }));
    showToast(`تمت إضافة: ${labels[variant]}`);
  };

  const handleTrimClip = (clipId: string, edge: 'left' | 'right', deltaSeconds: number) => {
    setProject((prev) => ({
      ...prev,
      clips: trimClipEdge(prev.clips, clipId, edge, deltaSeconds),
    }));
  };

  const handleDuplicateClip = () => {
    if (!selectedClipId) return;
    const { clips: nextClips, newSelectedId } = duplicateClipById(project.clips, selectedClipId);
    if (!newSelectedId) return;
    commit((prev) => ({ ...prev, clips: nextClips }));
    setSelectedClipId(newSelectedId);
    showToast('تم تكرار المقطع');
  };

  const handleFreezeFrame = () => {
    previewUntilRef.current = null;
    setIsPlaying(false);
    const canvas = document.createElement('canvas');
    canvas.width = 540;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderCompositeFrame(ctx, 540, 720, project, currentTime, mediaCacheRef.current);
    const frameUrl = canvas.toDataURL('image/jpeg', 0.78);
    const res = insertFreezeFrameAtTime(project.clips, currentTime, frameUrl);
    if (res.error) {
      showToast(res.error);
      return;
    }
    commit((prev) => ({ ...prev, clips: res.clips }));
    setSelectedClipId(res.newSelectedId);
    showToast('تم إدراج إطار مجمّد (2.5 ثانية)');
  };

  const handleReorderClip = (direction: -1 | 1) => {
    if (!selectedClipId) return;
    commit((prev) => ({
      ...prev,
      clips: reorderClip(prev.clips, selectedClipId, direction),
    }));
    showToast(direction === -1 ? 'تم تقديم المقطع' : 'تم تأخير المقطع');
  };

  const handleExportProjectJson = () => {
    const json = serializeProjectJson(project, exportSettings);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RWSCap-studio-${new Date().toISOString().slice(0, 10)}.rwscap.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('تم تنزيل ملف المشروع (.rwscap.json)');
  };

  const handleImportProjectJson = (raw: string) => {
    const { data, error } = deserializeProjectJson(raw);
    if (error || !data) {
      showToast(error || 'تعذر قراءة ملف المشروع');
      return;
    }
    const hydratedClips = data.project.clips.map((c) =>
      c.type === 'demo' && c.thumbnails.length === 0
        ? { ...c, thumbnails: generateDemoThumbnails(c.demoVariant || 'worldmap', c.duration, 8) }
        : c,
    );
    previewUntilRef.current = null;
    setIsPlaying(false);
    setCurrentTime(0);
    setSelectedClipId(null);
    setTransitionClipId(null);
    setSelectedLayerId(null);
    setSelectedActorId(data.project.sceneActors?.[0]?.id ?? null);
    setActiveTool(null);
    commit(() => ({ ...data.project, clips: hydratedClips }));
    setExportSettings(data.exportSettings);
    showToast('تم استيراد المشروع بنجاح');
  };

  const selectedClipIndex = project.clips.findIndex((c) => c.id === selectedClipId);
  const selectedClip = selectedClipIndex >= 0 ? project.clips[selectedClipIndex] : null;
  const transitionClipIndex = project.clips.findIndex((c) => c.id === transitionClipId);
  const transitionClip = transitionClipIndex >= 0 ? project.clips[transitionClipIndex] : null;
  const studioConfig = project.studioConfig
    ? { ...DEFAULT_STUDIO_CONFIG, ...project.studioConfig }
    : DEFAULT_STUDIO_CONFIG;

  const handleUpdateStudioConfig = useCallback(
    (patch: Partial<StudioConfig>) => {
      commit(
        (prev) => ({
          ...prev,
          studioConfig: {
            ...DEFAULT_STUDIO_CONFIG,
            ...(prev.studioConfig ?? {}),
            ...patch,
          },
        }),
        true,
      );
    },
    [commit],
  );

  const handleToggleStudioEngine = useCallback(() => {
    const nextEngine = studioConfig.engine === '3d' ? '2d' : '3d';
    handleUpdateStudioConfig({ engine: nextEngine });
    showToast(
      nextEngine === '3d'
        ? 'تم تفعيل محرك Three.js ثلاثي الأبعاد (3D)'
        : 'تم التحويل إلى محرك الرسم الكلاسيكي (2D)',
    );
  }, [studioConfig.engine, handleUpdateStudioConfig, showToast]);

  const handleApplyAutoDirector = useCallback(
    (scenarioId: AutoDirectorScenarioId) => {
      const scenario = AUTO_DIRECTOR_SCENARIOS.find((s) => s.id === scenarioId);
      if (!scenario) return;
      if (scenarioId === 'expanded-city-2min') {
        const cityProject = createExpandedCityProjectState();
        previewUntilRef.current = null;
        setIsRecordingMotion(false);
        commit((prev) => ({
          ...prev,
          ...cityProject,
        }));
        setSelectedClipId(null);
        setSelectedLayerId(null);
        setSelectedActorId(cityProject.sceneActors?.[0]?.id ?? null);
        setCurrentTime(0);
        setActiveTool(null);
        setIsPlaying(true);
        showToast('تم تشغيل سيناريو المدينة الواسعة المنظّمة (02:00) · 6 فصول');
        return;
      }
      const built = scenario.build();
      previewUntilRef.current = null;
      setIsRecordingMotion(false);
      commit((prev) => ({
        ...prev,
        sceneActors: built.actors,
        studioConfig: built.studioConfig,
        filter: {
          ...prev.filter,
          id: built.filterId,
          intensity: built.filterId === 'original' ? 80 : 75,
        },
      }));
      setSelectedActorId(built.actors[0]?.id ?? null);
      setCurrentTime(0);
      setActiveTool(null);
      setIsPlaying(true);
      showToast(`تم تطبيق سيناريو «${scenario.title}» — جاري التشغيل`);
    },
    [commit, showToast],
  );

  const handleApplyProductionTemplate = useCallback(
    (templateId: ProductionTemplateId, customTitle?: string) => {
      const { spec, projectSlice } = instantiateProductionTemplate(templateId, {
        title: customTitle,
      });
      previewUntilRef.current = null;
      setIsRecordingMotion(false);
      commit((prev) => ({
        ...prev,
        ...projectSlice,
      }));
      setSelectedClipId(null);
      setSelectedLayerId(null);
      setSelectedActorId(projectSlice.sceneActors?.[0]?.id ?? null);
      setCurrentTime(0);
      setActiveTool(null);
      setIsPlaying(true);
      showToast(`تم تحميل «${spec.name}» مع انتقال وصوت متزامن`);
    },
    [commit, showToast],
  );

  const hasAdjustments = Object.values(project.adjustments).some((v) => v !== 0);
  const hasFilter = project.filter.id !== 'original';
  const hasBackground = project.background.mode !== 'none';

  return (
    <div className="w-full h-dvh bg-[#0A0A0A] flex items-center justify-center overflow-hidden">
      {/* Mobile-proportioned CapCut Editor Shell (full-bleed on phones, sleek centered frame on desktop) */}
      <main className="relative w-full sm:max-w-[430px] h-dvh bg-[#141414] flex flex-col overflow-hidden sm:border-x sm:border-[#242424] sm:shadow-[0_0_60px_rgba(0,0,0,0.9)]">
        {/* 1. Top Header Bar */}
        <TopBar
          exportSettings={exportSettings}
          onChangeExportSettings={setExportSettings}
          totalDuration={totalDuration}
          onExportClick={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setShowExport(true);
          }}
          onSearchClick={() => setShowSearch(true)}
          onCloseClick={() => setShowProjectMenu(true)}
        />

        {/* 2. Live Interactive Scene Studio Canvas */}
        <PreviewStage
          state={project}
          currentTime={currentTime}
          totalDuration={totalDuration}
          isPlaying={isPlaying}
          fullscreen={fullscreen}
          onExitFullscreen={() => setFullscreen(false)}
          onTogglePlay={handleTogglePlay}
          onSeek={(t) => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setCurrentTime(t);
          }}
          mediaCache={mediaCacheRef.current}
          selectedLayerId={selectedLayerId}
          onSelectLayer={setSelectedLayerId}
          onMoveText={(id, x, y) =>
            setProject((prev) => ({
              ...prev,
              textItems: prev.textItems.map((t) => (t.id === id ? { ...t, x, y } : t)),
            }))
          }
          onMoveSticker={(id, x, y) =>
            setProject((prev) => ({
              ...prev,
              stickers: prev.stickers.map((s) => (s.id === id ? { ...s, x, y } : s)),
            }))
          }
          onDeleteText={(id) => {
            commit((prev) => ({
              ...prev,
              textItems: prev.textItems.filter((t) => t.id !== id),
            }));
            setSelectedLayerId(null);
          }}
          onDeleteSticker={(id) => {
            commit((prev) => ({
              ...prev,
              stickers: prev.stickers.filter((s) => s.id !== id),
            }));
            setSelectedLayerId(null);
          }}
          selectedActorId={selectedActorId}
          isRecordingMotion={isRecordingMotion}
          onSelectActor={(id) => {
            setSelectedActorId(id);
            if (id) setSelectedClipId(null);
          }}
          onToggleRecordMotion={() => {
            setIsRecordingMotion((v) => {
              const next = !v;
              showToast(
                next
                  ? 'وضع التسجيل المباشر مفعّل — اسحب السيارة أو الشخص على الصورة'
                  : 'تم إيقاف التسجيل المباشر (اضغط التشغيل لمعاينة إجراءاتك)',
              );
              return next;
            });
          }}
          onToggleStudioEngine={handleToggleStudioEngine}
          onOpenStudioVault={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setActiveTool('studio');
          }}
          onMoveActorAtCurrentTime={handleMoveActorAtCurrentTime}
          onTapSceneDestination={handleTapSceneDestination}
          onLiveDragStart={handleLiveDragStart}
          onLiveDragMove={handleLiveDragMove}
          onLiveDragEnd={handleLiveDragEnd}
        />

        {/* Subtle Floating Toast Feedback */}
        {toast && (
          <div
            dir="rtl"
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute top-[62px] left-1/2 -translate-x-1/2 z-[60] px-3.5 py-1.5 rounded-full bg-black/85 border border-white/15 text-[11.5px] text-white font-medium shadow-lg max-w-[92%] truncate"
          >
            {toast}
          </div>
        )}

        {/* 3. Playback & History Transport Bar */}
        <TransportBar
          isPlaying={isPlaying}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          syncEnabled={syncEnabled}
          onTogglePlay={handleTogglePlay}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleSync={() => {
            setSyncEnabled((v) => {
              const next = !v;
              showToast(next ? 'تم تفعيل ربط المسارات (ON)' : 'تم إيقاف ربط المسارات (OFF)');
              return next;
            });
          }}
          onFullscreen={() => setFullscreen(true)}
        />

        {/* 4. Interactive CapCut Timeline with Studio Actors Track */}
        <Timeline
          state={project}
          currentTime={currentTime}
          totalDuration={totalDuration}
          isPlaying={isPlaying}
          selectedClipId={selectedClipId}
          selectedLayerId={selectedLayerId}
          selectedActorId={selectedActorId}
          coverPreviewUrl={coverPreviewUrl}
          onSeek={(t) => {
            previewUntilRef.current = null;
            setCurrentTime(t);
          }}
          onScrubStart={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
          }}
          onSelectClip={(id) => {
            setSelectedClipId(id);
            if (id) setSelectedActorId(null);
            if (
              !id &&
              (activeTool === 'speed' ||
                activeTool === 'volume' ||
                activeTool === 'transform' ||
                activeTool === 'animation')
            ) {
              setActiveTool(null);
            }
          }}
          onSelectLayer={setSelectedLayerId}
          onSelectActor={(id) => {
            setSelectedActorId(id);
            if (id) setSelectedClipId(null);
          }}
          onTrimClip={handleTrimClip}
          onOpenTransition={(clipId) => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setTransitionClipId(clipId);
            setActiveTool('transition');
          }}
          onToggleMuteMain={() => {
            commit((prev) => ({ ...prev, mutedMain: !prev.mutedMain }));
            showToast(project.mutedMain ? 'تم تشغيل صوت المقطع' : 'تم كتم صوت المقطع');
          }}
          onOpenCover={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setShowCover(true);
          }}
          onAddMediaClick={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setShowMediaAdd(true);
          }}
          onOpenAudio={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setActiveTool('audio');
          }}
          onOpenText={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setActiveTool('text');
          }}
          onOpenStudio={() => {
            previewUntilRef.current = null;
            setIsPlaying(false);
            setActiveTool('studio');
          }}
          onDeleteAudio={(id) =>
            commit((prev) => ({
              ...prev,
              audioClips: prev.audioClips.filter((a) => a.id !== id),
            }))
          }
          onDeleteOverlay={(id) =>
            commit((prev) => ({
              ...prev,
              overlays: prev.overlays.filter((o) => o.id !== id),
            }))
          }
        />

        {/* 5. Bottom Scrollable CapCut Tool Bar */}
        <BottomToolbar
          activeTool={activeTool}
          selectedClipId={selectedClipId}
          hasFilter={hasFilter}
          hasAdjustments={hasAdjustments}
          hasBackground={hasBackground}
          canMoveClipLeft={selectedClipIndex > 0}
          canMoveClipRight={selectedClipIndex >= 0 && selectedClipIndex < project.clips.length - 1}
          onSelectTool={(tool) => {
            if (tool === 'edit') {
              const active = getActiveClipAtTime(project.clips, currentTime);
              if (active) setSelectedClipId(active.clip.id);
              setActiveTool(null);
              return;
            }
            if ((tool === 'transform' || tool === 'animation') && !selectedClipId) {
              const active = getActiveClipAtTime(project.clips, currentTime);
              if (active) setSelectedClipId(active.clip.id);
            }
            setActiveTool(tool);
          }}
          onDeselectClip={() => {
            setSelectedClipId(null);
            setActiveTool(null);
          }}
          onSplitClip={handleSplitSelectedClip}
          onDuplicateClip={handleDuplicateClip}
          onDeleteClip={handleDeleteClip}
          onFreezeFrame={handleFreezeFrame}
          onReorderClip={handleReorderClip}
        />

        {/* ===== ACTIVE BOTTOM TOOL SHEETS ===== */}
        {activeTool === 'studio' && (
          <StudioPanel
            project={project}
            exportSettings={exportSettings}
            actors={sceneActors}
            assetLibrary={assetLibrary}
            studioConfig={studioConfig}
            selectedActorId={selectedActorId}
            currentTime={currentTime}
            totalDuration={totalDuration}
            isRecordingMotion={isRecordingMotion}
            onSelectActor={setSelectedActorId}
            onSpawnLibraryAsset={handleSpawnLibraryAsset}
            onCreateLibraryAsset={handleCreateLibraryAsset}
            onDeleteLibraryAsset={handleDeleteLibraryAsset}
            onResetAssetLibrary={handleResetAssetLibrary}
            onExportAssetLibraryFile={handleExportAssetLibraryFile}
            onImportAssetLibraryFile={handleImportAssetLibraryFile}
            onUpdateActor={(id, patch) =>
              commit(
                (prev) => ({
                  ...prev,
                  sceneActors: (prev.sceneActors ?? []).map((a) =>
                    a.id === id ? { ...a, ...patch } : a,
                  ),
                }),
                true,
              )
            }
            onUpdateStudioConfig={handleUpdateStudioConfig}
            onApplyAutoDirector={handleApplyAutoDirector}
            onApplyProductionTemplate={handleApplyProductionTemplate}
            onClearActorPath={(id) => {
              commit((prev) => ({
                ...prev,
                sceneActors: (prev.sceneActors ?? []).map((a) =>
                  a.id === id ? clearActorPath(a, currentTime) : a,
                ),
              }));
              showToast('تم مسح مسار الحركة');
            }}
            onDeleteActor={(id) => {
              commit((prev) => ({
                ...prev,
                sceneActors: (prev.sceneActors ?? []).filter((a) => a.id !== id),
              }));
              if (selectedActorId === id) setSelectedActorId(null);
              showToast('تم حذف العنصر من المشهد');
            }}
            onToggleRecordMotion={() => setIsRecordingMotion((v) => !v)}
            onJumpToTime={(t) => {
              previewUntilRef.current = null;
              setIsPlaying(false);
              setCurrentTime(clamp(t, 0, totalDuration));
            }}
            onSelectSceneBackdrop={handleSelectSceneBackdrop}
            onUseDesertStationBackdrop={handleUseDesertStationBackdrop}
            onUploadSceneImage={handleUploadSceneImage}
            onExtendDuration={handleExtendDuration}
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'adjust' && (
          <AdjustPanel
            adjustments={project.adjustments}
            onChange={(adjustments) => commit((prev) => ({ ...prev, adjustments }), true)}
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'filters' && (
          <FilterPanel
            filter={project.filter}
            onChange={(filter) => commit((prev) => ({ ...prev, filter }), true)}
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'aspect' && (
          <AspectPanel
            aspectRatio={project.aspectRatio}
            onChange={(aspectRatio) => commit((prev) => ({ ...prev, aspectRatio }))}
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'background' && (
          <BackgroundPanel
            background={project.background}
            onChange={(background) => commit((prev) => ({ ...prev, background }))}
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'stickers' && (
          <StickersPanel
            currentTime={currentTime}
            totalDuration={totalDuration}
            stickers={project.stickers}
            onAddSticker={(item) => {
              commit((prev) => ({ ...prev, stickers: [...prev.stickers, item] }));
              setSelectedLayerId(item.id);
              showToast('تمت إضافة الملصق');
            }}
            onDeleteSticker={(id) =>
              commit((prev) => ({
                ...prev,
                stickers: prev.stickers.filter((s) => s.id !== id),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'text' && (
          <TextPanel
            currentTime={currentTime}
            totalDuration={totalDuration}
            textItems={project.textItems}
            onAddText={(item) => {
              commit((prev) => ({ ...prev, textItems: [...prev.textItems, item] }));
              setSelectedLayerId(item.id);
              showToast('تمت إضافة النص');
            }}
            onUpdateText={(id, patch) => {
              commit((prev) => ({
                ...prev,
                textItems: prev.textItems.map((t) => (t.id === id ? { ...t, ...patch } : t)),
              }));
              showToast('تم تحديث النص');
            }}
            onDeleteText={(id) =>
              commit((prev) => ({
                ...prev,
                textItems: prev.textItems.filter((t) => t.id !== id),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'captions' && (
          <CaptionsPanel
            currentTime={currentTime}
            totalDuration={totalDuration}
            captions={project.textItems.filter((t) => t.isCaption)}
            onAddCaption={(item) => {
              commit((prev) => ({ ...prev, textItems: [...prev.textItems, item] }));
              showToast('تمت إضافة الشرح');
            }}
            onDeleteCaption={(id) =>
              commit((prev) => ({
                ...prev,
                textItems: prev.textItems.filter((t) => t.id !== id),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'audio' && (
          <AudioPanel
            currentTime={currentTime}
            totalDuration={totalDuration}
            audioClips={project.audioClips}
            onAddAudio={(clip) => {
              if (clip.srcUrl) registerObjectUrl(clip.srcUrl);
              commit((prev) => ({ ...prev, audioClips: [...prev.audioClips, clip] }));
              showToast('تمت إضافة الصوت إلى المسار');
            }}
            onUpdateAudio={(id, patch) =>
              commit(
                (prev) => ({
                  ...prev,
                  audioClips: prev.audioClips.map((a) => (a.id === id ? { ...a, ...patch } : a)),
                }),
                true,
              )
            }
            onDeleteAudio={(id) =>
              commit((prev) => ({
                ...prev,
                audioClips: prev.audioClips.filter((a) => a.id !== id),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'overlay' && (
          <OverlayPanel
            currentTime={currentTime}
            totalDuration={totalDuration}
            overlays={project.overlays}
            onAddOverlay={(item) => {
              if (item.srcUrl) registerObjectUrl(item.srcUrl);
              commit((prev) => ({ ...prev, overlays: [...prev.overlays, item] }));
              showToast('تمت إضافة التراكب');
            }}
            onUpdateOverlayOpacity={(id, opacity) =>
              setProject((prev) => ({
                ...prev,
                overlays: prev.overlays.map((o) => (o.id === id ? { ...o, opacity } : o)),
              }))
            }
            onDeleteOverlay={(id) =>
              commit((prev) => ({
                ...prev,
                overlays: prev.overlays.filter((o) => o.id !== id),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'speed' && selectedClip && (
          <SpeedPanel
            clip={selectedClip}
            onChangeSpeed={(speed) =>
              commit((prev) => ({
                ...prev,
                clips: changeClipSpeed(prev.clips, selectedClip.id, speed),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'volume' && selectedClip && (
          <VolumePanel
            clip={selectedClip}
            onChangeVolume={(volume) =>
              commit((prev) => ({
                ...prev,
                clips: prev.clips.map((c) =>
                  c.id === selectedClip.id ? { ...c, volume } : c,
                ),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'transform' && selectedClip && (
          <TransformPanel
            clip={selectedClip}
            onChangeTransform={(patch: Partial<ClipTransform>) =>
              commit(
                (prev) => ({
                  ...prev,
                  clips: setClipTransform(prev.clips, selectedClip.id, patch),
                }),
                true,
              )
            }
            onResetTransform={() =>
              commit((prev) => ({
                ...prev,
                clips: setClipTransform(prev.clips, selectedClip.id, DEFAULT_CLIP_TRANSFORM),
              }))
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'animation' && selectedClip && (
          <AnimationPanel
            clip={selectedClip}
            onChangeAnimation={(animation: ClipAnimation) =>
              commit(
                (prev) => ({
                  ...prev,
                  clips: setClipAnimation(prev.clips, selectedClip.id, animation),
                }),
                true,
              )
            }
            onClose={() => setActiveTool(null)}
          />
        )}

        {activeTool === 'transition' && transitionClip && (
          <TransitionPanel
            clip={transitionClip}
            clipIndex={transitionClipIndex}
            hasMultipleJunctions={project.clips.length > 2}
            onChangeTransition={(transition: ClipTransition) =>
              commit((prev) => ({
                ...prev,
                clips: setClipTransition(prev.clips, transitionClip.id, transition),
              }))
            }
            onApplyAll={(transition: ClipTransition) => {
              commit((prev) => ({
                ...prev,
                clips: prev.clips.map((c, idx) =>
                  idx < prev.clips.length - 1 ? { ...c, transitionOut: { ...transition } } : c,
                ),
              }));
              showToast('تم تطبيق الانتقال على جميع المقاطع');
            }}
            onClose={() => {
              setActiveTool(null);
              setTransitionClipId(null);
            }}
          />
        )}

        {/* ===== MODALS ===== */}
        {showExport && (
          <ExportModal
            state={project}
            settings={exportSettings}
            mediaCache={mediaCacheRef.current}
            onClose={() => setShowExport(false)}
          />
        )}

        {showCover && (
          <CoverModal
            state={project}
            totalDuration={totalDuration}
            mediaCache={mediaCacheRef.current}
            onSaveCover={(coverTime, customCoverUrl) => {
              commit((prev) => ({ ...prev, coverTime, customCoverUrl }));
              showToast('تم تحديث الغلاف');
            }}
            onClose={() => setShowCover(false)}
          />
        )}

        {showSearch && (
          <SearchModal
            onSelectTool={(t) => {
              if ((t === 'transform' || t === 'animation') && !selectedClipId) {
                const active = getActiveClipAtTime(project.clips, currentTime);
                if (active) setSelectedClipId(active.clip.id);
              }
              setActiveTool(t);
            }}
            onAddMedia={() => setShowMediaAdd(true)}
            onExport={() => setShowExport(true)}
            onClose={() => setShowSearch(false)}
          />
        )}

        {showMediaAdd && (
          <MediaAddModal
            onImportFiles={handleImportFiles}
            onAddDemoClip={handleAddDemoClip}
            onAddDesertStationClip={() => {
              commit((prev) => ({
                ...prev,
                clips: [...prev.clips, createDesertStationClip(`clip-desert-${Date.now()}`)],
              }));
              showToast('تمت إضافة مشهد محطة الصحراء');
            }}
            onClose={() => setShowMediaAdd(false)}
          />
        )}

        {showProjectMenu && (
          <ProjectModal
            lastSavedAt={lastSavedAt}
            onSaveDraft={() => {
              if (saveProjectToLocalStorage(project, exportSettings)) {
                setLastSavedAt(
                  new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
                );
                showToast('تم حفظ المشروع بالكامل في المتصفح');
              } else {
                showToast('تعذر الحفظ (مساحة التخزين ممتلئة)');
              }
            }}
            onExportProjectJson={handleExportProjectJson}
            onImportProjectJson={handleImportProjectJson}
            onResetProject={() => {
              revokeAllObjectUrls();
              clearProjectLocalStorage();
              previewUntilRef.current = null;
              setIsPlaying(false);
              setIsRecordingMotion(false);
              setCurrentTime(0);
              setSelectedClipId(null);
              setTransitionClipId(null);
              setSelectedLayerId(null);
              setActiveTool(null);
              setPast([]);
              setFuture([]);
              setLastSavedAt(null);
              const fresh = createInitialProject();
              setProject(fresh);
              setSelectedActorId(fresh.sceneActors?.[0]?.id ?? null);
              setExportSettings(DEFAULT_EXPORT_SETTINGS);
              showToast('تمت إعادة تعيين مشهد الاستوديو الافتراضي');
            }}
            onAddMedia={() => setShowMediaAdd(true)}
            onClose={() => setShowProjectMenu(false)}
          />
        )}
      </main>
    </div>
  );
}
