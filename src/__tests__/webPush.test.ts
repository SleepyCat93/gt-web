const native = vi.hoisted(() => ({ value: false }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.value },
}));
const apiMock = vi.hoisted(() => vi.fn());
vi.mock("../api/client", () => ({
  api: apiMock,
  ApiError: class ApiError extends Error {
    constructor(readonly status: number) {
      super(String(status));
    }
  },
}));

import {
  disableWebPush,
  enableWebPush,
  keyBytes,
  webPushState,
  webPushSupported,
} from "../api/webPush";

const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

let current: {
  endpoint: string;
  toJSON: () => unknown;
  unsubscribe: () => Promise<boolean>;
} | null;
const subscribe = vi.fn();
const permission = { value: "default" as NotificationPermission };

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
  apiMock.mockReset();
  subscribe.mockReset();
  current = null;
  permission.value = "default";
  setUa(ANDROID);
  Object.defineProperty(navigator, "standalone", {
    value: undefined,
    configurable: true,
  });
  const pushManager = {
    getSubscription: async () => current,
    subscribe,
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: { getRegistration: async () => ({ pushManager }) },
    configurable: true,
  });
  Object.defineProperty(window, "PushManager", {
    value: function PushManager() {},
    configurable: true,
  });
  Object.defineProperty(window, "Notification", {
    value: {
      get permission() {
        return permission.value;
      },
      requestPermission: vi.fn(async () => permission.value),
    },
    configurable: true,
  });
});

describe("keyBytes", () => {
  it("decodes base64url without padding", () => {
    expect(Array.from(keyBytes("AQID_-8"))).toEqual([1, 2, 3, 255, 239]);
  });
});

describe("webPushState", () => {
  it("is never offered inside the Android app", async () => {
    native.value = true;
    expect(webPushSupported()).toBe(false);
    expect(await webPushState()).toBe("unsupported");
  });

  it("asks iPhone users to install the app first", async () => {
    setUa(IPHONE, 5);
    expect(await webPushState()).toBe("install");
  });

  it("reports off, on and denied", async () => {
    expect(await webPushState()).toBe("off");
    current = {
      endpoint: "https://push.example/1",
      toJSON: () => ({}),
      unsubscribe: async () => true,
    };
    expect(await webPushState()).toBe("on");
    permission.value = "denied";
    expect(await webPushState()).toBe("denied");
  });
});

describe("enableWebPush", () => {
  it("subscribes with the server key and sends only the subscription", async () => {
    apiMock
      .mockResolvedValueOnce({ public_key: "AQID" })
      .mockResolvedValueOnce({});
    permission.value = "granted";
    subscribe.mockResolvedValue({
      endpoint: "https://push.example/1",
      toJSON: () => ({
        endpoint: "https://push.example/1",
        keys: { p256dh: "pk", auth: "au" },
      }),
    });
    expect(await enableWebPush()).toBe("on");
    expect(subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    const [path, init, own] = apiMock.mock.calls[1];
    expect(path).toBe("/api/v2/push-subscription/");
    expect(own).toBe(true);
    expect(JSON.parse(init.body)).toEqual({
      endpoint: "https://push.example/1",
      p256dh: "pk",
      auth: "au",
    });
  });

  it("does nothing when the server has no Web Push", async () => {
    const { ApiError } = await import("../api/client");
    apiMock.mockRejectedValueOnce(new ApiError(404, "", null));
    expect(await enableWebPush()).toBe("unsupported");
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("stays off when the person says no", async () => {
    apiMock.mockResolvedValueOnce({ public_key: "AQID" });
    permission.value = "denied";
    expect(await enableWebPush()).toBe("denied");
    expect(subscribe).not.toHaveBeenCalled();
  });
});

describe("disableWebPush", () => {
  it("removes it on the server and in the browser", async () => {
    const unsubscribe = vi.fn(async () => true);
    current = {
      endpoint: "https://push.example/1",
      toJSON: () => ({}),
      unsubscribe,
    };
    apiMock.mockResolvedValue(undefined);
    expect(await disableWebPush()).toBe("off");
    expect(apiMock.mock.calls[0][1].method).toBe("DELETE");
    expect(unsubscribe).toHaveBeenCalled();
  });
});
