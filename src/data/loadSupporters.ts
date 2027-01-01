import { readJson } from "./readAsset";

export interface Supporters {
    updatedAt: string;
    patreon: Array<{ name: string; tier: string }>;
    kofi: string[];
}

export function loadSupporters(signal: AbortSignal): Promise<Supporters> {
    return readJson<Supporters>("data/supporters.json", signal);
}
