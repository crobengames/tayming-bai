import { mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deleteAsset,
  getAsset,
  registerExistingFile,
  registerUploadedAsset,
  resetMediaStoreCache,
} from "../mediaStore.js";

const TEST_DIR = path.resolve(process.cwd(), "server", "tmp", "test-media-store-suite");
const TEST_MANIFEST = path.join(TEST_DIR, "manifest.json");

describe("mediaStore persistence", () => {
  beforeAll(() => {
    rmSync(TEST_DIR, { recursive: true, force: true });
    mkdirSync(TEST_DIR, { recursive: true });
    process.env.TAYMING_MEDIA_MANIFEST_PATH = TEST_MANIFEST;
    resetMediaStoreCache();
  });

  afterAll(() => {
    delete process.env.TAYMING_MEDIA_MANIFEST_PATH;
    resetMediaStoreCache();
    rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it("persists uploaded assets across server cache resets and prunes missing files", async () => {
    const fileA = path.join(TEST_DIR, "track-a.mp3");
    const fileB = path.join(TEST_DIR, "track-b.mp3");
    writeFileSync(fileA, Buffer.from("FAKE_A"));
    writeFileSync(fileB, Buffer.from("FAKE_B"));

    const assetA = await registerUploadedAsset(
      {
        path: fileA,
        originalname: "Track A.mp3",
        mimetype: "audio/mpeg",
        size: 6,
      } as Express.Multer.File,
      "audio"
    );
    const assetB = await registerUploadedAsset(
      {
        path: fileB,
        originalname: "Track B.mp3",
        mimetype: "audio/mpeg",
        size: 6,
      } as Express.Multer.File,
      "audio"
    );

    // Delete fileB from disk before simulated restart
    unlinkSync(fileB);
    resetMediaStoreCache();

    const restoredA = getAsset(assetA.id);
    expect(restoredA?.originalName).toBe("Track A.mp3");
    expect(getAsset(assetB.id)).toBeUndefined();

    expect(deleteAsset(assetA.id)).toBe(true);
    expect(getAsset(assetA.id)).toBeUndefined();
  });

  it("reuses the existing asset ID when re-registering the same file path and kind", async () => {
    const projAudio = path.join(TEST_DIR, "project-audio.mp3");
    writeFileSync(projAudio, Buffer.from("PROJECT_AUDIO"));

    const first = await registerExistingFile({
      filePath: projAudio,
      originalName: "Song.mp3",
      mimeType: "audio/mpeg",
      kind: "audio",
      existingInfo: { durationSec: 120 },
    });

    const second = await registerExistingFile({
      filePath: projAudio,
      originalName: "Song.mp3",
      mimeType: "audio/mpeg",
      kind: "audio",
      existingInfo: { durationSec: 120 },
    });

    expect(second.id).toBe(first.id);
    expect(second.url).toBe(first.url);
  });
});
