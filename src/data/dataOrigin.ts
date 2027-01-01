export const DEFAULT_DATA_ORIGIN = "https://bd2l2dviewer.jelosus1.dev";

let base: URL | undefined;

export function getDataBaseUrl(): URL {
    if (!base)
    {
        base = new URL(import.meta.env.VITE_DATA_ORIGIN?.trim() || DEFAULT_DATA_ORIGIN, document.baseURI);
        if (!base.pathname.endsWith("/"))
            base.pathname += "/";
    }

    return base;
}

export function resolveAssetUrl(path: string): URL {
    return new URL(path, getDataBaseUrl());
}
