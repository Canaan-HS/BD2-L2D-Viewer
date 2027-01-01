export const DEFAULT_DATA_ORIGIN = "https://bd2l2dviewer.jelosus1.dev";

export function getDataBaseUrl(): URL {
    const configured = import.meta.env.VITE_DATA_ORIGIN;
    const origin = typeof configured === "string" && configured.trim()
        ? configured.trim()
        : DEFAULT_DATA_ORIGIN;

    try
    {
        const url = new URL(origin, document.baseURI);
        if (!url.pathname.endsWith("/"))
            url.pathname += "/";
        url.search = "";
        url.hash = "";
        return url;
    }
    catch
    {
        return new URL(`${DEFAULT_DATA_ORIGIN}/`);
    }
}

export function resolveAssetUrl(path: string): URL {
    return new URL(path, getDataBaseUrl());
}
