# UHF 库存管理系统 · UHF Inventory Management

<div align="center">

**基于 uni-app 的 UHF RFID 库存管理解决方案，专为东集手持机打造**

*A uni-app based UHF RFID inventory management solution, purpose-built for Dongji handheld terminals*

</div>

---

## 📖 目录 / Table of Contents

- [项目简介 / Overview](#-项目简介--overview)
- [功能特性 / Features](#-功能特性--features)
- [运行截图 / Screenshots](#-运行截图--screenshots)
- [技术架构 / Tech Stack](#-技术架构--tech-stack)
- [设备适配 / Device Compatibility](#-设备适配--device-compatibility)
- [快速开始 / Quick Start](#-快速开始--quick-start)
- [数据存储 / Data Storage](#-数据存储--data-storage)
- [项目结构 / Project Structure](#-项目结构--project-structure)
- [许可证 / License](#-许可证--license)

---

## 📋 项目简介 / Overview

**UHF 库存管理系统**是一款运行在**东集（Dongji）UHF RFID 手持终端**上的 Android 应用，专为仓储物流场景设计。通过 RFID 超高频读写模块，实现对标签的快速批量扫描，覆盖入库、出库、盘点、记录追溯等核心仓储管理流程。

软件同时可作为东集设备 UHF 读写操作的 Demo 参考程序，展示了 `seuic-uhf` 原生插件的集成方式。

> **UHF Inventory Management** is an Android application running on Dongji UHF RFID handheld terminals, designed for warehouse logistics scenarios. It leverages the UHF RFID module for fast batch tag scanning, covering core workflows: inbound, outbound, stocktaking, and audit trail.

---

## ✨ 功能特性 / Features

| 功能模块 | 说明 |
|---------|------|
| 📥 **入库管理** | 选择品类 → 批量扫描 RFID 标签 → 确认入库。自动校验标签状态（防重复、防作废、防错品类） |
| 📤 **出库管理** | 扫描标签 → 即时出库。支持**批量出库**模式，一次扫描多个标签后统一确认 |
| 🔍 **库存盘点** | 按品类逐级下钻，扫描比对在库标签，自动标记「多出/缺失/正常」，支持明细查看与作废操作 |
| 📊 **记录查看** | 分类查看入库/出库/作废历史记录，支持**日期筛选**与**分页加载**，历史数据可追溯 |
| ⚙️ **系统设置** | 品类 CRUD、UHF 功率调节（5–33 dBm）、数据备份导出/导入（JSON 格式） |
| 🔄 **数据迁移** | 首次启动自动从旧版 StorageSync 迁移历史数据到 SQLite，无缝升级 |

> | Module | Description |
> |--------|-------------|
> | 📥 **Inbound** | Select category → batch scan RFID tags → confirm. Validates tag status (no duplicates/scrapped/category mismatch) |
> | 📤 **Outbound** | Scan tag → instant outbound. Supports **batch outbound** mode |
> | 🔍 **Stocktaking** | Category drill-down, scan-to-compare, auto-mark surplus/missing/normal, detail view with scrap action |
> | 📊 **Records** | Browse inbound/outbound/scrap history with **date filtering** and **pagination** |
> | ⚙️ **Settings** | Category CRUD, UHF power control (5–33 dBm), data backup export/import (JSON) |
> | 🔄 **Migration** | Auto-migrate legacy StorageSync data to SQLite on first launch |

---

## 📸 运行截图 / Screenshots

<div align="center">

| | | |
|:---:|:---:|:---:|
| PDA 设备 / Device | 入库 / Inbound | 出库 / Outbound |
| ![PDA设备](image/PDA设备.jpg) | ![入库](image/入库.jpg) | ![出库](image/出库.jpg) |
| 库存查询 / Inventory | 盘点 / Stocktaking | 设置 / Settings |
| ![库存查询](image/库存查询.jpg) | ![盘点](image/盘点.jpg) | ![设置](image/设置.jpg) |

</div>

---

## 🛠 技术架构 / Tech Stack

| 层级 | 技术选型 |
|------|---------|
| **框架** | [uni-app](https://uniapp.dcloud.net.cn/) (Vue 2) |
| **UI 组件库** | [uni-ui](https://uniapp.dcloud.net.cn/component/uniui/uni-ui.html) |
| **数据库** | SQLite（`plus.sqlite`），文件位于 `_doc/uhf.db` |
| **RFID 驱动** | `seuic-uhf` 原生插件（Android） |
| **构建目标** | Android (App-Plus) |
| **版本管理** | Git，遵循约定式提交 (Conventional Commits) |

> | Layer | Stack |
> |-------|-------|
> | **Framework** | uni-app (Vue 2) |
> | **UI Kit** | uni-ui |
> | **Database** | SQLite via `plus.sqlite` (`_doc/uhf.db`) |
> | **RFID Driver** | `seuic-uhf` native plugin (Android) |
> | **Target** | Android (App-Plus) |

### 数据库设计 / Database Schema

```
categories              inventory              records
──────────              ─────────              ───────
id (PK)                 epc (PK)               id (PK)
code                    category_id (FK)       type
name                    category_name          epc
notes                   status                 category_id
create_time             inbound_time           category_name
                        outbound_time          time
                        scrap_time
```

**status 状态流转 / Status State Machine:**

```
in (在库) ──出库──▶ out (已出库) ──入库──▶ in
   │
   └────作废────▶ scrapped (已作废) [终态]
```

---

## 📱 设备适配 / Device Compatibility

| 项目 | 详情 |
|------|------|
| **适配设备** | 东集（Dongji / SEUIC）UHF RFID 手持终端 |
| **操作系统** | Android |
| **RFID 模块** | 内置 UHF 超高频读写，通过 `seuic-uhf` 插件驱动 |
| **调试密码** | `4007770876`（进入开发者/调试模式） |

> ⚠️ 本应用依赖 `seuic-uhf` 原生插件，仅能在东集 UHF RFID 手持设备上运行完整的 RFID 扫描功能。在其他设备上编译可正常启动，但扫描功能不可用。

> ⚠️ This app depends on the `seuic-uhf` native plugin and can only perform RFID scanning on Dongji UHF RFID handheld devices. It compiles and launches on other devices, but scanning will not work.

---

## 🚀 快速开始 / Quick Start

### 环境要求 / Prerequisites

- [HBuilderX](https://www.dcloud.io/hbuilderx.html) IDE
- 东集 UHF RFID 手持终端（运行 Android）
- （可选）Node.js ≥ 14（用于本地开发调试）

### 开发调试 / Development

```bash
# 1. 克隆仓库
git clone https://github.com/aaron-wu007/astoaarUFH.git

# 2. 使用 HBuilderX 打开项目目录

# 3. 连接东集手持机，通过 HBuilderX 运行到设备
```

### 打包发行 / Build

1. 在 HBuilderX 中打开项目
2. 选择 `发行` → `原生 App-云打包` 或 `本地打包`
3. 配置 Android 签名证书
4. 打包生成 APK

---

## 💾 数据存储 / Data Storage

- **数据库引擎**: SQLite，通过 HTML5+ `plus.sqlite` API 操作
- **数据库文件**: `_doc/uhf.db`（App 私有文档目录，卸载时保留）
- **事务支持**: 批量入库/出库操作使用 `BEGIN TRANSACTION ... COMMIT`，确保原子性
- **索引优化**: 对 `status`、`category_id`、`records.time`、`records.type` 建立索引，百万级记录下查询毫秒级
- **旧数据兼容**: 首次启动自动检测并迁移 `StorageSync` 中的历史数据（`uhf_categories` / `uhf_inventory` / `uhf_records`）
- **备份格式**: JSON（自定义 `.uhf-backup` 格式），支持导出/导入，导入时按主键去重

> | Property | Detail |
> |----------|--------|
> | **Engine** | SQLite via `plus.sqlite` |
> | **File** | `_doc/uhf.db` |
> | **Transactions** | ACID, `BEGIN/COMMIT/ROLLBACK` |
> | **Indexes** | status, category_id, records.time, records.type |
> | **Migration** | Auto-migrate from StorageSync on first launch |
> | **Backup** | JSON format, dedup-by-PK import |

---

## 📁 项目结构 / Project Structure

```
astoaarUFH/
├── App.vue                    # 应用入口，SQLite 初始化
├── main.js                    # Vue 挂载，音频播放器注入
├── manifest.json              # uni-app 配置（权限、插件、版本）
├── pages.json                 # 页面路由 & TabBar 配置
├── uni.scss                   # 全局 SCSS 变量
├── pages/
│   ├── inbound/inbound.vue    # 入库页面
│   ├── outbound/outbound.vue  # 出库页面
│   ├── stocktaking/stocktaking.vue  # 盘点页面
│   ├── records/records.vue    # 记录页面
│   └── setting/setting.vue    # 设置页面（品类/功率/备份）
├── common/
│   ├── db.js                  # SQLite 数据库封装（CRUD + 迁移 + 导入导出）
│   ├── backup.js              # 备份文件读写 & JSON 解析
│   ├── backup.test.js         # backup.js 单元测试
│   └── storage.js             # StorageSync 兼容层
├── components/
│   └── uni-section/           # 通用 Section 组件
├── nativeplugins/
│   └── seuic-uhf/             # 东集 UHF RFID 原生插件
├── uni_modules/               # uni-ui 组件库
├── static/                    # 静态资源（图标、音频）
├── image/                     # 软件运行截图
├── docs/                      # 开发文档（spec & plan）
├── LICENSE                    # Apache License 2.0
└── .gitignore
```

---

## 🏷️ 版本历史 / Version History

| 版本 | 日期 | 说明 |
|------|------|------|
| `1.0.3` | 2024-07 | 记录页日期筛选 + 分页加载；批量出库；备份导入去重；SQLite 旧数据迁移 |

---

## 📄 许可证 / License

本项目基于 **Apache License 2.0** 开源。

> Licensed under the [Apache License 2.0](LICENSE).  
> Copyright (c) 2024 aaron-wu007

---

## 🙏 致谢 / Acknowledgments

- [uni-app](https://uniapp.dcloud.net.cn/) — 跨平台应用开发框架
- [uni-ui](https://github.com/dcloudio/uni-ui) — uni-app 官方 UI 组件库
- [东集（SEUIC）](https://www.seuic.com/) — UHF RFID 手持终端硬件 & SDK
