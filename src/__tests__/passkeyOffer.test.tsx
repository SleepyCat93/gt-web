import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const native = vi.hoisted(() => ({ value: false }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.value },
}));

import { logout } from "../api/auth";
import {
  addPasskey,
  confirmPasswordInBackground,
  forgetPasskeyServerCheck,
  loginWithPasskey,
} from "../api/passkeys";
import {
  dismissPasskeyOffer,
  hasPasskeyHere,
  markPasskeyHere,
  passkeyOfferDue,
  SNOOZE_DAYS,
} from "../lib/passkeyHints";
import LoginPage from "../pages/LoginPage";
import PasskeyOffer, { unlockWords } from "../components/PasskeyOffer";
import InstallHint, { InstallCard } from "../components/InstallHint";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const bytes = (...b: number[]) => new Uint8Array(b).buffer;
const CONFIG = {
  status: 200,
  data: { mfa: { supported_types: ["webauthn"], passkey_login_enabled: true } },
};
const REQUEST = {
  publicKey: {
    challenge: "AAEC",
    rpId: "luigi.example.ts.net",
    userVerification: "required",
  },
};
const CREATION = {
  publicKey: {
    challenge: "AAEC",
    rp: { id: "luigi.example.ts.net", name: "CatTrainer" },
    user: { id: "Mg", name: "ana", displayName: "ana" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
  },
};
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0 Safari/537.36";

function assertion() {
  return {
    id: "AQI",
    rawId: bytes(1, 2),
    type: "public-key",
    response: {
      clientDataJSON: bytes(3),
      authenticatorData: bytes(4),
      signature: bytes(5),
      userHandle: bytes(6),
    },
    getClientExtensionResults: () => ({}),
  };
}
function attestation() {
  return {
    id: "AQI",
    rawId: bytes(1, 2),
    type: "public-key",
    response: {
      clientDataJSON: bytes(3),
      attestationObject: bytes(7),
      getTransports: () => ["internal"],
    },
    getClientExtensionResults: () => ({}),
  };
}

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

let credentials: {
  get: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
};
let conditional = false;

beforeEach(() => {
  localStorage.clear();
  forgetPasskeyServerCheck();
  native.value = false;
  conditional = false;
  setUa(WINDOWS);
  Object.defineProperty(navigator, "standalone", {
    value: undefined,
    configurable: true,
  });
  const pkc = function PublicKeyCredential() {} as unknown as {
    isConditionalMediationAvailable: () => Promise<boolean>;
  };
  pkc.isConditionalMediationAvailable = async () => conditional;
  vi.stubGlobal("PublicKeyCredential", pkc);
  credentials = {
    get: vi.fn(async () => assertion()),
    create: vi.fn(async () => attestation()),
  };
  Object.defineProperty(navigator, "credentials", {
    value: credentials,
    configurable: true,
  });
});

afterEach(() => {
  logout();
  vi.unstubAllGlobals();
});

function withQuery(ui: React.ReactNode) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("passkey hints", () => {
  it("the offer is due until a passkey is here, snoozed for two weeks, or turned off", () => {
    const now = Date.UTC(2026, 11, 5);
    expect(passkeyOfferDue(now)).toBe(true);
    dismissPasskeyOffer(false, now);
    expect(passkeyOfferDue(now + 86_400_000)).toBe(false);
    expect(passkeyOfferDue(now + SNOOZE_DAYS * 86_400_000)).toBe(true);
    dismissPasskeyOffer(true, now);
    expect(passkeyOfferDue(now + 365 * 86_400_000)).toBe(false);
    localStorage.clear();
    markPasskeyHere();
    expect(passkeyOfferDue(now)).toBe(false);
  });

  it("signing in with a passkey remembers that this browser has one; a refused one forgets it", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          json({
            data: { request_options: REQUEST },
            meta: { session_token: "st" },
          }),
        )
        .mockResolvedValueOnce(
          json({
            status: 200,
            meta: { access_token: "acc", refresh_token: "ref" },
          }),
        )
        .mockResolvedValueOnce(
          json({
            data: { request_options: REQUEST },
            meta: { session_token: "st" },
          }),
        )
        .mockResolvedValueOnce(
          json({ status: 401, meta: { is_authenticated: false } }, 401),
        ),
    );
    await loginWithPasskey();
    expect(hasPasskeyHere()).toBe(true);
    await expect(loginWithPasskey()).rejects.toThrow();
    expect(hasPasskeyHere()).toBe(false);
  });

  it("names how each device unlocks", () => {
    expect(unlockWords(IPHONE, 5)).toMatch(/Face ID/);
    expect(unlockWords(WINDOWS, 0)).toMatch(/Windows Hello/);
    expect(
      unlockWords("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0),
    ).toMatch(/Touch ID/);
  });

  it("creating a passkey waits for the password confirmed in the background after sign-in", async () => {
    localStorage.setItem("gt.refresh", "ref");
    const order: string[] = [];
    let release: () => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("tokens/refresh"))
          return json({ meta: { access_token: "acc", refresh_token: "ref2" } });
        if (url.includes("login-challenge")) return json({}, 404);
        if (url.includes("reauthenticate")) {
          await new Promise<void>((r) => (release = r));
          order.push("reauth");
          return json({ status: 200, meta: { is_authenticated: true } });
        }
        order.push(init?.method ?? "GET");
        if (init?.method === "POST")
          return json({ status: 200, data: { id: 3 } });
        return json({ status: 200, data: { creation_options: CREATION } });
      }),
    );
    confirmPasswordInBackground("secreto");
    const adding = addPasskey("Ordenador Windows");
    await waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([u]) => String(u).includes("reauthenticate")),
      ).toBe(true),
    );
    release();
    await adding;
    expect(order).toEqual(["reauth", "GET", "POST"]);
    expect(hasPasskeyHere()).toBe(true);
  });
});

describe("login screen", () => {
  it("with a passkey here, the passkey comes first and the password folds away", async () => {
    markPasskeyHere();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(CONFIG)),
    );
    render(withQuery(<LoginPage />));
    expect(
      await screen.findByRole("button", { name: "Entrar con huella o cara" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Contraseña")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Entrar con contraseña" }),
    );
    expect(screen.getByLabelText("Contraseña")).toBeTruthy();
  });

  it("a refused passkey unfolds the password form with the reason", async () => {
    markPasskeyHere();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/config")) return json(CONFIG);
        if (init?.method === "POST")
          return json({ status: 401, meta: { is_authenticated: false } }, 401);
        return json({
          data: { request_options: REQUEST },
          meta: { session_token: "st" },
        });
      }),
    );
    render(withQuery(<LoginPage />));
    fireEvent.click(
      await screen.findByRole("button", { name: "Entrar con huella o cara" }),
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByLabelText("Contraseña")).toBeTruthy();
  });

  it("offers the passkey in the user field suggestions where the browser can", async () => {
    conditional = true;
    credentials.get.mockImplementation(() => new Promise(() => undefined));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/config")
          ? json(CONFIG)
          : json({
              data: { request_options: REQUEST },
              meta: { session_token: "st" },
            }),
      ),
    );
    render(withQuery(<LoginPage />));
    await waitFor(() => expect(credentials.get).toHaveBeenCalled());
    expect(credentials.get.mock.calls[0][0].mediation).toBe("conditional");
    expect(
      screen.getByLabelText("Usuario o email").getAttribute("autocomplete"),
    ).toBe("username webauthn");
  });
});

describe("offer after signing in", () => {
  it("opens once, and «Ahora no» keeps it quiet", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(CONFIG)),
    );
    const { unmount } = render(withQuery(<PasskeyOffer />));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/Windows Hello/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    render(withQuery(<PasskeyOffer />));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("«No volver a preguntar» turns it off for good", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(CONFIG)),
    );
    render(withQuery(<PasskeyOffer />));
    fireEvent.click(
      await screen.findByRole("button", { name: "No volver a preguntar" }),
    );
    expect(localStorage.getItem("gt.passkeyOffer")).toBe("never");
  });

  it("is not shown where the server keeps passkeys closed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>404</html>", { status: 404 })),
    );
    render(withQuery(<PasskeyOffer />));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("on an iPhone waits until the Home Screen guide is done", async () => {
    setUa(IPHONE, 5);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(CONFIG)),
    );
    const { unmount } = render(withQuery(<PasskeyOffer />));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    });
    render(withQuery(<PasskeyOffer />));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/Face ID/)).toBeTruthy();
  });

  it("creates the passkey from the window", async () => {
    localStorage.setItem("gt.refresh", "ref");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("tokens/refresh"))
          return json({ meta: { access_token: "acc", refresh_token: "ref2" } });
        if (url.endsWith("/config")) return json(CONFIG);
        if (init?.method === "POST")
          return json({ status: 200, data: { id: 3 } });
        return json({ status: 200, data: { creation_options: CREATION } });
      }),
    );
    render(withQuery(<PasskeyOffer />));
    fireEvent.click(
      await screen.findByRole("button", { name: "Crear passkey" }),
    );
    expect(await screen.findByText(/Listo/)).toBeTruthy();
    expect(hasPasskeyHere()).toBe(true);
  });
});

describe("Home Screen guide on the iPhone", () => {
  it("shows the steps at once, and Ajustes keeps them after «Ahora no»", () => {
    setUa(IPHONE, 5);
    render(<InstallHint />);
    expect(
      screen.getAllByText("Añadir a pantalla de inicio").length,
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    const { container } = render(<InstallCard />);
    expect(container.textContent).toMatch(/Añadir a la pantalla de inicio/);
  });

  it("Ajustes has no guide on a computer or once installed", () => {
    const { container } = render(<InstallCard />);
    expect(container.textContent).toBe("");
    setUa(IPHONE, 5);
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    });
    const again = render(<InstallCard />);
    expect(again.container.textContent).toBe("");
  });
});
