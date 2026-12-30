import { describe, expect, it } from "vitest";
import { evaluateBrowserCapabilities } from "../environment";

describe("evaluateBrowserCapabilities", () => {
  it("reports ok when secure context, WebAudio, IndexedDB, H.264, and AAC are all supported", () => {
    const caps = evaluateBrowserCapabilities({
      isStaticMode: true,
      isSecureContext: true,
      hasWebAudio: true,
      hasIndexedDb: true,
      hasWebCodecs: true,
      canEncodeH264: true,
      canEncodeAac: true,
      canEncodeOpus: true,
    });

    expect(caps.mp4ExportSupported).toBe(true);
    expect(caps.preferredAudioCodec).toBe("aac");
    expect(caps.severity).toBe("ok");
    expect(caps.warnings).toHaveLength(0);
  });

  it("reports degraded when AAC is unavailable but Opus fallback works", () => {
    const caps = evaluateBrowserCapabilities({
      isStaticMode: true,
      isSecureContext: true,
      hasWebAudio: true,
      hasIndexedDb: true,
      hasWebCodecs: true,
      canEncodeH264: true,
      canEncodeAac: false,
      canEncodeOpus: true,
    });

    expect(caps.mp4ExportSupported).toBe(true);
    expect(caps.preferredAudioCodec).toBe("opus");
    expect(caps.severity).toBe("degraded");
    expect(caps.warnings[0]).toMatch(/Opus/i);
  });

  it("reports unsupported when browser lacks WebCodecs or H.264 encoding (e.g. Firefox / older browsers)", () => {
    const noWebCodecs = evaluateBrowserCapabilities({
      isStaticMode: true,
      isSecureContext: true,
      hasWebAudio: true,
      hasIndexedDb: true,
      hasWebCodecs: false,
      canEncodeH264: false,
      canEncodeAac: false,
      canEncodeOpus: false,
    });

    expect(noWebCodecs.mp4ExportSupported).toBe(false);
    expect(noWebCodecs.severity).toBe("unsupported");
    expect(noWebCodecs.headline).toMatch(/not supported/i);
    expect(noWebCodecs.warnings.some((w) => /WebCodecs/i.test(w))).toBe(true);

    const noH264 = evaluateBrowserCapabilities({
      isStaticMode: true,
      isSecureContext: true,
      hasWebAudio: true,
      hasIndexedDb: true,
      hasWebCodecs: true,
      canEncodeH264: false,
      canEncodeAac: true,
      canEncodeOpus: true,
    });

    expect(noH264.mp4ExportSupported).toBe(false);
    expect(noH264.severity).toBe("unsupported");
    expect(noH264.warnings.some((w) => /H\.264/i.test(w))).toBe(true);
  });

  it("reports unsupported when page is not in a secure context", () => {
    const insecure = evaluateBrowserCapabilities({
      isStaticMode: true,
      isSecureContext: false,
      hasWebAudio: true,
      hasIndexedDb: true,
      hasWebCodecs: true,
      canEncodeH264: true,
      canEncodeAac: true,
      canEncodeOpus: true,
    });

    expect(insecure.mp4ExportSupported).toBe(false);
    expect(insecure.severity).toBe("unsupported");
    expect(insecure.warnings.some((w) => /HTTPS/i.test(w))).toBe(true);
  });
});
