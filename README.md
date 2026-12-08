# 交通事故责任辅助研判平台

录入事故要素后，本地文本分类模型匹配适用法规与参考案例，低置信度交由交警复核研判。

界面使用 Vue 3 + Vite + TypeScript，服务使用 FastAPI（Python）。
两边各自独立启动，前端 dev server 已关掉自动打开页面，启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/data/modules.ts              18个业务模块配置
│   ├── src/api/              统一请求封装
│   └── vite.config.ts        dev server 配置（open: false）
├── backend/                  FastAPI（Python） 后端
│   ├── app/routers/resource.py  通用查询/导出/登记/动作接口
│   ├── app/services/<key>.py    每个模块独立领域逻辑
│   ├── app/services/base.py     共享服务骨架
│   └── app/store.py          内存数据仓库与示例数据
├── .gitignore
└── docker-compose.yml
```

## 启动

### 后端

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
./run.sh
```

健康检查：`curl http://127.0.0.1:8000/api/health`

### 前端

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，
需要自己访问。`/api` 由 vite 代理到后端 `http://127.0.0.1:8000`。

## 版本化发布与交接

生产发布不再覆盖同一目录，而是按构建版本并存，由 `deploy/` 下的脚本和服务完成：

```bash
deploy/build-release.sh build-a      # 构建到 frontend/dist/releases/build-a，资源前缀 /releases/build-a/
node deploy/publish.mjs build-a      # 校验完整性后原子切换 current 指针
node deploy/server.mjs               # 127.0.0.1:5173 静态服务 + /api 反向代理
```

- 导航地址（`/`、`/accident`、`/lawlib`、`/desk/` 等）一律沿用现有链接，由发布服务返回
  当前发布版本的 `index.html`；`?v=<版本>` 可指定版本，只有完整无缺的版本才会按指定提供，
  否则整版回落到当前版本——一个页面只运行同一版本的代码，不同版本的代码不可混用。
- `/releases/<版本>/*` 为不可变静态资源；缺失一律 404，绝不用其他版本的文件顶替。
- 登记草稿随输入保存在浏览器本地（含请求标识与提交状态）。提交后回包丢失时，
  从「恢复办理」入口按案件编号核对实际记录并出具登记回执；恢复面板是每个版本独立的
  按需资源，旧版本资源被清理时旧标签会带着草稿整页交接到当前版本继续办理。
- 登记接口按请求标识（`Idempotency-Key` / `requestId`）幂等，事故登记再按案件编号
  做自然键去重：同一案件编号永远只查到一条记录，回执指向该实际记录。
- 恢复台账：`POST/GET /api/ops/recovery-log` 记录旧页恢复时使用的资源版本与实际请求。

### 验收

```bash
cd acceptance && npm i && node run.mjs   # 真实 Chromium 1280×720，两轮验收
```

轮次 1 保留构建 A 全部资源（旧标签在完整旧版本中续办）；轮次 2 在 B 生效后移除一份
旧标签续办所需的 A 资源（旧标签带草稿和已发送提交状态在新版本恢复）。两轮都让登记
请求实际保存后丢失回包再走恢复入口，报告写入 `acceptance/reports/`。

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 事故登记 | `accident` | 事故案件 | 案件编号、发生时间、发生地点 |
| 车辆信息 | `vehicle` | 涉事车辆 | 案件编号、车牌号、车辆类型 |
| 当事人信息 | `party` | 当事人 | 案件编号、姓名、证件号 |
| 证据管理 | `evidence` | 证据材料 | 案件编号、证据类型、文件路径 |
| 法规库 | `lawlib` | 法规条目 | 法规名称、条款编号、条款内容 |
| 案例库 | `caselib` | 参考案例 | 案例编号、案例名称、事故类型 |
| 法规匹配 | `match` | 匹配结果 | 案件编号、匹配法规、匹配置信度 |
| 责任预测 | `liability` | 责任分析 | 案件编号、预测责任方、责任比例 |
| 相似案例 | `similar` | 相似检索 | 案件编号、相似案例编号、相似度 |
| 人工研判 | `review` | 研判记录 | 案件编号、研判人、研判意见 |
| 研判分派 | `assign` | 分派单 | 任务编号、案件编号、指派原因 |
| 纠错反馈 | `correct` | 反馈记录 | 案件编号、原预测、人工修正 |
| 模型训练 | `train` | 训练记录 | 训练编号、训练样本、训练日期 |
| 标签体系 | `schema` | 分类标签 | 标签名称、标签类别、定义说明 |
| 线索链 | `clue` | 线索记录 | 案件编号、线索编号、线索内容 |
| 处罚计算 | `penalty` | 处罚建议 | 案件编号、违法条款、建议处罚 |
| 笔录记录 | `record` | 询问笔录 | 案件编号、被询问人、询问时间 |
| 现场图 | `scene` | 现场图 | 案件编号、绘图日期、绘图人 |
| 调解记录 | `settle` | 调解记录 | 案件编号、调解日期、参与方 |
| 统计报表 | `stats` | 统计数据 | 统计日期、指标名称、指标值 |

## 约定

- 全部模块共享`frontend/src/views/WorkbenchView.vue|tsx`和一套资源路由。
- 各模块的校验和状态流转位于对应的服务文件中。
- 列表接口统一返回 `{ items, total, page, size }`，动作接口统一返回 `{ ok, message }`。
- 状态流转只允许在 `app/services` 里改，路由层不做业务判断。

## 工作台使用

分类器在本机用带标签的反馈样本构建 TF-IDF 向量，按余弦相似度寻找邻近样本。样本不足或类别分数接近时转人工复核，复核记录会进入后续预测。无需模型密钥。
