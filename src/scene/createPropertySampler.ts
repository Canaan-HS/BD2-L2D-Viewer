import type { PropertyTrack } from "@/types/scene";

export function createPropertySampler(track: Extract<PropertyTrack, { kind: "scalar" }>): (timeSeconds: number) => number | undefined;
export function createPropertySampler(track: Extract<PropertyTrack, { kind: "boolean" | "threshold" }>): (timeSeconds: number) => boolean | undefined;
export function createPropertySampler(track: PropertyTrack): (timeSeconds: number) => number | boolean | undefined;
export function createPropertySampler(track: PropertyTrack) {
    const keys = track.keys;
    const sample = (timeSeconds: number): number | boolean | undefined => {
        let low = 0;
        let high = keys.length;

        while (low < high)
        {
            const middle = (low + high) >> 1;

            if (keys[middle].time <= timeSeconds)
                low = middle + 1;
            else
                high = middle;
        }

        if (low === 0)
            return undefined;

        const key = keys[low - 1];
        if (!("interpolation" in key) || key.interpolation === "step" || low === keys.length)
            return key.value;

        const next = keys[low] as typeof key;
        const delta = timeSeconds - key.time;
        if (key.interpolation === "linear")
            return key.value + (next.value - key.value) * (delta / (next.time - key.time));

        const [a, b, c] = key.coefficients;
        return ((a * delta + b) * delta + c) * delta + key.value;
    };

    if (track.kind !== "threshold")
        return sample;

    return (timeSeconds: number): boolean | undefined => {
        const value = sample(timeSeconds) as number | undefined;

        return value === undefined ? undefined : Math.abs(Math.fround(value)) > Math.fround(0.001);
    };
}
