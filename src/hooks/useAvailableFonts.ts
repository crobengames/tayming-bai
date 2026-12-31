import { useEffect, useState } from "react";
import { BUNDLED_FONT_OPTIONS, type FontOption } from "../shared/fonts";
import {
  addGoogleFont as addGoogleFontApi,
  ensureServerGoogleFontFaces,
  fetchFontCatalog,
  removeGoogleFont as removeGoogleFontApi,
  requestBrowserLocalFonts,
  supportsLocalFontAccess,
} from "../api/fontsApi";
import { errorMessage } from "../api/client";
import { isStaticWebMode } from "../runtime/environment";

interface FontStoreState {
  bundledFonts: FontOption[];
  googleFonts: FontOption[];
  systemFonts: FontOption[];
  source: "server" | "local-font-access" | "probe";
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingLocalFonts: boolean;
  isAddingGoogleFont: boolean;
  googleFontError: string | null;
  error: string | null;
  initialized: boolean;
}

let state: FontStoreState = {
  bundledFonts: [...BUNDLED_FONT_OPTIONS],
  googleFonts: [],
  systemFonts: [],
  source: isStaticWebMode() ? "probe" : "server",
  isLoading: false,
  isRefreshing: false,
  isLoadingLocalFonts: false,
  isAddingGoogleFont: false,
  googleFontError: null,
  error: null,
  initialized: false,
};

const listeners = new Set<() => void>();
let inflightLoad: Promise<void> | null = null;

function setState(patch: Partial<FontStoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

async function loadCatalog(refresh = false): Promise<void> {
  if (inflightLoad && !refresh) return inflightLoad;

  setState(
    refresh
      ? { isRefreshing: true, error: null }
      : { isLoading: !state.initialized, error: null }
  );

  const task = (async () => {
    try {
      const catalog = await fetchFontCatalog({ refresh });
      setState({
        bundledFonts: catalog.bundled,
        googleFonts: catalog.google,
        systemFonts: catalog.system,
        source: catalog.source,
        isLoading: false,
        isRefreshing: false,
        initialized: true,
        error: null,
      });
    } catch (err) {
      setState({
        isLoading: false,
        isRefreshing: false,
        initialized: true,
        error: errorMessage(err, "Failed to load available fonts."),
      });
    } finally {
      inflightLoad = null;
    }
  })();

  inflightLoad = task;
  return task;
}

async function loadBrowserSystemFontsAction(): Promise<void> {
  if (state.isLoadingLocalFonts) return;
  setState({ isLoadingLocalFonts: true, error: null });
  try {
    const discovered = await requestBrowserLocalFonts(state.googleFonts);
    setState({
      systemFonts: discovered,
      source: "local-font-access",
      isLoadingLocalFonts: false,
      error: null,
    });
  } catch (err) {
    setState({
      isLoadingLocalFonts: false,
      error: errorMessage(err, "Permission was denied or local fonts could not be loaded."),
    });
  }
}

async function addGoogleFontAction(rawInput: string): Promise<FontOption | null> {
  setState({ isAddingGoogleFont: true, googleFontError: null });
  try {
    const added = await addGoogleFontApi(rawInput);
    const exists = state.googleFonts.some(
      (f) => f.family.toLowerCase() === added.family.toLowerCase()
    );
    const nextGoogle = exists
      ? state.googleFonts.map((f) =>
          f.family.toLowerCase() === added.family.toLowerCase() ? added : f
        )
      : [...state.googleFonts, added].sort((a, b) =>
          a.family.localeCompare(b.family, undefined, { sensitivity: "base" })
        );

    if (!isStaticWebMode()) {
      ensureServerGoogleFontFaces(nextGoogle);
    }

    // Remove from system list if it happened to be duplicated there
    const nextSystem = state.systemFonts.filter(
      (f) => f.family.toLowerCase() !== added.family.toLowerCase()
    );

    setState({
      googleFonts: nextGoogle,
      systemFonts: nextSystem,
      isAddingGoogleFont: false,
      googleFontError: null,
    });
    return added;
  } catch (err) {
    setState({
      isAddingGoogleFont: false,
      googleFontError: errorMessage(err, "Could not add Google Font."),
    });
    return null;
  }
}

async function removeGoogleFontAction(slug: string, family: string): Promise<void> {
  try {
    await removeGoogleFontApi(slug, family);
    const nextGoogle = state.googleFonts.filter(
      (f) => f.slug !== slug && f.family.toLowerCase() !== family.toLowerCase()
    );
    if (!isStaticWebMode()) {
      ensureServerGoogleFontFaces(nextGoogle);
    }
    setState({ googleFonts: nextGoogle, googleFontError: null });
  } catch (err) {
    setState({ googleFontError: errorMessage(err, `Failed to remove "${family}".`) });
  }
}

function clearGoogleFontErrorAction(): void {
  if (state.googleFontError) {
    setState({ googleFontError: null });
  }
}

/**
 * Shared hook exposing bundled OFL fonts, cached/added Google Fonts, and discovered system fonts.
 * Backed by a module-level cache so Lyrics, Title Card, End Card, and CueEditor share one catalog.
 */
export function useAvailableFonts() {
  const [snapshot, setSnapshot] = useState<FontStoreState>(state);

  useEffect(() => {
    const sync = () => setSnapshot(state);
    listeners.add(sync);
    sync();
    if (!state.initialized && !inflightLoad) {
      void loadCatalog(false);
    }
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const staticWeb = isStaticWebMode();
  const canLoadLocalFonts = staticWeb && supportsLocalFontAccess();
  const localFontsLoaded = snapshot.source === "local-font-access";

  return {
    bundledFonts: snapshot.bundledFonts,
    googleFonts: snapshot.googleFonts,
    systemFonts: snapshot.systemFonts,
    source: snapshot.source,
    isLoading: snapshot.isLoading,
    isRefreshing: snapshot.isRefreshing,
    isLoadingLocalFonts: snapshot.isLoadingLocalFonts,
    isAddingGoogleFont: snapshot.isAddingGoogleFont,
    googleFontError: snapshot.googleFontError,
    error: snapshot.error,
    isStaticWeb: staticWeb,
    canLoadLocalFonts,
    localFontsLoaded,
    refreshSystemFonts: () => loadCatalog(true),
    loadBrowserSystemFonts: loadBrowserSystemFontsAction,
    addGoogleFont: addGoogleFontAction,
    removeGoogleFont: removeGoogleFontAction,
    clearGoogleFontError: clearGoogleFontErrorAction,
  };
}
