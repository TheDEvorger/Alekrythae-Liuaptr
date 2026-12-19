export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

const debugEnabled = (): boolean => {
  try {
    return globalThis.localStorage?.getItem('derslink:debug') === '1';
  } catch {
    return false;
  }
};

/** Scoped console logger; enable verbose output with localStorage['derslink:debug'] = '1'. */
export function createLogger(scope: string): Logger {
  const tag = `[${scope}]`;
  return {
    debug: (...a) => {
      if (debugEnabled()) console.info(tag, ...a);
    },
    info: (...a) => console.info(tag, ...a),
    warn: (...a) => console.warn(tag, ...a),
    error: (...a) => console.error(tag, ...a),
  };
}

export const nullLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
