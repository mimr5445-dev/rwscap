import { describe, expect, it } from 'vitest';
import videoManifest from '../../../public/manifest/video-manifest.json';
import assetsCatalog from '../../../public/manifest/assets-catalog.json';
import templatesCatalog from '../../../public/manifest/templates-catalog.json';
import reviewLog from '../../../public/manifest/review-log.json';
import motionSpecs from '../../../public/manifest/motion-specs.json';
import {
  DEFAULT_EXPORT_SETTINGS,
  ProjectState,
} from '../../types/editor';
import {
  appendLearnedManifestRule,
  buildStoryboardBeats,
  DEFAULT_LEARNED_MANIFEST_RULES,
  deleteLearnedManifestRule,
  instantiateProductionTemplate,
  PRODUCTION_TEMPLATES,
  runVideoDirectorAudit,
} from '../productionManifest';

function toFullProject(
  slice: ReturnType<typeof instantiateProductionTemplate>['projectSlice'],
): ProjectState {
  return {
    ...slice,
    mutedMain: false,
    coverTime: 0.4,
    background: { mode: 'none', value: '#000000', blurAmount: 18 },
  };
}

describe('AI Motion Production Architect — Reference Scene, Reusable Templates & Video Director QA', () => {
  it('builds the Reference Scene satisfying all 7 Section 13 Priority 3 requirements', () => {
    const { spec, projectSlice } = instantiateProductionTemplate('desert-station-reference');

    expect(spec.isReferenceScene).toBe(true);
    // 1. Verified backdrop + 2 clips for real transition
    expect(projectSlice.clips.length).toBe(2);
    expect(projectSlice.clips[0].srcUrl).toBe('/scenes/desert-station.jpg');
    // 2. Animated actors with timed keyframes
    expect((projectSlice.sceneActors ?? []).length).toBeGreaterThanOrEqual(3);
    expect(projectSlice.sceneActors?.[0].keyframes.length).toBeGreaterThanOrEqual(3);
    // 3. Readable Arabic title & caption
    expect(projectSlice.textItems.length).toBe(2);
    expect(projectSlice.textItems.every((t) => t.fontSize >= 16)).toBe(true);
    // 4. Real cinematic transition between clips
    expect(projectSlice.clips[0].transitionOut?.id).toBe('dissolve');
    // 5. Visual style + overlay + 3D particles
    expect(projectSlice.overlays.length).toBeGreaterThanOrEqual(1);
    expect(projectSlice.studioConfig?.engine).toBe('3d');
    expect(projectSlice.studioConfig?.particles).toBe(true);
    // 6. Synchronized soundtrack with fadeIn & fadeOut
    expect(projectSlice.audioClips.length).toBe(1);
    expect((projectSlice.audioClips[0].fadeIn ?? 0)).toBeGreaterThan(0);
    expect((projectSlice.audioClips[0].fadeOut ?? 0)).toBeGreaterThan(0);
    // 7. Exact bounded duration (12s)
    const totalDur = projectSlice.clips.reduce((acc, c) => acc + c.duration, 0);
    expect(totalDur).toBeCloseTo(12, 1);

    // Must pass Video Director automated audit with 0 Critical/High issues
    const report = runVideoDirectorAudit(toFullProject(projectSlice), DEFAULT_EXPORT_SETTINGS);
    expect(report.summary.critical).toBe(0);
    expect(report.summary.high).toBe(0);
    expect(report.summary.failedGates).toBe(0);
  });

  it('reuses templates cleanly across custom content inputs without mutating template defaults', () => {
    expect(PRODUCTION_TEMPLATES.length).toBe(4);

    const custom = instantiateProductionTemplate('anatomy-3d-explainer', {
      title: 'استعراض شاحنة الدفع الرباعي',
      duration: 14,
      carModel: 'pickup',
      lighting: 'sunset',
      audioPreset: 'lofi',
    });

    expect(custom.projectSlice.textItems[0].text).toBe('استعراض شاحنة الدفع الرباعي');
    expect(custom.projectSlice.sceneActors?.[0].modelId).toBe('pickup');
    expect(custom.projectSlice.studioConfig?.lighting).toBe('sunset');
    expect(custom.projectSlice.audioClips[0].synthPreset).toBe('lofi');
    const customDur = custom.projectSlice.clips.reduce((acc, c) => acc + c.duration, 0);
    expect(customDur).toBeCloseTo(14, 1);

    // Ensure defaults were NOT mutated
    const freshDefault = instantiateProductionTemplate('anatomy-3d-explainer');
    expect(freshDefault.projectSlice.sceneActors?.[0].modelId).toBe('sport');
    expect(freshDefault.projectSlice.studioConfig?.lighting).toBe('noon');
  });

  it('detects Critical/High/Medium defects accurately and preserves NOT_TESTED honesty', () => {
    const { projectSlice } = instantiateProductionTemplate('cyber-highway-promo');
    const brokenProject = toFullProject(projectSlice);

    // Inject real defects: tiny text, clipping audio volume, overly long transition, overlapping actors
    brokenProject.textItems[0].fontSize = 10;
    brokenProject.audioClips[0].volume = 180;
    brokenProject.clips[0].transitionOut = { id: 'wipe', duration: 4.5 };
    brokenProject.sceneActors = [
      ...(brokenProject.sceneActors ?? []),
      {
        ...brokenProject.sceneActors![0],
        id: 'dup-overlap-actor',
      },
    ];

    const report = runVideoDirectorAudit(brokenProject, DEFAULT_EXPORT_SETTINGS);
    expect(report.summary.high).toBeGreaterThanOrEqual(3);
    expect(report.summary.failedGates).toBeGreaterThanOrEqual(3);
    expect(report.findings.some((f) => f.id.includes('small-text'))).toBe(true);
    expect(report.findings.some((f) => f.id.includes('audio-clipping'))).toBe(true);
    expect(report.findings.some((f) => f.id.includes('transition-too-long'))).toBe(true);
    expect(report.findings.some((f) => f.id.includes('actor-overlap'))).toBe(true);

    // Section 15 Honesty Rule: headless audit MUST keep browser visual & WebM playback as NOT_TESTED
    const visualGate = report.acceptanceGates.find((g) => g.id === 'gate-visual-render-human');
    const webmGate = report.acceptanceGates.find((g) => g.id === 'gate-exported-webm-playback');
    expect(visualGate?.status).toBe('NOT_TESTED');
    expect(webmGate?.status).toBe('NOT_TESTED');
  });

  it('ships valid, well-structured modular JSON Video Manifest files under public/manifest/', () => {
    for (const doc of [videoManifest, assetsCatalog, templatesCatalog, reviewLog]) {
      expect(doc.schemaVersion).toBe('1.0.0');
    }

    expect(videoManifest.sectionA_projectIdentity.language).toBe('ar (RTL)');
    expect(videoManifest.masterArchitectSkill).toBe(
      '.agents/skills/ai-motion-master-architect/SKILL.md',
    );
    expect(Array.isArray(videoManifest.sectionH_toolsAndSkillsInventory)).toBe(true);
    expect(videoManifest.sectionH_toolsAndSkillsInventory.length).toBeGreaterThanOrEqual(6);
    expect(templatesCatalog.templates.length).toBe(4);
    expect(assetsCatalog.visualAssets.length).toBeGreaterThanOrEqual(8);
    expect(reviewLog.projectGapAudit.length).toBeGreaterThanOrEqual(8);
    expect(motionSpecs.referenceMotionSpecs.length).toBeGreaterThanOrEqual(3);
    expect(motionSpecs.assetDictionary.length).toBeGreaterThanOrEqual(6);
    for (const item of motionSpecs.assetDictionary) {
      expect(item.tags.length).toBeGreaterThan(0);
      expect(item.approved_contexts.length).toBeGreaterThan(0);
      expect(item.forbidden_contexts.length).toBeGreaterThan(0);
    }
  });

  it('builds a 4-beat Storyboard preview (No Blind Renders) and manages Continuous Learning rules', () => {
    const { projectSlice } = instantiateProductionTemplate('desert-station-reference');
    const beats = buildStoryboardBeats(toFullProject(projectSlice));

    expect(beats).toHaveLength(4);
    expect(beats.map((b) => b.phase)).toEqual(['hook', 'build', 'peak', 'outro']);
    expect(beats[0].time).toBeLessThanOrEqual(2.5);
    expect(beats[0].movingActorsCount).toBeGreaterThan(0);
    expect(beats[0].hasAudioAtBeat).toBe(true);
    expect(beats[1].time).toBeLessThan(beats[2].time);
    expect(beats[2].time).toBeLessThan(beats[3].time);

    // Continuous Iteration Loop (/learn-feedback)
    const unchanged = appendLearnedManifestRule(DEFAULT_LEARNED_MANIFEST_RULES, '   ');
    expect(unchanged).toHaveLength(DEFAULT_LEARNED_MANIFEST_RULES.length);

    const added = appendLearnedManifestRule(
      DEFAULT_LEARNED_MANIFEST_RULES,
      'منع استخدام التوهج النمطي خلف العناوين',
      'anti-slop',
    );
    expect(added).toHaveLength(DEFAULT_LEARNED_MANIFEST_RULES.length + 1);
    expect(added[0].rule).toContain('التوهج النمطي');

    const removed = deleteLearnedManifestRule(added, added[0].id);
    expect(removed).toHaveLength(DEFAULT_LEARNED_MANIFEST_RULES.length);
  });
});
