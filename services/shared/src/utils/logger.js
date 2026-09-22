/**
 * 轻量级结构化日志 — 纯 Node.js 实现
 * 输出 JSON 格式便于日志收集，输出纯文本到控制台
 */

const LOG_LEVELS = { error: 0, warn: 1, info: 2, debug: 3 }
const CURRENT_LEVEL = LOG_LEVELS[process.env.LOG_LEVEL || 'info'] ?? 2

function format(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    service: process.env.SERVICE_NAME || 'unknown',
    ...meta,
  }
  return entry
}

function shouldLog(level) {
  return LOG_LEVELS[level] <= CURRENT_LEVEL
}

const logger = {
  info(message, meta) {
    if (shouldLog('info')) {
      console.log(JSON.stringify(format('info', message, meta)))
    }
  },
  warn(message, meta) {
    if (shouldLog('warn')) {
      console.warn(JSON.stringify(format('warn', message, meta)))
    }
  },
  error(message, meta) {
    if (shouldLog('error')) {
      console.error(JSON.stringify(format('error', message, meta)))
    }
  },
  debug(message, meta) {
    if (shouldLog('debug')) {
      console.log(JSON.stringify(format('debug', message, meta)))
    }
  },
}

module.exports = { logger }
