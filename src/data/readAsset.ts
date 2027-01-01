import type { MediaFile } from "@/types/media";

import { getDataBaseUrl } from "./dataOrigin";
import { findLocalAsset } from "./localAssets";

type AssetRequest = Pick<MediaFile, "url"> & Partial<Pick<MediaFile, "sha256">>;

export async function readAsset(file: AssetRequest, signal: AbortSignal, cache: RequestCache = "default"): Promise<ArrayBuffer> {
    signal.throwIfAborted();

    const local = findLocalAsset(file.url, file.sha256);
    if (local)
        return local.arrayBuffer();

    const base = file.url.startsWith("/external-models/") ? document.baseURI : getDataBaseUrl();
    const response = await fetch(new URL(file.url, base), { signal, cache });
    if (!response.ok)
        throw new Error(`Could not load ${file.url}: HTTP ${response.status}`);

    return response.arrayBuffer();
}

export async function readJson<T>(url: string, signal: AbortSignal, cache: RequestCache = "no-cache"): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await readAsset({ url }, signal, cache))) as T;
}
