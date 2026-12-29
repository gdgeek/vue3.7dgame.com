/**
 * Unit tests for src/utils/logger.ts
 * Tests Logger class methods under both dev and non-dev (test) mode.
 *
 * NOTE: In Vitest, import.meta.env.MODE === "test", so isDev is false.
 * That means log/warn/info/debug are silenced; only error is always active.
 * Dev-mode branches are tested by stubbing import.meta.env.MODE = "development".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("createLogger / Logger", () => {
  let consoleSpy: {
    log: ReturnType<typeof vi.spyOn>;
    warn: ReturnType<typeof vi.spyOn>;
    error: ReturnType<typeof vi.spyOn>;
    info: ReturnType<typeof vi.spyOn>;
    debug: ReturnType<typeof vi.spyOn>;
  };

  beforeEach(() => {
    consoleSpy = {
      log: vi.spyOn(console, "log").mockImplementation(() => undefined),
      warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
      error: vi.spyOn(console, "error").mockImplementation(() => undefined),
      info: vi.spyOn(console, "info").mockImplementation(() => undefined),
      debug: vi.spyOn(console, "debug").mockImplementation(() => undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // -----------------------------------------------------------------------
  // error() — always active regardless of MODE
  // -----------------------------------------------------------------------
  describe("error()", () => {
    it("always calls console.error (even in non-dev mode)", async () => {
      const { logger } = await import("@/utils/logger");
      logger.error("boom");
      expect(consoleSpy.error).toHaveBeenCalledTimes(1);
    });

    it("passes arguments to console.error", async () => {
      const { logger } = await import("@/utils/logger");
      logger.error("a", "b", 42);
      expect(consoleSpy.error).toHaveBeenCalledWith("", "a", "b", 42);
    });

    it("prefixed logger includes prefix in error output", async () => {
      const { createLogger } = await import("@/utils/logger");
      const prefixed = createLogger("SCENE");
      prefixed.error("oops");
      expect(consoleSpy.error).toHaveBeenCalledWith("[SCENE]", "oops");
    });

    it("reports HTTP errors and responses without logging request data or modifying the error", async () => {
      const { logger } = await import("@/utils/logger");
      const config = {
        headers: { Authorization: "Bearer private" },
        data: "payload",
      };
      const response = {
        status: 503,
        headers: {},
        config,
        data: "private response",
      };
      const error = { isAxiosError: true, config, response };
      logger.error("Failed", error, response);
      expect(consoleSpy.error).toHaveBeenCalledWith(
        "",
        "Failed",
        { type: "AxiosError", status: 503 },
        { type: "AxiosResponse", status: 503 }
      );
      expect(error.config.headers.Authorization).toBe("Bearer private");
    });
  });

  // -----------------------------------------------------------------------
  // log / warn / info / debug — silenced in test mode (isDev = false)
  // -----------------------------------------------------------------------
  describe("log() in test mode", () => {
    it("does NOT call console.log when MODE !== development", async () => {
      const { logger } = await import("@/utils/logger");
      logger.log("hello");
      expect(consoleSpy.log).not.toHaveBeenCalled();
    });
  });

  describe("warn() in test mode", () => {
    it("does NOT call console.warn when MODE !== development", async () => {
      const { logger } = await import("@/utils/logger");
      logger.warn("caution");
      expect(consoleSpy.warn).not.toHaveBeenCalled();
    });
  });

  describe("info() in test mode", () => {
    it("does NOT call console.info when MODE !== development", async () => {
      const { logger } = await import("@/utils/logger");
      logger.info("fyi");
      expect(consoleSpy.info).not.toHaveBeenCalled();
    });
  });

  describe("debug() in test mode", () => {
    it("does NOT call console.debug when MODE !== development", async () => {
      const { logger } = await import("@/utils/logger");
      logger.debug("trace");
      expect(consoleSpy.debug).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // createLogger — prefix behaviour
  // -----------------------------------------------------------------------
  describe("createLogger(prefix)", () => {
    it("returns a Logger instance (has .error, .log, .warn, .info, .debug)", async () => {
      const { createLogger } = await import("@/utils/logger");
      const l = createLogger("TEST");
      expect(typeof l.error).toBe("function");
      expect(typeof l.log).toBe("function");
      expect(typeof l.warn).toBe("function");
      expect(typeof l.info).toBe("function");
      expect(typeof l.debug).toBe("function");
    });

    it("different instances are independent", async () => {
      const { createLogger } = await import("@/utils/logger");
      const l1 = createLogger("A");
      const l2 = createLogger("B");
      l1.error("from A");
      l2.error("from B");
      expect(consoleSpy.error).toHaveBeenCalledWith("[A]", "from A");
      expect(consoleSpy.error).toHaveBeenCalledWith("[B]", "from B");
    });

    it("empty-prefix logger uses empty string as prefix", async () => {
      const { createLogger } = await import("@/utils/logger");
      const l = createLogger("");
      l.error("msg");
      // empty prefix → first arg is ""
      expect(consoleSpy.error).toHaveBeenCalledWith("", "msg");
    });

    it("logger (default export) has empty prefix", async () => {
      const { logger } = await import("@/utils/logger");
      logger.error("test");
      expect(consoleSpy.error).toHaveBeenCalledWith("", "test");
    });
  });

  // -----------------------------------------------------------------------
  // Multiple arguments
  // -----------------------------------------------------------------------
  describe("variadic arguments", () => {
    it("error() forwards multiple args", async () => {
      const { logger } = await import("@/utils/logger");
      logger.error(1, 2, 3);
      expect(consoleSpy.error).toHaveBeenCalledWith("", 1, 2, 3);
    });

    it("error() with objects", async () => {
      const { logger } = await import("@/utils/logger");
      const obj = { key: "value" };
      logger.error("context", obj);
      expect(consoleSpy.error).toHaveBeenCalledWith("", "context", obj);
    });
  });

  // -----------------------------------------------------------------------
  // createLogger — returns an object with all required methods
  // -----------------------------------------------------------------------
  describe("createLogger — returns full interface", () => {
    it("returns an object with log, warn, error, info, debug methods", async () => {
      const { createLogger } = await import("@/utils/logger");
      const l = createLogger("TEST");
      expect(typeof l.log).toBe("function");
      expect(typeof l.warn).toBe("function");
      expect(typeof l.error).toBe("function");
      expect(typeof l.info).toBe("function");
      expect(typeof l.debug).toBe("function");
    });
  });

  // -----------------------------------------------------------------------
  // Multiple error calls are independently tracked
  // -----------------------------------------------------------------------
  describe("multiple error calls", () => {
    it("each error() call increments call count", async () => {
      const { logger } = await import("@/utils/logger");
      logger.error("first");
      logger.error("second");
      expect(consoleSpy.error).toHaveBeenCalledTimes(2);
    });
  });

  // -----------------------------------------------------------------------
  // Robustness — no-arg calls
  // -----------------------------------------------------------------------
  describe("calling logger methods with no arguments", () => {
    it("error() with no arguments does not throw", async () => {
      const { logger } = await import("@/utils/logger");
      expect(() => logger.error()).not.toThrow();
    });

    it("log() with no arguments does not throw", async () => {
      const { logger } = await import("@/utils/logger");
      expect(() => logger.log()).not.toThrow();
    });
  });

  describe("createLogger returns non-null object", () => {
    it("returns an object (not null)", async () => {
      const { createLogger } = await import("@/utils/logger");
      const l = createLogger("X");
      expect(l).not.toBeNull();
      expect(typeof l).toBe("object");
    });
  });
});

// ---------------------------------------------------------------------------
// Dev-mode branches — stub MODE = "development" so isDev === true
// These tests cover lines 17, 23, 33, 39 (the console.* calls inside if(isDev))
// ---------------------------------------------------------------------------
describe("Logger in development mode (isDev = true)", () => {
  let consoleSpy: {
    log: ReturnType<typeof vi.spyOn>;
    warn: ReturnType<typeof vi.spyOn>;
    info: ReturnType<typeof vi.spyOn>;
    debug: ReturnType<typeof vi.spyOn>;
  };

  beforeEach(() => {
    vi.stubEnv("MODE", "development");
    vi.resetModules();
    consoleSpy = {
      log: vi.spyOn(console, "log").mockImplementation(() => undefined),
      warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
      info: vi.spyOn(console, "info").mockImplementation(() => undefined),
      debug: vi.spyOn(console, "debug").mockImplementation(() => undefined),
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("log() calls console.log in dev mode", async () => {
    const { logger } = await import("@/utils/logger");
    logger.log("hello dev");
    expect(consoleSpy.log).toHaveBeenCalledWith("", "hello dev");
  });

  it("warn() calls console.warn in dev mode", async () => {
    const { logger } = await import("@/utils/logger");
    logger.warn("watch out");
    expect(consoleSpy.warn).toHaveBeenCalledWith("", "watch out");
  });

  it("keeps request headers out of development logs on transport failures", async () => {
    const { createLogger } = await import("@/utils/logger");
    createLogger("API").warn({
      isAxiosError: true,
      config: { headers: { Authorization: "Bearer private" } },
    });
    expect(consoleSpy.warn).toHaveBeenCalledWith("[API]", {
      type: "AxiosError",
    });
  });

  it("info() calls console.info in dev mode", async () => {
    const { logger } = await import("@/utils/logger");
    logger.info("fyi dev");
    expect(consoleSpy.info).toHaveBeenCalledWith("", "fyi dev");
  });

  it("debug() calls console.debug in dev mode", async () => {
    const { logger } = await import("@/utils/logger");
    logger.debug("trace dev");
    expect(consoleSpy.debug).toHaveBeenCalledWith("", "trace dev");
  });

  it("prefixed logger uses [prefix] in log() in dev mode", async () => {
    const { createLogger } = await import("@/utils/logger");
    const devLogger = createLogger("SCENE");
    devLogger.log("scene msg");
    expect(consoleSpy.log).toHaveBeenCalledWith("[SCENE]", "scene msg");
  });

  it("prefixed logger uses [prefix] in warn() in dev mode", async () => {
    const { createLogger } = await import("@/utils/logger");
    const devLogger = createLogger("AUTH");
    devLogger.warn("warn msg");
    expect(consoleSpy.warn).toHaveBeenCalledWith("[AUTH]", "warn msg");
  });

  it("prefixed logger uses [prefix] in info() in dev mode", async () => {
    const { createLogger } = await import("@/utils/logger");
    const devLogger = createLogger("API");
    devLogger.info("info msg");
    expect(consoleSpy.info).toHaveBeenCalledWith("[API]", "info msg");
  });

  it("prefixed logger uses [prefix] in debug() in dev mode", async () => {
    const { createLogger } = await import("@/utils/logger");
    const devLogger = createLogger("DB");
    devLogger.debug("debug msg");
    expect(consoleSpy.debug).toHaveBeenCalledWith("[DB]", "debug msg");
  });

  it("empty-prefix logger uses empty string in log()", async () => {
    const { createLogger } = await import("@/utils/logger");
    const l = createLogger("");
    l.log("no prefix");
    expect(consoleSpy.log).toHaveBeenCalledWith("", "no prefix");
  });

  it("log() forwards multiple arguments in dev mode", async () => {
    const { logger } = await import("@/utils/logger");
    logger.log("a", "b", 42);
    expect(consoleSpy.log).toHaveBeenCalledWith("", "a", "b", 42);
  });
});
