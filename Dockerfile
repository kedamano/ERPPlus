# 多阶段构建：前端构建 + 后端生产镜像（单容器跑全栈）
#
# 用法：
#   docker build -t erpplus:latest .
#   docker run -d -p 3001:3001 --env-file .env \
#     -v erpplus-data:/app/server/data \
#     -v erpplus-uploads:/app/server/uploads \
#     -v erpplus-logs:/app/server/logs \
#     erpplus:latest
#
# 注意：better-sqlite3 为原生模块，使用 glibc 基础镜像以获得预编译二进制；
#       若 npm ci 仍需源码编译，镜像内已带 python3/make/g++ 兜底。

# ===== 阶段 1：前端构建 =====
FROM node:20-slim AS frontend-builder
WORKDIR /build
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ===== 阶段 2：生产镜像 =====
FROM node:20-slim
LABEL org.opencontainers.image.title="ERPPlus"
LABEL org.opencontainers.image.description="ERPPlus 企业管理系统（单体后端 + 内置前端静态托管）"

# 源码编译兜底工具链（better-sqlite3 无匹配预编译包时使用）
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# 非 root 运行
RUN groupadd -r erp && useradd -r -g erp erp

WORKDIR /app

# 后端依赖（含原生模块编译）
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

# 后端源码 + 授权内核（单体依赖 services/shared）
COPY server/ ./server/
COPY services/shared/ ./services/shared/

# 前端构建产物（生产模式由 Express 托管）
COPY --from=frontend-builder /build/dist ./client/dist

RUN mkdir -p /app/server/data /app/server/uploads /app/server/logs \
    && chown -R erp:erp /app

USER erp

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

# 健康检查（node 20 内置 fetch，不依赖 curl/wget）
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
