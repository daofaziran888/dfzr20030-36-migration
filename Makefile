.PHONY: install backend frontend release serve acceptance

install:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
	cd frontend && npm ci

backend:
	cd backend && ./run.sh

frontend:
	cd frontend && npm run dev

# 版本化发布：make release V=build-a 构建并发布一个版本
release:
	deploy/build-release.sh $(V)
	node deploy/publish.mjs $(V)

# 发布静态服务（127.0.0.1:5173）+ /api 代理
serve:
	node deploy/server.mjs

# 两轮版本交接验收（真实浏览器 1280×720）
acceptance:
	cd acceptance && node run.mjs
