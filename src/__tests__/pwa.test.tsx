import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const native = vi.hoisted(() => ({ value: false }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.value },
}));

import { act } from "@testing-library/react";
import {
  iosBrowser,
  isIos,
  isStandalone,
  listenInstallPrompt,
  registerServiceWorker,
  resetInstallPrompt,
  safariVersion,
  shareBehindMore,
  shouldShowInstallHint,
} from "../lib/pwa";
import InstallHint, { InstallCard } from "../components/InstallHint";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const IPHONE_26 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const CHROME_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1";
const INSTAGRAM_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G86 Instagram 400.0.0";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";

function setUa(ua: string, touch = 0) {
  Object.defineProperty(navigator, "userAgent", {
    value: ua,
    configurable: true,
  });
  Object.defineProperty(navigator, "maxTouchPoints", {
    value: touch,
    configurable: true,
  });
}

beforeEach(() => {
  native.value = false;
  localStorage.clear();
  setUa(IPHONE, 5);
  Object.defineProperty(navigator, "standalone", {
    value: undefined,
    configurable: true,
  });
  resetInstallPrompt();
});

describe("which Safari", () => {
  it("reads Safari 26 from Version/, not from the frozen iOS 18_6", () => {
    expect(safariVersion(IPHONE_26)).toBe(26);
    expect(shareBehindMore(IPHONE_26)).toBe(true);
    expect(shareBehindMore(IPHONE)).toBe(false);
  });
  it("tells Safari from other browsers and in-app browsers", () => {
    expect(iosBrowser(IPHONE_26)).toBe("safari");
    expect(iosBrowser(CHROME_IOS)).toBe("other");
    expect(iosBrowser(INSTAGRAM_IOS)).toBe("in-app");
  });
});

describe("isIos", () => {
  it("detects iPhone, and iPad posing as a Mac with touch", () => {
    expect(isIos(IPHONE, 5)).toBe(true);
    expect(isIos(IPAD_DESKTOP, 5)).toBe(true);
  });
  it("ignores a real Mac and Android", () => {
    expect(isIos(IPAD_DESKTOP, 0)).toBe(false);
    expect(isIos(ANDROID, 5)).toBe(false);
  });
});

describe("install hint", () => {
  it("shows on an iPhone in the browser and stays hidden once dismissed", async () => {
    render(<InstallHint />);
    expect(
      screen.getByRole("dialog", { name: /Instala CatTrainer en tu iPhone/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("Añadir a pantalla de inicio")).toBeInTheDocument();
    expect(screen.getByTestId("install-arrow")).toHaveClass("bottom-center");
    await userEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shouldShowInstallHint()).toBe(false);
  });
  it("on Safari 26 sends the person through ··· and points at it", () => {
    setUa(IPHONE_26, 5);
    render(<InstallHint />);
    expect(screen.getByRole("img", { name: "Más (···)" })).toBeInTheDocument();
    expect(screen.getByText(/Abrir como app web/)).toBeInTheDocument();
    expect(screen.getByTestId("install-arrow")).toHaveClass("bottom-right");
  });
  it("in Chrome on the iPhone asks to open it in Safari, with no arrow", async () => {
    setUa(CHROME_IOS, 5);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<InstallHint />);
    expect(screen.getByText(/abre CatTrainer en/)).toBeInTheDocument();
    expect(screen.queryByTestId("install-arrow")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Copiar enlace" }),
    );
    expect(writeText).toHaveBeenCalledWith(window.location.origin + "/");
    expect(
      screen.getByRole("button", { name: /Enlace copiado/ }),
    ).toBeInTheDocument();
  });
  it("is not shown once installed on the Home Screen", () => {
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    });
    expect(isStandalone()).toBe(true);
    expect(shouldShowInstallHint()).toBe(false);
  });
  it("is not shown inside the Android app or on other devices", () => {
    native.value = true;
    expect(shouldShowInstallHint()).toBe(false);
    native.value = false;
    setUa(ANDROID, 5);
    expect(shouldShowInstallHint()).toBe(false);
  });
});

describe("Android install button", () => {
  function fireInstallable() {
    const prompt = vi.fn(() => Promise.resolve());
    const e = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt,
        userChoice: Promise.resolve({ outcome: "accepted" as const }),
      },
    );
    act(() => {
      window.dispatchEvent(e);
    });
    return { prompt, e };
  }

  it("offers a real «Instalar» once the browser allows it, and hides after installing", async () => {
    setUa(ANDROID, 5);
    listenInstallPrompt();
    render(<InstallHint />);
    expect(screen.queryByRole("dialog")).toBeNull();
    const { prompt, e } = fireInstallable();
    expect(e.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Instalar" }));
    expect(prompt).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem("gt.installHintDismissed")).toBe("1");
  });

  it("Ajustes keeps the «Instalar» button even after «Ahora no»", async () => {
    setUa(ANDROID, 5);
    listenInstallPrompt();
    render(
      <>
        <InstallHint />
        <InstallCard />
      </>,
    );
    fireInstallable();
    await userEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Instalar" }),
    ).toBeInTheDocument();
  });
});

describe("registerServiceWorker", () => {
  it("does nothing in development builds or inside the Android app", () => {
    const add = vi.spyOn(window, "addEventListener");
    registerServiceWorker(false);
    native.value = true;
    registerServiceWorker(true);
    expect(add).not.toHaveBeenCalledWith("load", expect.anything());
    add.mockRestore();
  });
  it("registers /sw.js on load in the web build", () => {
    const register = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register },
      configurable: true,
    });
    registerServiceWorker(true);
    window.dispatchEvent(new Event("load"));
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });
});
