import { isConfiguratorDebugEnabled } from "../config/env.server.js";

export const configuratorDebug = (...args) => {
  if (isConfiguratorDebugEnabled()) {
    console.info(...args);
  }
};

export const configuratorWarn = (...args) => {
  console.warn(...args);
};

export const configuratorError = (...args) => {
  console.error(...args);
};
