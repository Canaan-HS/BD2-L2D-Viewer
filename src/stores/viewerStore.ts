import type { CharacterVersion } from "@/data/loadCatalog";

import { defineStore } from "pinia";
import { useSettingsStore } from "./settingsStore";

export const useViewerStore = defineStore("viewer", {
    state: () => ({
        selectedId: "",
        characterVersion: "original" as CharacterVersion,
        mode: "character" as "character" | "ultimate" | "dating",
        fatedId: "",
        ultimateId: "",
        animation: "",
        playing: true,
        abStart: null as number | null,
        abEnd: null as number | null
    }),
    actions: {
        select(id: string) {
            if (this.selectedId === id)
                return;

            this.$patch({
                selectedId: id,
                characterVersion: useSettingsStore().characterVersion,
                mode: "character",
                fatedId: "",
                ultimateId: "",
                animation: "",
                playing: true,
                abStart: null,
                abEnd: null
            });
        },
        clearAbLoop() {
            this.abStart = null;
            this.abEnd = null;
        }
    }
});
