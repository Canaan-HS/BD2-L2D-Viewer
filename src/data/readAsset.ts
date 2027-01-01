import type { MediaFile } from "@/types/media";

import { getDataBaseUrl } from "./dataOrigin";
import { findLocalAsset } from "./localAssets";

type AssetRequest = Pick<MediaFile, "url"> & Partial<Pick<MediaFile, "sha256" | "bytes">>;

export async function readAsset(file: AssetRequest, signal: AbortSignal, cache: RequestCache = "default"): Promise<ArrayBuffer> {
    signal.throwIfAborted();

    const base = getDataBaseUrl();
    const externalLocal = file.url.startsWith("/external-models/file/");
    const url = new URL(file.url, externalLocal ? document.baseURI : base);
    const local = findLocalAsset(file.url, file.sha256);
    const registered = file.url.startsWith("local:") && local !== undefined;

    if (!registered && !externalLocal && (
        !file.url || file.url.trim() !== file.url ||
        /^[a-z][a-z\d+.-]*:/i.test(file.url) ||
        file.url.startsWith("/") || file.url.includes("\\") ||
        url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
        url.search || url.hash
    ))
    {
        throw new Error(`Expected an app-relative asset path: ${file.url}`);
    }

    if (local)
        return local.arrayBuffer();

    const response = await fetch(url, { signal, cache });
    if (!response.ok)
        throw new Error(`Could not load ${file.url}: HTTP ${response.status}`);

    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    return bytes;
}
