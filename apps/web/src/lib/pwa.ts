export interface PwaEnvLike {
  DEV?: boolean;
  MODE?: string;
  VITE_DISABLE_SW?: string;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface ServiceWorkerRegistrationLike {
  waiting: { postMessage(message: unknown): void } | null;
  installing: {
    state: string;
    addEventListener(type: "statechange", listener: () => void): void;
  } | null;
  addEventListener(type: "updatefound", listener: () => void): void;
}

export interface ServiceWorkerContainerLike {
  controller: { postMessage(message: unknown): void } | null;
  register(
    scriptURL: string,
    options?: RegistrationOptions,
  ): Promise<ServiceWorkerRegistrationLike>;
}

export interface RegisterServiceWorkerOptions {
  scriptUrl?: string;
  env?: PwaEnvLike;
  navigatorObj?: { serviceWorker?: ServiceWorkerContainerLike } | null;
  force?: boolean;
  onUpdateAvailable?: (registration: ServiceWorkerRegistrationLike) => void;
}

export type RegisterServiceWorkerResult =
  | {
      registered: true;
      registration: ServiceWorkerRegistrationLike;
    }
  | {
      registered: false;
      reason: "disabled" | "unsupported" | "error";
    };

export function shouldRegisterServiceWorker(
  env: PwaEnvLike = import.meta.env,
  navigatorObj: { serviceWorker?: ServiceWorkerContainerLike } | null = typeof navigator !==
  "undefined"
    ? navigator
    : null,
): boolean {
  if (!navigatorObj?.serviceWorker) {
    return false;
  }
  if (env.VITE_DISABLE_SW === "true") {
    return false;
  }
  if (env.DEV === true || env.MODE === "test") {
    return false;
  }
  return true;
}

export async function registerServiceWorker(
  options: RegisterServiceWorkerOptions = {},
): Promise<RegisterServiceWorkerResult> {
  const env = options.env ?? import.meta.env;
  const navigatorObj =
    options.navigatorObj !== undefined
      ? options.navigatorObj
      : typeof navigator !== "undefined"
        ? navigator
        : null;

  if (!navigatorObj?.serviceWorker) {
    return { registered: false, reason: "unsupported" };
  }

  if (!options.force && !shouldRegisterServiceWorker(env, navigatorObj)) {
    return { registered: false, reason: "disabled" };
  }

  const sw = navigatorObj.serviceWorker;
  const scriptUrl = options.scriptUrl ?? "/sw.js";

  try {
    const registration = await sw.register(scriptUrl, { scope: "/" });

    if (options.onUpdateAvailable) {
      if (registration.waiting && sw.controller) {
        options.onUpdateAvailable(registration);
      }

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) {
          return;
        }
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && sw.controller) {
            options.onUpdateAvailable?.(registration);
          }
        });
      });
    }

    return { registered: true, registration };
  } catch {
    return { registered: false, reason: "error" };
  }
}

export function activateWaitingServiceWorker(
  registration: Pick<ServiceWorkerRegistrationLike, "waiting"> | null | undefined,
): boolean {
  if (!registration?.waiting) {
    return false;
  }
  registration.waiting.postMessage({ type: "SKIP_WAITING" });
  return true;
}

export interface DisplayModeWindowLike {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
}

export function isStandaloneDisplayMode(
  win: DisplayModeWindowLike | null = typeof window !== "undefined"
    ? (window as unknown as DisplayModeWindowLike)
    : null,
): boolean {
  if (!win) {
    return false;
  }
  if (win.navigator?.standalone === true) {
    return true;
  }
  return Boolean(win.matchMedia?.("(display-mode: standalone)").matches);
}

export interface NavigatorPlatformLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}

export function isIosSafari(
  nav: NavigatorPlatformLike | null = typeof navigator !== "undefined" ? navigator : null,
): boolean {
  if (!nav?.userAgent) {
    return false;
  }
  const ua = nav.userAgent;
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  if (!isIosDevice) {
    return false;
  }
  const isNonSafariIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  const isSafariEngine = /Safari/i.test(ua) && /WebKit/i.test(ua);
  return isSafariEngine && !isNonSafariIosBrowser;
}

export interface InstallPromptController {
  canPrompt(): boolean;
  promptInstall(): Promise<"accepted" | "dismissed" | "unavailable">;
  subscribe(listener: (canPrompt: boolean) => void): () => void;
  destroy(): void;
}

export function createInstallPromptController(
  target: {
    addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  } | null = typeof window !== "undefined" ? window : null,
): InstallPromptController {
  let deferredEvent: BeforeInstallPromptEvent | null = null;
  const listeners = new Set<(canPrompt: boolean) => void>();

  const notify = () => {
    const available = deferredEvent !== null;
    for (const listener of listeners) {
      listener(available);
    }
  };

  const handleBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    deferredEvent = event as BeforeInstallPromptEvent;
    notify();
  };

  const handleAppInstalled = () => {
    deferredEvent = null;
    notify();
  };

  target?.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  target?.addEventListener("appinstalled", handleAppInstalled);

  return {
    canPrompt() {
      return deferredEvent !== null;
    },
    async promptInstall() {
      if (!deferredEvent) {
        return "unavailable";
      }
      const promptEvent = deferredEvent;
      deferredEvent = null;
      notify();
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(deferredEvent !== null);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      target?.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      target?.removeEventListener("appinstalled", handleAppInstalled);
      listeners.clear();
      deferredEvent = null;
    },
  };
}
