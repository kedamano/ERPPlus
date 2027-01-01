const path = require('path')

/**
 * 解析共享包依赖。
 * 单体后端只安装 server/node_modules 时，回退到 server 依赖目录，
 * 避免共享模块在 CI / Docker 中找不到 jsonwebtoken 等依赖。
 */
function requireSharedDep(name) {
  try {
    return require(name)
  } catch (err) {
    if (!err || err.code !== 'MODULE_NOT_FOUND') throw err
    const serverNodeModules = path.resolve(__dirname, '../../../../server/node_modules')
    return require(require.resolve(name, { paths: [serverNodeModules] }))
  }
}

module.exports = { requireSharedDep }
