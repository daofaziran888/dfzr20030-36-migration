<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">交通事故责任辅助研判平台</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">录入事故要素后，本地文本分类模型匹配适用法规与参考案例，低置信度交由交警复核研判。（交接流程 B 版）</span>
        <span class="build-badge" data-testid="build-version">构建 {{ BUILD_VERSION }}</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { BUILD_VERSION } from '@/build'

const navItems = [{ label: "运营概览", path: "/" }, { label: "事故登记", path: "/accident" }, { label: "车辆信息", path: "/vehicle" }, { label: "当事人信息", path: "/party" }, { label: "证据管理", path: "/evidence" }, { label: "法规库", path: "/lawlib" }, { label: "案例库", path: "/caselib" }, { label: "法规匹配", path: "/match" }, { label: "责任预测", path: "/liability" }, { label: "相似案例", path: "/similar" }, { label: "人工研判", path: "/review" }, { label: "研判分派", path: "/assign" }, { label: "纠错反馈", path: "/correct" }, { label: "模型训练", path: "/train" }, { label: "标签体系", path: "/schema" }, { label: "线索链", path: "/clue" }, { label: "处罚计算", path: "/penalty" }, { label: "笔录记录", path: "/record" }, { label: "现场图", path: "/scene" }, { label: "调解记录", path: "/settle" }, { label: "统计报表", path: "/stats" }]
</script>
