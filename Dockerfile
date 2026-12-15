FROM node:22-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN if [ -f web/package.json ]; then \
      pnpm --dir web --ignore-workspace install --frozen-lockfile && pnpm --dir web --ignore-workspace build; \
    fi
ENV HOST=0.0.0.0 PORT=3000
CMD ["pnpm", "start"]
