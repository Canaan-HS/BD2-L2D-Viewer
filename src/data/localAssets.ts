import type { MediaFile } from "@/types/media";

import { createLocalId } from "@/utils/createLocalId";

const byUrl = new Map<string, File>();
const byHash = new Map<string, File>();

export function registerLocalAsset(file: File, sha256: string): MediaFile {
    const url = `local:${createLocalId()}`;
    byUrl.set(url, file);
    byHash.set(sha256, file);

    return { url, sha256, bytes: file.size };
}

export function findLocalAsset(url: string, sha256?: string): File | undefined {
    return byUrl.get(url) ?? (sha256 && !url.startsWith("local:") ? byHash.get(sha256) : undefined);
}

export function releaseLocalAsset({ url, sha256 }: MediaFile) {
    if (byHash.get(sha256) === byUrl.get(url))
        byHash.delete(sha256);

    byUrl.delete(url);
}
