import { t } from "@/i18n";
import type { AnimationSource } from "./createAnimationSource";

import { renderAnimationAudio } from "./renderAnimationAudio";
import { animationVideoSettings, measureAnimationColorSpace } from "./animationVideoSettings";

export interface AnimationExportOptions {
    kind: "animation" | "frames";
    format: "mp4" | "webm";
    fps: number;
    duration: number;
    speed: number;
    transparent: boolean;
    includeAudio: boolean;
    voiceLineId?: string;
}

export function animationFrameCount(options: Pick<AnimationExportOptions, "duration" | "fps">): number {
    return Math.max(1, Math.ceil(options.duration * options.fps - 1e-9));
}

export function validateAnimationExport(options: AnimationExportOptions, width: number, height: number) {
    if (!["animation", "frames"].includes(options.kind) || !["mp4", "webm"].includes(options.format))
        throw new Error("Choose a supported export type and format.");
    if (![24, 30, 60].includes(options.fps))
        throw new Error("Choose 24, 30 or 60 FPS.");
    if (!Number.isFinite(options.duration) || options.duration <= 0 || options.duration > 300)
        throw new Error("Export duration must be between 0 and 300 seconds.");
    if (!Number.isFinite(options.speed) || options.speed < 0.1 || options.speed > 4)
        throw new Error("Export speed must be between 0.1 and 4.");
    if (options.kind === "animation" && (width < 2 || height < 2))
        throw new Error("Video exports need at least 2 pixels per side. Choose frames for smaller images.");

    if (options.kind === "animation" && options.format === "mp4")
    {
        if (options.transparent)
            throw new Error("Choose WebM or frames for a transparent export.");
        if (width % 2 || height % 2)
            throw new Error("MP4 width and height must be even numbers.");

        animationVideoSettings(width, height, options.fps, true);
    }
}

export interface AnimationExportResult {
    blob: Blob;
    fallback: boolean;
}

export async function exportAnimation(
    source: AnimationSource,
    options: AnimationExportOptions,
    signal: AbortSignal,
    progress: (value: number, label: string) => void
): Promise<AnimationExportResult> {
    validateAnimationExport(options, source.canvas.width, source.canvas.height);
    signal.throwIfAborted();

    const count = animationFrameCount(options);
    const duration = count / options.fps;
    const yieldControl = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    if (options.kind === "frames")
    {
        const { ZipWriter, BlobWriter, BlobReader, TextReader } = await import("@zip.js/zip.js/lib/zip-core-native.js");
        signal.throwIfAborted();

        const destination = new BlobWriter("application/zip");
        const zip = new ZipWriter<Blob>(destination, {
            level: 0,
            bufferedWrite: false,
            useWebWorkers: false,
            signal
        });

        try
        {
            for (let frame = 0; frame < count; frame++)
            {
                signal.throwIfAborted();
                source.render(frame / options.fps * options.speed);

                const blob = await new Promise<Blob>((resolve, reject) => {
                    source.canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not encode an animation frame.")), "image/png");
                });
                signal.throwIfAborted();

                await zip.add(`frames/${String(frame).padStart(6, "0")}.png`, new BlobReader(blob));
                progress((frame + 1) / count * 0.99, t("export.progressFrame", { n: frame + 1, total: count }));

                if (frame % 5 === 0)
                    await yieldControl();
            }

            signal.throwIfAborted();
            await zip.add("animation.json", new TextReader(JSON.stringify({
                width: source.canvas.width,
                height: source.canvas.height,
                fps: options.fps,
                frames: count,
                durationSeconds: duration,
                speed: options.speed
            }, null, 4)));

            signal.throwIfAborted();
            progress(0.99, t("export.finishingZip"));
            const result = await zip.close();
            signal.throwIfAborted();
            progress(1, t("export.zipReady"));
            return { blob: result, fallback: false };
        }
        catch (error)
        {
            await destination.writable.abort(error).catch(() => {});
            throw error;
        }
    }

    if (!globalThis.isSecureContext)
        throw new Error("Video export requires HTTPS or localhost. You can still export PNG frames over HTTP.");

    const {
        Output,
        BufferTarget,
        Mp4OutputFormat,
        WebMOutputFormat,
        CanvasSource,
        AudioBufferSource,
        Quality,
        canEncodeVideo,
        canEncodeAudio
    } = await import("mediabunny");

    const settings = animationVideoSettings(source.canvas.width, source.canvas.height, options.fps, options.format === "mp4");
    const quality = new Quality({ bitrate: settings.bitrate });
    const alpha: "keep" | "discard" = options.transparent ? "keep" : "discard";
    const encoding = { quality, alpha, fullCodecString: settings.fullCodecString, latencyMode: "quality" as const };
    const candidates = options.format === "mp4" ? ["avc"] as const : ["vp9", "vp8"] as const;
    let codec: "avc" | "vp9" | "vp8" | undefined;

    try
    {
        for (const candidate of candidates)
        {
            if (await canEncodeVideo(candidate, {
                width: source.canvas.width,
                height: source.canvas.height,
                frameRate: options.fps,
                ...encoding
            }))
            {
                codec = candidate;
                break;
            }
        }
    }
    catch
    {
        // WebCodecs is not available (e.g. Firefox); try MediaRecorder below.
        codec = undefined;
    }

    signal.throwIfAborted();
    if (!codec)
    {
        progress(0, t("export.useRecorder"));
        const blob = await exportAnimationMediaRecorder(source, options, signal, progress);
        return { blob, fallback: true };
    }

    progress(0, t("export.checkingColors"));
    const colorSpace = await measureAnimationColorSpace(
        source.canvas.width,
        source.canvas.height,
        options.fps,
        { codec, ...encoding },
        signal
    );

    signal.throwIfAborted();
    let selectedAudio = source.audio;

    if (options.includeAudio && source.audio.voiceLines?.length)
    {
        const id = options.voiceLineId ?? source.audio.voiceLines[0].id;
        if (!source.audio.voiceLines.some((line) => line.id === id))
            throw new Error("Choose an available standing voice line.");

        selectedAudio = { ...source.audio, cues: source.audio.cues.filter((cue) => cue.id === id) };
    }

    const includeAudio = options.includeAudio && selectedAudio.cues.length > 0;
    const audioCodec = options.format === "mp4" ? "aac" : "opus";
    const audioQuality = new Quality({ bitrate: 192000 });

    if (includeAudio)
    {
        const audioSettings = {
            sampleRate: 48000,
            numberOfChannels: 2,
            quality: audioQuality
        };
        let supported = await canEncodeAudio(audioCodec, audioSettings);

        if (!supported && audioCodec === "aac")
        {
            progress(0, t("export.audioEncoder"));

            const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
            signal.throwIfAborted();

            registerAacEncoder();
            supported = await canEncodeAudio(audioCodec, audioSettings);
        }

        signal.throwIfAborted();
        if (!supported)
            throw new Error("This browser cannot encode audio in this format. Try WebM or disable audio.");
    }

    const target = new BufferTarget();
    const output = new Output({
        format: options.format === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat(),
        target
    });

    const video = new CanvasSource(source.canvas, {
        codec,
        ...encoding,
        onEncodedPacket(_packet, metadata) {
            if (metadata?.decoderConfig)
                metadata.decoderConfig.colorSpace = { ...metadata.decoderConfig.colorSpace, ...colorSpace };
        }
    });

    const audio = includeAudio ? new AudioBufferSource({ codec: audioCodec, quality: audioQuality }) : undefined;
    output.addVideoTrack(video, { frameRate: options.fps });

    if (audio)
        output.addAudioTrack(audio);

    const cancel = () => { void output.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });

    try
    {
        signal.throwIfAborted();
        await output.start();

        const audioJob = audio ? (async () => {
            progress(0, t("export.preparingAudio"));

            const buffer = await renderAnimationAudio(selectedAudio, duration, options.speed, signal);
            signal.throwIfAborted();

            await audio.add(buffer);
        })() : Promise.resolve();

        const videoJob = (async () => {
            for (let frame = 0; frame < count; frame++)
            {
                signal.throwIfAborted();
                source.render(frame / options.fps * options.speed);

                await video.add(frame / options.fps, 1 / options.fps);
                progress((frame + 1) / count * 0.95, t("export.progressFrame", { n: frame + 1, total: count }));

                if (frame % 5 === 0)
                    await yieldControl();
            }
        })();

        const stopOnFailure = async (task: Promise<void>) => {
            try
            {
                await task;
            }
            catch (error)
            {
                cancel();
                throw error;
            }
        };

        const jobs = await Promise.allSettled([stopOnFailure(audioJob), stopOnFailure(videoJob)]);
        const failed = jobs.find((job) => job.status === "rejected");

        if (failed?.status === "rejected")
            throw failed.reason;

        signal.throwIfAborted();
        progress(0.95, t("export.finishing"));

        await output.finalize();
        signal.throwIfAborted();

        if (!target.buffer)
            throw new Error("The encoder produced no animation.");

        progress(1, t("export.ready"));
        return {
            blob: new Blob([target.buffer], { type: options.format === "mp4" ? "video/mp4" : "video/webm" }),
            fallback: false
        };
    }
    finally
    {
        signal.removeEventListener("abort", cancel);

        if (output.state !== "finalized" && output.state !== "canceled")
            await output.cancel();
    }
}

// Firefox and some other browsers do not expose WebCodecs encoders. Record the
// export canvas in real time with MediaRecorder as a WebM (or MP4 if supported)
// fallback, preserving audio when available.
async function exportAnimationMediaRecorder(
    source: AnimationSource,
    options: AnimationExportOptions,
    signal: AbortSignal,
    progress: (value: number, label: string) => void
): Promise<Blob> {
    if (typeof MediaRecorder === "undefined" || typeof source.canvas.captureStream !== "function")
        throw new Error("This browser cannot encode video. Try exporting PNG frames instead.");

    const mimeType = [
        options.format === "mp4" ? "video/mp4" : "",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm"
    ].find((type) => type && MediaRecorder.isTypeSupported(type));

    if (!mimeType)
        throw new Error("This browser cannot record video. Try exporting PNG frames instead.");

    signal.throwIfAborted();

    const count = animationFrameCount(options);
    const duration = count / options.fps;
    const stream = source.canvas.captureStream(options.fps);
    let audioContext: AudioContext | undefined;

    try
    {
        let selectedAudio = source.audio;

        if (options.includeAudio && source.audio.voiceLines?.length)
        {
            const id = options.voiceLineId ?? source.audio.voiceLines[0].id;
            if (!source.audio.voiceLines.some((line) => line.id === id))
                throw new Error("Choose an available standing voice line.");

            selectedAudio = { ...source.audio, cues: source.audio.cues.filter((cue) => cue.id === id) };
        }

        if (options.includeAudio && selectedAudio.cues.length)
        {
            progress(0, t("export.fallbackAudio"));
            const buffer = await renderAnimationAudio(selectedAudio, duration, options.speed, signal);
            signal.throwIfAborted();

            audioContext = new AudioContext();
            const destination = audioContext.createMediaStreamDestination();
            const node = audioContext.createBufferSource();
            node.buffer = buffer;
            node.connect(destination);
            node.start(0);
            destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
        }

        const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 10_000_000 });
        const chunks: BlobPart[] = [];
        let finished: () => void;
        let failed: (error: Error) => void;
        const stopped = new Promise<void>((resolve, reject) => {
            finished = resolve;
            failed = reject;
        });
        void stopped.catch(() => {});

        recorder.ondataavailable = (event) => {
            if (event.data.size > 0)
                chunks.push(event.data);
        };
        recorder.onerror = () => failed(new Error("The browser failed to record the WebM video."));
        recorder.onstop = () => finished();

        const cancel = () => {
            if (recorder.state !== "inactive")
                recorder.stop();
        };
        signal.addEventListener("abort", cancel, { once: true });

        const transparentNote = options.transparent && !mimeType.startsWith("video/mp4")
            ? " (WebM alpha is not preserved)"
            : "";

        try
        {
            signal.throwIfAborted();
            if (audioContext?.state === "suspended")
                await audioContext.resume();

            recorder.start();
            const frameMs = 1000 / options.fps;

            for (let frame = 0; frame < count; frame++)
            {
                signal.throwIfAborted();
                const started = performance.now();
                source.render(frame / options.fps * options.speed);
                progress((frame + 1) / count * 0.95, `${t("export.recording", { n: frame + 1, total: count })}${transparentNote}`);
                await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, frameMs - (performance.now() - started))));
            }

            signal.throwIfAborted();
            if (recorder.state === "recording")
                recorder.stop();
            await stopped;
            signal.throwIfAborted();

            progress(1, t("export.ready"));
            return new Blob(chunks, { type: recorder.mimeType || mimeType });
        }
        finally
        {
            signal.removeEventListener("abort", cancel);
            if (recorder.state !== "inactive")
                recorder.stop();

            await audioContext?.close().catch(() => {});
        }
    }
    catch (error)
    {
        stream.getTracks().forEach((track) => track.stop());
        if (audioContext && audioContext.state !== "closed")
            await audioContext.close().catch(() => {});
        throw error;
    }

    stream.getTracks().forEach((track) => track.stop());
}
