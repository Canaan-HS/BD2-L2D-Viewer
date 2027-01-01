import type { VoiceLanguage } from "@/types/audio";
import type { CharacterVersion } from "@/data/loadCatalog";

import { defineStore } from "pinia";
import { reactive, toRefs, watch } from "vue";

export type AudioLanguage = VoiceLanguage;
export type SortOrder = "name-asc" | "name-desc" | "release-desc" | "release-asc" | "added-desc" | "added-asc";
export const APPEARANCE_DEFAULTS = { fontSize: 16, spacing: 1 };

const SETTINGS_STORAGE_KEY = "bd2-l2d-viewer-settings";
const DEFAULT_SETTINGS = {
    audioLanguage: "JP" as AudioLanguage,
    autoPlayAndLoop: true,
    autoAdvanceFatedGuests: false,
    loadBackgrounds: true,
    loadAudio: true,
    volume: 1,
    background: "#1d1f26",
    sortOrder: "name-asc" as SortOrder,
    speed: 1,
    characterVersion: "original" as CharacterVersion,
    ...APPEARANCE_DEFAULTS,
    // Panel widths in rem, so they grow with the text size.
    leftSize: 20,
    rightSize: 21,
    leftOpen: true,
    rightOpen: true
};

function loadSettings(): typeof DEFAULT_SETTINGS {
    try
    {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}") };
    }
    catch
    {
        return { ...DEFAULT_SETTINGS };
    }
}

export const useSettingsStore = defineStore("settingsStore", () => {
    const state = reactive(loadSettings());

    watch(state, (value) => window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(value)));
    watch(() => [state.fontSize, state.spacing], ([fontSize, spacing]) => {
        document.documentElement.style.fontSize = `${fontSize}px`;
        document.documentElement.style.setProperty("--space", String(spacing));
    }, { immediate: true });

    return toRefs(state);
});
