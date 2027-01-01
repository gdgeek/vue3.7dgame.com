/**
 * 统一日志工具
 * 生产环境只保留错误日志
 */

const isDev = import.meta.env.MODE === "development";

// 业务层经常原样转交 HTTP 错误。不要把请求、响应或其凭据传给控制台。
function logValue(value: unknown) {
  if (!value || typeof value !== "object") return value;
  const item = value as {
    isAxiosError?: boolean;
    response?: { status?: number };
    status?: number;
  };
  if (item.isAxiosError) {
    const status = item.response?.status;
    return typeof status === "number"
      ? { type: "AxiosError", status }
      : { type: "AxiosError" };
  }
  if (
    "config" in value &&
    "headers" in value &&
    typeof item.status === "number"
  )
    return { type: "AxiosResponse", status: item.status };
  return value;
}

class Logger {
  private readonly prefix: string;

  constructor(prefix = "") {
    this.prefix = prefix ? `[${prefix}]` : "";
  }

  private write(
    level: "log" | "warn" | "error" | "info" | "debug",
    args: unknown[]
  ) {
    if (isDev || level === "error") {
      console[level](this.prefix, ...args.map(logValue));
    }
  }

  log(...args: unknown[]) {
    this.write("log", args);
  }

  warn(...args: unknown[]) {
    this.write("warn", args);
  }

  error(...args: unknown[]) {
    this.write("error", args);
  }

  info(...args: unknown[]) {
    this.write("info", args);
  }

  debug(...args: unknown[]) {
    this.write("debug", args);
  }
}

// 创建默认实例
export const logger = new Logger();

// 创建带前缀的 logger
export const createLogger = (prefix: string) => new Logger(prefix);

export default logger;
