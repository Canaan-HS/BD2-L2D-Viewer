export type SpineVersion = "4.1" | "4.2";

export function getSpineVersion(version: string): SpineVersion {
    const runtime = version.split(".", 2).join(".");
    if (runtime !== "4.1" && runtime !== "4.2")
        throw new Error(`Unsupported Spine version ${version || "unknown"}. Supported versions are 4.1 and 4.2.`);

    return runtime;
}

export function readSpineVersion(bytes: Uint8Array, format: "binary" | "json"): string {
    if (format === "json")
        return String(JSON.parse(new TextDecoder().decode(bytes))?.skeleton?.spine ?? "");

    let offset = 8;
    let length = 0;

    for (let shift = 0; shift < 32 && offset < bytes.length; shift += 7)
    {
        const byte = bytes[offset++];
        length |= (byte & 0x7f) << shift;
        if (!(byte & 0x80))
            break;
    }

    return new TextDecoder().decode(bytes.subarray(offset, offset + Math.max(0, length - 1)));
}
