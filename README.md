# SCOTUS Archive · 个人美国联邦最高法院案例定时同步资料库

一个**纯静态、可离线直连、免翻墙检索与阅读**的美国联邦最高法院（Supreme Court of the United States）个人判例资料库系统。

通过 Python 定时增量抓取官方公开数据与 PDF 判决文书，借助 Vite + React + Tailwind CSS + Fuse.js 打包成完全自包含的静态站点（`dist/`），可直接托管于国内轻量应用服务器（Nginx）、阿里云 OSS 或腾讯云 COS。

---

## 核心特性

- **100% 公开免费数据源 & 实测 DOM/API 解析**
  - **美国最高法院官网 (`supremecourt.gov`)**：自动发现并抓取当前及最近 2 个开庭期（October Term）的 **Slip Opinions**（最新判决书及官方一句话判决要旨）、**Granted & Noted Cases List**（已受理案件清单 PDF 解析）、**Orders of the Court**（例行命令清单 Order List 与特别命令 Miscellaneous Orders）。
  - **Oyez 公开 API (`api.oyez.org`)**：按开庭期与案号补充案情事实（Facts）、争议焦点（Question）、裁判结论（Conclusion）、受理/辩论/宣判时间轴、原审法院与大法官投票阵营分布。
  - **官方判决书 Syllabus 投票自动兜底**：当最新宣判案件尚未在 Oyez 录入结构化 `decisions` 投票数组时，脚本自动解析已缓存官方 PDF 判决书首页 Syllabus 中的大法官联署/异议原文，精准还原投票比与阵营分布。
  - **（可选）CourtListener API v4 扩展脚本**：支持按关键词或案号补抓历史经典判例并合并入库；未配置 Token 时优雅降级，不影响主流程。
- **全本地 PDF 归档（无需外网直连）**
  - 官方判决书 PDF、近期命令 PDF、各庭期 Granted & Noted List PDF 全部增量缓存至 `public/pdfs/`，打包时自动随静态站点进入 `dist/pdfs/`。
  - 前端零外部字体/CDN 依赖（不使用 Google Fonts 或外网头像图床），国内环境秒开、无代理可内嵌预览与下载 PDF。
- **前端本地全文检索与长文阅读体验**
  - 基于 **Fuse.js** 的前端毫秒级模糊与全文检索（支持案名、中文译名、案号 Docket、引用号 Citation、大法官、宪法条款与案情关键词）。
  - 支持按开庭期（Term）、案件状态（已宣判/审理中/已驳回）、主笔大法官、本地 PDF 缓存状态、是否含中文摘要多维组合筛选。
  - 学术资料库风格详情页：展示中英对照摘要（可选）、可视化 9 位大法官投票比例条与多数/异议阵营卡片、案情/争议焦点/裁判结论、内置 PDF 预览器与本地下载按钮。
  - 使用 Hash 路由（`#/case/<id>`），兼容纯静态对象存储（OSS / COS）且无需额外 SPA 重写规则。

---

## 目录结构

```text
scotus-archive/
├── .github/workflows/
│   └── sync.yml                 # 每天两次（北京时间 00:30 & 14:00）定时增量同步 + 自动构建产物
├── data/
│   ├── cases.json               # 结构化案件主数据库（已宣判 + 审理中）
│   ├── updates.json             # 按时间倒序的判决书、命令与调卷令动态时间线
│   └── sync_state.json          # 最近一次同步状态、统计与变更标记
├── public/pdfs/
│   ├── opinions/                # 本地缓存的官方 Slip Opinion 判决书 PDF
│   ├── orders/                  # 本地缓存的近期 Order List / Misc Order PDF
│   └── granted_noted/           # 本地缓存的各庭期 Granted & Noted 清单 PDF
├── scripts/
│   ├── requirements.txt         # Python 依赖（requests, beautifulsoup4, pypdf）
│   ├── sync_scotus.py           # 核心增量同步与 PDF 缓存脚本
│   ├── summarize_zh.py          # 可选：OpenAI 兼容接口中文法律摘要生成脚本
│   └── fetch_courtlistener.py   # 可选：CourtListener 历史案例按关键词/案号补抓脚本
├── src/                         # Vite + React + Tailwind CSS 纯静态前端源码
├── vite.config.js               # 相对路径 base: './'，自动挂载/打包 root data/*.json
├── .env.example                 # 可选环境变量示例
└── README.md
```

---

## 一、本地运行与手动触发同步

### 1. 环境准备

- **Python 3.10+**（建议 3.12）
- **Node.js 20+** 与 `npm`

```bash
# 1) 创建 Python 虚拟环境并安装抓取依赖
python -m venv .venv

# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r scripts/requirements.txt

# 2) 安装前端依赖
npm install
```

### 2. 手动运行数据同步

**小批量快速测试同步**（例如每个开庭期抓最近 6 个判决书 + 8 个待审受理案 + 15 条命令，约 20~30 秒）：

```bash
python scripts/sync_scotus.py --max-cases-per-term 6 --max-granted 8 --max-orders 15 --max-order-pdfs 12
```

**全量同步最近 3 个开庭期**（当前开庭期 + 最近 2 个开庭期的全部 Slip Opinions 与 PDF）：

```bash
python scripts/sync_scotus.py
```

**常用参数说明**：

| 参数 | 说明 |
| --- | --- |
| `--terms 26 25 24` | 指定抓取的开庭期两位数年份（默认自动发现官网最新 3 个开庭期） |
| `--max-cases N` | 全局限制最多同步的最新判决书数量（`0` 为不限制） |
| `--max-cases-per-term N` | 限制每个开庭期最多同步的判决书数量（便于多庭期小批量验证） |
| `--max-granted N` | 限制已受理清单（Granted & Noted）中同步的待审案件数 |
| `--max-orders N` | 同步的最高法院命令条目数（默认 `24`） |
| `--max-order-pdfs N` | 下载并本地缓存的近期命令 PDF 数量（默认 `12`） |
| `--delay 0.55` | 对同一域名的最小请求间隔秒数（默认 `0.55` 秒 + 随机抖动） |
| `--refresh-oyez` | 强制重新从 `api.oyez.org` 刷新已缓存案件的详情 |
| `--force-pdfs` | 强制重新下载已存在的 PDF 文件 |

> **增量同步机制**：再次运行 `sync_scotus.py` 时，已下载到本地的 PDF 和状态未变化的案件不会重复下载与重复请求 Oyez；脚本结束时会输出 `SYNC_CHANGED=true/false` 供自动化流程判断是否需要重新构建。

### 3. （可选）使用 CourtListener 补抓历史判例

```bash
# 如已申请免费的 CourtListener API Token（https://www.courtlistener.com/profile/tokens/），可写入 .env
# 未配置 COURTLISTENER_API_TOKEN 时程序会给出提示并安全退出，不影响主流程
python scripts/fetch_courtlistener.py --query "Chevron deference" --limit 5 --merge
python scripts/fetch_courtlistener.py --docket "22-451" --merge
```

### 4. 本地预览与静态打包

```bash
# 启动本地开发服务器（默认 http://localhost:5173）
npm run dev

# 打包纯静态发布产物到 dist/（包含 index.html、assets/、data/*.json 与 pdfs/）
npm run build

# 本地预览生产构建包
npm run preview
```

---

## 二、开启可选的中文 AI 摘要（`summarize_zh.py`）

系统默认**无需任何大模型 API 即可完整运行**。如需为新入库案件自动生成中英对照法学摘要（含中文译名、案情简介、核心宪法/法律争议、多数意见要点、法学意义简评），只需配置任意 **OpenAI 兼容接口**（如 OpenAI、DeepSeek、阿里云百炼 / 通义千问、硅基流动、月之暗面、OpenRouter 或本地 Ollama）：

### 本地配置

复制 `.env.example` 为 `.env` 并填写：

```ini
LLM_API_KEY=sk-xxxxxxxxxxxxxxxx
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
```

然后运行：

```bash
# 仅处理尚未生成中文摘要的新增或刚宣判案件，结果自动增量缓存在 data/cases.json 中
python scripts/summarize_zh.py --limit 20
```

### GitHub Actions 中开启新增案件自动中文精要（零人工干预）

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中添加以下配置，此后每次新宣判案件入库时，`scripts/summarize_zh.py` 会自动读取本地 PDF 的 Syllabus 与协同/异议意见原文节选并生成中文精要：

- **Repository secret**: `LLM_API_KEY`（例如 DeepSeek / 智谱 / 通义千问 / OpenAI 密钥）
- **Repository variable**（或 secret）: `LLM_BASE_URL`（例如 DeepSeek 填 `https://api.deepseek.com/v1`，智谱填 `https://open.bigmodel.cn/api/paas/v4`，OpenAI 填 `https://api.openai.com/v1`）
- **Repository variable**（可选）: `LLM_MODEL`（例如 `deepseek-chat` / `gpt-4o-mini`）

未配置时，GitHub Actions 中的 `summarize_zh.py` 步骤会自动静默跳过（退出码 `0`），不影响数据抓取与部署。

---

## 二之二、历史经典先例库（Landmark Cases）按案号 / 卷期手动收录

除每日自动追踪的近 3 个开庭期外，可通过 `scripts/import_landmark.py` 随时按案号或 U.S. Reports 卷期收录历史里程碑判例（自动从 Oyez 抓取结构化案情/投票、从最高法院官网或美国国会图书馆 `tile.loc.gov` 缓存官方 PDF，并自动重建跨案先例引用索引与 PDF 全文检索分片）：

```bash
# 方式 1：批量导入 data/landmark_list.json 清单中的经典先例
python scripts/import_landmark.py

# 方式 2：按 U.S. Reports 卷期收录单案（适合 1790–2013 历史判例）
python scripts/import_landmark.py --citation "347 U.S. 483" --note "布朗诉教育局案：推翻隔离但平等原则"

# 方式 3：按开庭期与案号收录单案（适合 OT 2017+ 近年判例）
python scripts/import_landmark.py --term 2023 --docket 22-451
```

收录的经典先例会被标记 `is_landmark: true`，每日定时同步（`sync_scotus.py`）会自动保留它们并在前端「经典先例库」与「先例援引反查」中自动关联。

---

## 三、GitHub Actions 定时自动同步

工作流文件位于 [`.github/workflows/sync.yml`](.github/workflows/sync.yml)：

- **定时触发**：每天自动运行两次（均基于增量去重，无更新时不重复构建）：
  - **北京时间 00:30**（`30 16 * * *` UTC）：紧跟美东时间上午 9:30–10:00 最高法院宣判与例行命令清单发布窗口（同时兼容夏令时与冬令时）；
  - **北京时间 14:00**（`0 6 * * *` UTC）：补充抓取美东下午/晚间签发的特别命令（Miscellaneous Orders）及 Oyez 新增的结构化案情与投票数据。
- **手动触发**：在 GitHub 仓库 **Actions → Daily SCOTUS Archive Sync & Build → Run workflow** 中可随时手动运行，支持指定 `max_cases_per_term`、`refresh_oyez` 和 `force_build`。
- **执行流程**：
  1. 增量运行 `scripts/sync_scotus.py`；
  2. 如配置了 LLM 密钥，自动运行 `scripts/summarize_zh.py` 补充中文摘要；
  3. 若检测到 `data/` 或 `public/pdfs/` 有新变更，自动构建纯静态站点 `dist/`，上传 `scotus-archive-dist` 产物包（含 `dist/` 与 `scotus-archive-dist.tar.gz`），并将更新后的数据与 PDF 自动提交回仓库。

---

## 四、部署到国内可直连环境（免翻墙方案）

执行 `npm run build` 后，`dist/` 目录即为**完全自包含的纯静态站点**（使用相对路径 `./`，所有 JSON 与 PDF 均位于 `dist/data/` 和 `dist/pdfs/` 下），零后端服务依赖，可按以下任一方式部署到国内环境：

### 方案一：国内轻量应用服务器 / 云主机 + Nginx（推荐）

1. 将本地或 GitHub Actions 构建好的 `dist/` 上传到服务器目录（如 `/var/www/scotus-archive/`）：
   ```bash
   rsync -avz --delete dist/ root@你的国内服务器IP:/var/www/scotus-archive/
   ```
   也可在 `.github/workflows/sync.yml` 底部取消注释 `rsync-deployments` 步骤，实现每天抓取完自动推送到国内服务器。

2. 配置 Nginx（如 `/etc/nginx/conf.d/scotus-archive.conf`）：
   ```nginx
   server {
       listen 80;
       server_name scotus.yourdomain.cn;  # 或直接用服务器 IP

       root /var/www/scotus-archive;
       index index.html;

       # 必须使用 SAMEORIGIN，确保前端页面内的 <iframe> 可以内嵌预览同域本地 PDF
       add_header X-Frame-Options "SAMEORIGIN" always;

       gzip on;
       gzip_types text/plain text/css application/json application/javascript;

       # JSON 数据短缓存，确保每天同步后及时看到最新判例
       location /data/ {
           add_header Cache-Control "public, max-age=300";
       }

       # 官方 PDF 属于不可变归档文件，启用长缓存节省国内带宽
       location /pdfs/ {
           types { application/pdf pdf; }
           add_header Cache-Control "public, max-age=2592000, immutable";
           add_header Content-Disposition "inline";
       }

       # 前端静态资源长缓存
       location /assets/ {
           add_header Cache-Control "public, max-age=31536000, immutable";
       }

       location / {
           try_files $uri $uri/ /index.html;
       }
   }
   ```
   重载 Nginx：`sudo nginx -t && sudo systemctl reload nginx`（建议配合 Certbot 开启 HTTPS）。

### 方案二：阿里云 OSS 静态网站托管

1. 在阿里云 OSS 控制台创建一个 Bucket（如华东/华北地域），权限设为**公共读**（或通过绑定自有域名 + CDN/HTTPS 访问）。
2. 在 Bucket 的**数据管理 → 静态页面**中开启静态网站托管，将**默认首页**设置为 `index.html`。
3. 使用阿里云官方 `ossutil` 同步 `dist/` 目录：
   ```bash
   ossutil sync dist/ oss://你的Bucket名称/ --delete --force
   ```
   > **关于 PDF 在线内嵌预览的提示**：阿里云 OSS 默认自带域名（`*.oss-cn-*.aliyuncs.com`）会强制对文档响应头添加 `Content-Disposition: attachment` 导致下载而非预览。**绑定自己的已备案自定义域名**后即可在页面内直接 `<iframe>` 预览本地 PDF，且流量成本更低。
4. 可直接在 `.github/workflows/sync.yml` 底部取消注释 `阿里云 OSS` 步骤并配置 `OSS_ENDPOINT`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`OSS_BUCKET`，实现全自动每日同步到国内 OSS。

### 方案三：腾讯云 COS 静态网站托管

1. 在腾讯云 COS 创建存储桶（公有读私有写），在**基础配置 → 静态网站**中开启静态网站，索引文档设为 `index.html`。
2. 绑定自定义域名（推荐开启 CDN + HTTPS），使 PDF 支持浏览器内嵌预览。
3. 使用腾讯云官方 `coscli` 同步产物：
   ```bash
   coscli sync dist/ cos://你的Bucket名称/ --delete
   ```

### 方案四：Cloudflare Pages（免费静态托管 + 自有域名免备案）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Direct Upload**，输入项目名（如 `scotus-archive`）。
2. 直接拖入 `dist/` 文件夹或上传压缩包 `scotus-archive-dist.zip`，点击 **Deploy site** 即可发布（单文件需 ≤ 25 MiB，当前全部判决书 PDF 均满足限制）。
3. **国内免翻墙访问关键步骤**：自带的 `*.pages.dev` 域名在国内常不稳定；在项目的 **Custom domains（自定义域名）** 中绑定一个自己的域名（无需国内备案），将域名 DNS 托管到 Cloudflare 即可大幅提升国内直连可用性。
4. 如需每日自动部署，可在 `.github/workflows/sync.yml` 底部取消注释 `Deploy dist/ to Cloudflare Pages` 步骤，并在 GitHub Secrets 配置 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`。

---

## 数据来源与合规说明

- 判例列表、命令清单及官方 PDF 均来自美国联邦最高法院公开政府网站（[supremecourt.gov](https://www.supremecourt.gov)），属于美国联邦政府公有领域（Public Domain）文献。
- 案件结构化案情、争议焦点与大法官投票数据补充自 [Oyez](https://www.oyez.org/) 公开公益接口（`api.oyez.org`）。
- 抓取脚本内置请求间隔限流、超时控制与增量去重，仅供个人学术研究与判例检索归档使用，请合理设置抓取频率。
