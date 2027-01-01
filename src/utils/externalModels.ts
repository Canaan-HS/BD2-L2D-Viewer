import type { ImportedSpine } from "@/data/importSpineModel";
import type { StandingPreviewEntry } from "@/data/loadStandingPreviewIndex";
import type { MediaFile } from "@/types/media";

import { inspectSpineSkeleton } from "@/spine/loadSpineRuntime";
import { readSpineVersionString } from "@/spine/readSpineVersion";
import { createExternalModelMatcher } from "./externalModelMatcher";

const LIST_URL = "/external-models/list";
const FILE_URL = "/external-models/file/";

interface ExternalModelEntry {
  id: string
  name: string
  atlas: string
  skel: string | null
  json: string | null
  images: string[]
  backgrounds?: string[]
}

export interface ExternalModelMeta {
  iconCharacterId?: string
  customBackgrounds?: string[]
}

export interface ExternalModelCatalog {
  entries: StandingPreviewEntry[]
  meta: ReadonlyMap<string, ExternalModelMeta>
  has(id: string): boolean
  match(catalog: readonly StandingPreviewEntry[]): void
  load(id: string, catalog: readonly StandingPreviewEntry[], signal?: AbortSignal): Promise<ImportedSpine | undefined>
  dispose(): void
}

function fileUrl(modelId: string, relativePath: string): string {
  return FILE_URL + encodeURIComponent(modelId) + '/' + relativePath.split('/').map(encodeURIComponent).join('/')
}

function uncheckedFile(url: string): MediaFile {
  return { url } as MediaFile;
}

async function fetchModelFile(modelId: string, relativePath: string, signal?: AbortSignal): Promise<{ bytes: ArrayBuffer, name: string }> {
  const response = await fetch(fileUrl(modelId, relativePath), { signal })
  if (!response.ok) throw new Error(`Could not load external file ${relativePath}: HTTP ${response.status}`)
  const bytes = await response.arrayBuffer()
  signal?.throwIfAborted()
  return { bytes, name: relativePath.split('/').pop() || relativePath }
}

function parseAtlasPages(text: string): string[] {
  const pages: string[] = []
  const seen = new Set<string>()
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (/^\s/.test(line)) continue
    const name = line.trim()
    if (!/\.(?:png|webp|jpe?g)$/i.test(name)) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    pages.push(name)
  }
  return pages
}

async function buildExternalModel(
  id: string,
  model: ExternalModelEntry,
  catalog: readonly StandingPreviewEntry[],
  signal?: AbortSignal,
): Promise<ImportedSpine> {
  const skeletonName = model.skel ?? model.json
  if (!skeletonName) throw new Error('External model has no skeleton file')
  const format = model.skel ? 'binary' : 'json'

  const [skeletonFile, atlasFile] = await Promise.all([
    fetchModelFile(model.id, skeletonName, signal),
    fetchModelFile(model.id, model.atlas, signal),
  ])
  const atlasText = new TextDecoder().decode(atlasFile.bytes)
  const version = readSpineVersionString(skeletonFile.bytes, format)
  const inspected = await inspectSpineSkeleton(skeletonFile.bytes, atlasText, format)
  const initial = inspected.animations[0] ?? ''
  const bounds = inspected.bounds.width > 0 && inspected.bounds.height > 0
    ? inspected.bounds
    : { x: 0, y: 0, width: 1000, height: 1000 }
  const scale = 900 / Math.max(bounds.width, bounds.height)
  const match = createExternalModelMatcher(catalog)(model.name)
  const matchedEntry = match ? catalog.find(item => item.id === match.id) : undefined
  const key = crypto.randomUUID()

  const skeletonUrl = fileUrl(model.id, skeletonName)
  const atlasUrl = fileUrl(model.id, model.atlas)
  const imagesByName = new Map(model.images.map(name => [name.toLowerCase(), name]));
  const pages: Record<string, MediaFile> = {}

  for (const pageName of parseAtlasPages(atlasText)) {
    const basename = pageName.replace(/\\/g, '/').split('/').pop()!.toLowerCase()
    const imageName = imagesByName.get(basename)
    if (!imageName) throw new Error(`Missing atlas image: ${pageName}`)
    pages[pageName] = uncheckedFile(fileUrl(model.id, imageName))
  }

  signal?.throwIfAborted()

  return {
    key,
    filename: model.name,
    animations: inspected.animations,
    skins: inspected.skins,
    bones: inspected.bones,
    iconCharacterId: match?.id,
    customBackgrounds: model.backgrounds?.length
      ? model.backgrounds.map(background => fileUrl(model.id, background))
      : undefined,
    dispose() {},
    entry: {
      id,
      label: model.name,
      kind: "custom",
      catalogUrl: "",
      voices: matchedEntry?.voices ?? null,
      group: "EX",
    },
    scene: {
      name: model.name,
      media: {
        kind: "spine",
        format,
        version,
        skeleton: uncheckedFile(skeletonUrl),
        atlas: uncheckedFile(atlasUrl),
        pages,
        parseScale: 1,
        defaultMixSeconds: 0,
        mixes: [],
      },
      referenceSize: { x: 1000, y: 1000 },
      referencePixelsPerUnit: 1,
      screenMatch: "expand",
      layoutProfiles: [],
      nodes: [{
        id: "external-root",
        active: true,
        opacity: 1,
        layout: {
          kind: "rect",
          anchorMin: { x: 0.5, y: 0.5 },
          anchorMax: { x: 0.5, y: 0.5 },
          pivot: { x: 0.5, y: 0.5 },
          anchoredPosition: {
            x: -(bounds.x + bounds.width / 2) * scale,
            y: (bounds.y + bounds.height / 2) * scale,
          },
          sizeDelta: { x: 1000, y: 1000 },
          scale: { x: scale, y: scale },
          rotationDegrees: 0,
        },
      }],
      component: {
        kind: "spine",
        id: "external-spine",
        mediaId: "external-model",
        enabled: true,
        color: { r: 1, g: 1, b: 1, a: 1 },
        skin: inspected.skin,
        flipX: false,
        flipY: false,
        renderScale: 1,
        initialAnimation: initial,
        initialLoop: true,
        startupSequence: initial ? [{ animation: initial, loop: true }] : [],
      },
    },
  }
}

export async function loadExternalModelCatalog(signal?: AbortSignal): Promise<ExternalModelCatalog> {
  const response = await fetch(LIST_URL, { signal })
  if (!response.ok) throw new Error(`Could not load external model list: HTTP ${response.status}`)

  const models = (await response.json()) as ExternalModelEntry[]
  if (!Array.isArray(models) || models.length === 0) throw new Error("No external models")

  const byId = new Map<string, ExternalModelEntry>()
  const meta = new Map<string, ExternalModelMeta>()
  const entries: StandingPreviewEntry[] = models.map(model => {
    const id = crypto.randomUUID()
    byId.set(id, model)
    const backgrounds = model.backgrounds?.length
      ? model.backgrounds.map(background => fileUrl(model.id, background))
      : undefined;
    meta.set(id, {
      ...(backgrounds ? { customBackgrounds: backgrounds } : null),
    });
    return {
      id,
      label: model.name,
      kind: "custom",
      catalogUrl: "",
      voices: null,
      group: "EX",
    };
  });

  const cache = new Map<string, Promise<ImportedSpine>>();
  let catalog: readonly StandingPreviewEntry[] = [];

  function matchCatalog(nextCatalog: readonly StandingPreviewEntry[]) {
    catalog = nextCatalog;
    const matchExternalModel = createExternalModelMatcher(nextCatalog);
    for (const entry of entries) {
      const model = byId.get(entry.id);
      if (!model) continue;
      const match = matchExternalModel(model.name);
      const owner = match ? nextCatalog.find(item => item.id === match.id) : undefined;
      entry.voices = owner?.voices ?? null;
      meta.set(entry.id, {
        ...(match ? { iconCharacterId: match.id } : null),
        ...(meta.get(entry.id)?.customBackgrounds ? { customBackgrounds: meta.get(entry.id)!.customBackgrounds } : null),
      });
    }
  }

  return {
    entries,
    meta,
    has: (id: string) => byId.has(id),
    match: matchCatalog,
    load(id, nextCatalog, loadSignal) {
      const model = byId.get(id);
      if (!model) return Promise.resolve(undefined);
      if (nextCatalog !== catalog) matchCatalog(nextCatalog);
      let pending = cache.get(id);
      if (!pending) {
        pending = buildExternalModel(id, model, catalog, loadSignal)
          .catch(error => {
            cache.delete(id);
            console.warn(`[external-models] Failed to load ${model.name}: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
          });
        cache.set(id, pending);
      }
      return pending;
    },
    dispose() {
      cache.clear();
    },
  };
}
