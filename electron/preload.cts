import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("taymingDesktop", {
  isDesktop: true,
  platform: process.platform,
  isPortable: Boolean(process.env.TAYMING_IS_PORTABLE === "true"),
});
