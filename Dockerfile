# 使用 Node.js 18 轻量镜像
FROM node:18-alpine

# 设置工作目录
WORKDIR /app

# 复制源代码
COPY server.js package.json ./

# 暴露端口（Zeabur 会自动设置 PORT 环境变量）
EXPOSE 3000

# 启动应用
CMD ["node", "server.js"]
