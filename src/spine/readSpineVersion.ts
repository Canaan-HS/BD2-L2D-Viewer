export type SpineVersion = "4.1" | "4.2";

export function getSpineVersion(version: unknown): SpineVersion {
    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version))
        throw new Error("Missing or invalid Spine version in the skeleton header.");

    const [major, minor] = version.split(".");
    const runtimeVersion = `${major}.${minor}`;

    if (runtimeVersion !== "4.1" && runtimeVersion !== "4.2")
        throw new Error(`Unsupported Spine version ${version}. Supported versions are 4.1 and 4.2.`);

    return runtimeVersion;
}

export function readBinarySpineVersion(bytes: Uint8Array): SpineVersion {
    return getSpineVersion(readBinaryVersionString(bytes));
}

export function readJsonSpineVersion(json: unknown): SpineVersion {
    const data = json as { skeleton?: { spine?: unknown } } | null;
    return getSpineVersion(data?.skeleton?.spine);
}

export function readSpineVersionString(bytes: ArrayBuffer, format: "binary" | "json"): string {
    const version = format === "json"
        ? (JSON.parse(new TextDecoder().decode(bytes)) as { skeleton?: { spine?: unknown } } | null)?.skeleton?.spine
        : readBinaryVersionString(new Uint8Array(bytes));

    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version))
        throw new Error("Missing or invalid Spine version in the skeleton header.");

    return version;
}

export function readSpineVersion(bytes: ArrayBuffer, format: "binary" | "json"): SpineVersion {
    return getSpineVersion(readSpineVersionString(bytes, format));
}

function readBinaryVersionString(bytes: Uint8Array): string {
    let offset = 8;
    let length = 0;
    let shift = 0;

    while (true)
    {
        if (offset >= bytes.length || shift > 28)
            throw new Error("Invalid Spine binary header.");

        const byte = bytes[offset++];
        length += (byte & 0x7f) * 2 ** shift;
        if (!(byte & 0x80))
            break;
        shift += 7;
    }

    if (length < 2 || length > bytes.length - offset + 1)
        throw new Error("Invalid Spine binary version string.");

    return new TextDecoder().decode(bytes.subarray(offset, offset + length - 1));
}
