export interface ChangelogEntry {
    date: string;
    changes: string[];
}

const changelogCacheKey = "bd2-l2d-viewer-changelog";
const upstreamChangelogUrl = "https://raw.githubusercontent.com/Jelosus2/BD2-L2D-Viewer/refs/heads/main/src/utils/changelog.ts";

function parseEntries(value: unknown): ChangelogEntry[] | undefined {
    if (!Array.isArray(value))
        return undefined;

    const entries: ChangelogEntry[] = [];

    for (const item of value)
    {
        if (!item || typeof item !== "object")
            return undefined;

        const { date, changes } = item as Record<string, unknown>;

        if (typeof date !== "string" || !/^\d{2}\/\d{2}\/\d{4}$/.test(date) ||
            !Array.isArray(changes) || !changes.every(change => typeof change === "string"))
            return undefined;

        entries.push({ date, changes });
    }

    return entries;
}

function parseChangelogSource(text: string): ChangelogEntry[] {
    const body = text.trim()
        .replace(/^export\s+default\s*/, "")
        .replace(/\s+as\s+Array<[\s\S]*?>;\s*$/, "")
        .replace(/,\s*([}\]])/g, "$1")
        .trim();

    if (!body.startsWith("[") || !body.endsWith("]"))
        throw new Error("Invalid changelog source.");

    const entries = parseEntries(JSON.parse(body));
    if (!entries)
        throw new Error("Invalid changelog entries.");

    return entries;
}

function readCachedEntries(): ChangelogEntry[] | undefined {
    try
    {
        const value = window.sessionStorage.getItem(changelogCacheKey);
        return value ? parseEntries(JSON.parse(value)) : undefined;
    }
    catch
    {
        return undefined;
    }
}

export async function loadChangelog(signal: AbortSignal): Promise<ChangelogEntry[]> {
    const cached = readCachedEntries();
    if (cached)
        return cached;

    const response = await fetch(upstreamChangelogUrl, { signal, cache: "no-store" });
    if (!response.ok)
        throw new Error(`Could not load changelog: HTTP ${response.status}`);

    const entries = parseChangelogSource(await response.text());

    try
    {
        window.sessionStorage.setItem(changelogCacheKey, JSON.stringify(entries));
    }
    catch
    {
        // Changelog still works when session storage is unavailable.
    }

    return entries;
}
