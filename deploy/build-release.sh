#!/usr/bin/env bash
# 构建一个带版本标识的发布产物：dist/releases/<版本>/，资源前缀 /releases/<版本>/。
set -euo pipefail
version="${1:?用法: build-release.sh <版本>}"
cd "$(dirname "$0")/../frontend"
BUILD_VERSION="$version" npx vite build
echo "已构建 releases/$version"
