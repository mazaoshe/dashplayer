# DashPlayer 重制版 — 技术架构设计 v2（AI 开发规范）

> 文件路径: `docs/ARCH.md`
> 对应 PRD: `docs/PRD.md`
> 原型文件: `docs/prototypes/`

---

## 0. 总则（所有 AI 必须遵守）

### 0.1 第一性原理

- **不要猜测**：不确定的逻辑分支必须问用户，不允许自己"合理推断"
- **不要冗余**：不允许添加未在 PRD/ARCH 中定义的功能、按钮、页面
- **不要重复造轮子**：已有 shadcn/ui 组件时不允许手写
- **可验证优先**：每个功能完成后必须告知用户检查路径

### 0.2 AI 行为守则

1. 修改代码前先读 README.md 和 ARCH.md 确认规则
2. 不允许一次性修改超过 5 个文件（除非用户明确要求）
3. 每次提交前必须确认代码能编译通过
4. Tauri 后端改完必须 `cargo check`，前端改完必须 `npm run build`（无报错）
5. 不允许在代码中使用 unwrap() 或 expect()（必须用 proper error handling）
6. 不允许硬编码路径、API key、端口号
7. 所有字符串必须走国际化（i18n）或配置

---

## 1. 整体架构图

```
┌──────────────────────────────────────────────────────────────────┐
│                          Tauri 应用 (v2)                         │
│                                                                   │
│  ┌─────────────────────────────────────────────────────────┐     │
│  │  Rust 后端 (Tauri Commands)                              │     │
│  │                                                          │     │
│  │  ┌─────────────┐ ┌──────────────┐ ┌──────────────────┐  │     │
│  │  │ media 模块   │ │ subtitle 模块│ │ dictionary 模块   │  │     │
│  │  │ - ffmpeg    │ │ - SRT parser │ │ - MDX loader     │  │     │
│  │  │ - file scan │ │ - VTT parser │ │ - dict cache     │  │     │
│  │  │ - transcode │ │ - ASS parser │ │ - pron TTS       │  │     │
│  │  └──────┬──────┘ └──────┬───────┘ └───────┬──────────┘  │     │
│  │         │               │                 │              │     │
│  │  ┌──────┴──────┐ ┌──────┴───────┐ ┌──────┴──────────┐  │     │
│  │  │ db 模块     │ │ ai 模块      │ │ settings 模块    │  │     │
│  │  │ - SQLite    │ │ - Whisper    │ │ - config load   │  │     │
│  │  │ - migrations│ │ - translation│ │ - proxy setup   │  │     │
│  │  │ - queries   │ │ - LLM chat   │ │ - key store     │  │     │
│  │  └─────────────┘ └──────────────┘ └──────────────────┘  │     │
│  └─────────────────────────────────────────────────────────┘     │
│                              │ Tauri IPC (invoke)                 │
│  ┌─────────────────────────────────────────────────────────┐     │
│  │  React 前端                                              │     │
│  │                                                          │     │
│  │  pages/ → routes         components/ → 可复用组件        │     │
│  │  stores/ → zustand       hooks/ → 自定义 hooks           │     │
│  │  lib/ → 工具              types/ → 类型定义               │     │
│  └─────────────────────────────────────────────────────────┘     │
└──────────────────────────────────────────────────────────────────┘
```

---

## 2. 统一编码规范（AI 必须遵守）

### 2.1 命名规则总表

| 范畴 | 规则 | 示例 | 违例 |
|------|------|------|------|
| **Rust 文件** | snake_case | `subtitle_parser.rs` | `SubtitleParser.rs` |
| **Rust 函数** | snake_case | `parse_srt()` | `parseSRT()` |
| **Rust 类型** | PascalCase | `SubtitleItem` | `subtitle_item` |
| **Rust 枚举** | PascalCase | `MediaType::Video` | `MediaType::video` |
| **Rust 模块** | snake_case | `mod media` | `mod Media` |
| **Rust 常量** | SCREAMING_SNAKE | `MAX_FILE_SIZE` | `maxFileSize` |
| **Rust 变量** | snake_case | `current_time_ms` | `currentTimeMs` |
| **Rust 错误类型** | PascalCase + Error | `ParseError` | `Parse_Error` |
| **IPC 命令** | snake_case | `get_subtitle_items` | `getSubtitleItems` |
| **IPC 参数键** | camelCase | `subtitleId` | `subtitle_id` |
| **React 组件** | PascalCase | `SubtitlePanel` | `subtitle_panel` |
| **React 文件** | PascalCase | `SubtitlePanel.tsx` | `subtitle-panel.tsx` |
| **React hooks** | camelCase + use | `useSubtitleSync` | `use_subtitle_sync` |
| **CSS 类** | kebab-case | `subtitle-current` | `subtitleCurrent` |
| **CSS 变量** | kebab-case + -- | `--subtitle-active-bg` | `--subtitleActiveBg` |
| **TypeScript 类型** | PascalCase | `SubtitleItem` | `subtitleItem` |
| **TypeScript 接口** | PascalCase + I 前缀 | `IVideoInfo` | `VideoInfo` |
| **TypeScript 枚举** | PascalCase | `PlayMode` | `play_mode` |
| **TS 变量/函数** | camelCase | `getCurrentSubtitle()` | `get_current_subtitle()` |
| **zustand store** | camelCase | `usePlayerStore` | `use_player_store` |
| **数据库表** | snake_case 复数 | `subtitle_items` | `subtitleItem` |
| **数据库字段** | snake_case | `start_ms` | `startMs` |
| **数据库索引** | idx_表_字段 | `idx_subtitle_items_time` | `idx_time` |
| **文件名 (前端)** | PascalCase | `WordPopup.tsx` | `word-popup.tsx` |
| **文件名 (工具)** | camelCase | `formatTime.ts` | `format_time.ts` |
| **Git commit** | 英文, 前缀 | `feat(media): add MKV support` | `添加功能` |
| **Git 分支** | feat/ 或 fix/ | `feat/mkv-support` | `mkv-support` |

### 2.2 Rust 代码风格

```rust
// ─── 导入顺序 ───
// 标准库 → 第三方库 → 内部模块（空行分隔）
use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::models::Video;
use crate::media::scanner::scan_file;

// ─── 结构体定义 ───
/// 字幕条目（逐句）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleItem {
    pub id: i64,
    pub subtitle_id: String,
    pub seq: i32,
    pub start_ms: i64,        // 时间戳统一用毫秒 i64
    pub end_ms: i64,
    pub text: String,
    pub translation: Option<String>,
}

// ─── 函数签名 ───
/// 解析 SRT 文本为字幕条目列表。
/// 如果 SRT 格式有问题，返回子项级错误而非整体失败。
pub fn parse_srt(content: &str) -> Result<Vec<SubtitleItem>, ParseError> {
    // ... 不允许 unwrap()
}

// ─── 错误处理 ───
#[derive(Debug, thiserror::Error)]
pub enum ParseError {
    #[error("Invalid SRT format at line {line}: {detail}")]
    InvalidFormat { line: usize, detail: String },

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

// ─── Result 别名 ───
pub type AppResult<T> = Result<T, AppError>;
```

### 2.3 TypeScript / React 代码风格

```typescript
// ─── 导入顺序 ───
// React → 第三方 → shadcn/ui → 内部组件 → store → hooks → types → 工具
import { useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { SubtitleList } from '@/components/subtitle/SubtitleList';
import { usePlayerStore } from '@/stores/playerStore';
import { useSubtitleSync } from '@/hooks/useSubtitleSync';
import type { SubtitleItem } from '@/types/subtitle';
import { formatTime } from '@/lib/formatTime';

// ─── 组件定义 ───
interface SubtitlePanelProps {
  subtitleId: string;
  panelWidth: number;
  onSeek: (timeMs: number) => void;
  onWordHover: (word: string, x: number, y: number) => void;
}

export function SubtitlePanel({ subtitleId, panelWidth, onSeek, onWordHover }: SubtitlePanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { currentTime } = usePlayerStore();

  // 每 100ms 同步一次当前字幕
  const { currentItem, items } = useSubtitleSync(subtitleId, currentTime);

  return (
    <div
      ref={containerRef}
      className="subtitle-panel"
      style={{ width: panelWidth }}
    >
      {items.map((item) => (
        <SubtitleItemRow
          key={item.id}
          item={item}
          isActive={item.id === currentItem?.id}
          onClick={() => onSeek(item.start_ms)}
          onWordHover={onWordHover}
        />
      ))}
    </div>
  );
}
```

### 2.4 CSS 规则

```css
/* ─── 层级顺序 ─── */
/* 1. Tailwind 类 (优先使用) */
/* 2. shadcn/ui 组件定制用 CSS 变量 */
/* 3. 极少数自定义样式用 .module.css */

/* ─── CSS 变量系统 ─── */
/* 在 tailwind.config.js 中定义，不在 CSS 中硬编码颜色 */

/* ─── 不允许 ─── */
/* ❌ styled-components, emotion, CSS-in-JS */
/* ❌ !important */
/* ❌ 内联 style={{}} 超过 3 个属性 */
```

---

## 3. 项目结构规则

### 3.1 目录结构（最终形态）

```
dashplayer/
├── README.md                              # 项目总览（AI 每次先读）
│
├── docs/
│   ├── PRD.md                             # 需求文档（不改）
│   ├── ARCH.md                            # 架构规范（本文，不改）
│   └── prototypes/                        # 原型文件（不改）
│
├── src-tauri/                             # Rust 后端
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── build.rs
│   ├── capabilities/default.json
│   └── src/
│       ├── main.rs                        # 入口，只调用 lib.rs
│       ├── lib.rs                         # 模块注册 + app builder
│       ├── error.rs                       # 全局 AppError 类型
│       │
│       ├── media/                         # 媒体处理
│       │   ├── mod.rs
│       │   ├── scanner.rs                 # 文件扫描
│       │   ├── transcoder.rs              # ffmpeg 转码
│       │   ├── extractor.rs               # 内嵌字幕提取
│       │   └── probe.rs                   # 媒体信息探测
│       │
│       ├── subtitle/                      # 字幕解析
│       │   ├── mod.rs
│       │   ├── parser.rs                  # 统一解析接口
│       │   ├── srt.rs
│       │   ├── vtt.rs
│       │   ├── ass.rs
│       │   └── types.rs
│       │
│       ├── dictionary/                    # 查词引擎
│       │   ├── mod.rs
│       │   ├── mdx.rs
│       │   ├── cache.rs
│       │   ├── tts.rs
│       │   └── client.rs                  # 在线词典
│       │
│       ├── ai/                            # AI 服务
│       │   ├── mod.rs
│       │   ├── whisper.rs
│       │   ├── translation.rs
│       │   ├── llm.rs
│       │   ├── backend.rs                 # 后端抽象层
│       │   └── proxy.rs
│       │
│       ├── db/                            # 数据库
│       │   ├── mod.rs
│       │   ├── migrations.rs              # 迁移定义
│       │   ├── models.rs                  # struct 定义
│       │   ├── queries.rs                 # CRUD 方法
│       │   └── srs.rs                     # SM-2 算法
│       │
│       ├── settings/                      # 设置
│       │   ├── mod.rs
│       │   └── config.rs
│       │
│       └── commands/                      # IPC 命令
│           ├── mod.rs                     # 注册所有命令
│           ├── media_cmds.rs
│           ├── subtitle_cmds.rs
│           ├── dictionary_cmds.rs
│           ├── ai_cmds.rs
│           ├── vocabulary_cmds.rs
│           ├── srs_cmds.rs
│           └── settings_cmds.rs
│
├── src/                                   # React 前端
│   ├── main.tsx                           # 入口
│   ├── App.tsx                            # 路由 + 全局 Provider
│   ├── routes.tsx                         # 路由定义
│   │
│   ├── components/                        # UI 组件
│   │   ├── layout/
│   │   │   ├── MenuBar.tsx
│   │   │   ├── MainLayout.tsx
│   │   │   └── StatusBar.tsx
│   │   ├── player/
│   │   │   ├── VideoArea.tsx
│   │   │   ├── Controls.tsx
│   │   │   ├── ProgressBar.tsx
│   │   │   └── LearningToolbar.tsx
│   │   ├── subtitle/
│   │   │   ├── SubtitlePanel.tsx
│   │   │   ├── SubtitleItemRow.tsx
│   │   │   └── WordPopup.tsx
│   │   ├── vocabulary/
│   │   │   ├── VocabularyWorkshop.tsx
│   │   │   └── WordRow.tsx
│   │   ├── srs/
│   │   │   ├── SRSReview.tsx
│   │   │   ├── CardFront.tsx
│   │   │   ├── CardBack.tsx
│   │   │   └── ReviewButtons.tsx
│   │   ├── settings/
│   │   │   ├── SettingsPage.tsx
│   │   │   ├── SidebarMenu.tsx
│   │   │   └── AIConfig.tsx
│   │   └── ui/                           # shadcn/ui 组件
│   │
│   ├── pages/                             # 页面级组件（对应路由）
│   │   ├── HomePage.tsx
│   │   ├── PlayerPage.tsx
│   │   ├── VocabularyPage.tsx
│   │   ├── ReviewPage.tsx
│   │   └── SettingsPage.tsx
│   │
│   ├── stores/                            # zustand 状态
│   │   ├── playerStore.ts
│   │   ├── vocabularyStore.ts
│   │   └── settingsStore.ts
│   │
│   ├── hooks/                             # 自定义 hooks
│   │   ├── useSubtitleSync.ts
│   │   ├── useWordLookup.ts
│   │   ├── useKeyboardShortcuts.ts
│   │   └── usePlayerTimer.ts
│   │
│   ├── lib/                               # 工具函数
│   │   ├── formatTime.ts
│   │   ├── invoke.ts                      # Tauri invoke 封装
│   │   └── constants.ts
│   │
│   ├── types/                             # TypeScript 类型
│   │   ├── media.ts
│   │   ├── subtitle.ts
│   │   ├── vocabulary.ts
│   │   ├── srs.ts
│   │   └── settings.ts
│   │
│   └── styles/                            # 全局样式
│       └── globals.css
│
├── package.json
├── tsconfig.json
├── tailwind.config.js
├── vite.config.ts
├── components.json                        # shadcn/ui 配置
└── .gitignore
```

### 3.2 文件创建规则

1. **每个 Rust 模块**最少包含 `mod.rs`
2. **每个 React 组件**一个文件，文件名 = 组件名
3. **组件文件夹**不要嵌套超过 3 层
4. **hooks 文件夹**只放 hooks，不放工具函数
5. **lib 文件夹**只放纯函数（无 React 依赖）
6. **每个新功能**必须先在 `commands/` 添加 IPC 命令，再到前端调用

---

## 4. Rust 后端规范

### 4.1 模块组织原则

```
每个模块 = 一个功能域
  ├── mod.rs        → 公开接口 + 类型 re-export
  ├── types.rs      → 本模块的 struct/enum（如果较多）
  └── 功能文件       → 实现

原则：
- 模块间的依赖：只允许 db ← media/subtitle/dictionary/ai/settings
- commands/ 是唯一被 main.rs/lib.rs 直接引用的模块
- 任何模块内部不需要知道 Tauri 存在
```

### 4.2 全局错误类型

```rust
// src-tauri/src/error.rs
use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Media error: {0}")]
    Media(String),

    #[error("Subtitle error: {0}")]
    Subtitle(String),

    #[error("Dictionary error: {0}")]
    Dictionary(String),

    #[error("AI error: {0}")]
    Ai(String),

    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Configuration error: {0}")]
    Config(String),
}

// 让 Tauri 知道如何序列化错误
impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where S: serde::Serializer {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
```

### 4.3 IPC 命令注册规范

```rust
// src-tauri/src/commands/mod.rs
pub fn register(app: &mut tauri::App) {
    // 所有命令在同一个地方注册，按模块分组
}

// 每个命令文件
// src-tauri/src/commands/media_cmds.rs

/// 扫描目录中的视频/音频文件。
/// path: 目录绝对路径
/// 返回: 视频文件列表
#[tauri::command]
pub async fn scan_directory(path: String) -> AppResult<Vec<VideoFile>> {
    // 验证参数
    if path.is_empty() {
        return Err(AppError::Config("path cannot be empty".into()));
    }
    // 业务逻辑
    let files = media::scanner::scan_directory(&path)?;
    Ok(files)
}
```

### 4.4 IPC 参数/返回规则

```
1. IPC 命令参数用 String 或基本类型，不用复杂对象
2. IPC 命令返回用 AppResult<T>（统一错误处理）
3. IPC 参数名用 camelCase（Tauri 自动转 snake_case）
4. 耗时操作必须 async（ffmpeg, AI, 网络请求）
5. 文件操作（scanner, 转码）用 async + tokio::task::spawn_blocking
```

---

## 5. 数据库操作规范

### 5.1 数据库访问规则

```rust
// ─── 所有数据库操作走 queries.rs ───
// ❌ 不允许在 commands/ 中直接写 SQL
// ✅ 所有 SQL 封装在 db/queries.rs 中

// ─── 连接管理 ───
// 使用 Tauri State 管理连接池
// main.rs 中初始化: app.manage(db::init_pool()?)
// commands 中获取: db: State<'_, DbPool>

// ─── 事务 ───
// 涉及多表操作必须用事务
pub fn add_vocabulary_with_card(
    conn: &rusqlite::Connection,
    word: &VocabularyInsert,
) -> AppResult<String> {
    let tx = conn.unchecked_transaction()?;
    // ... 写入 vocabulary 表
    // ... 创建 srs_card
    tx.commit()?;
    Ok(vocab_id)
}
```

### 5.2 迁移规则

```rust
// ─── 迁移文件在 db/migrations.rs ───
// 每个版本一个迁移函数，不可修改已发布的迁移
pub fn run_migrations(conn: &rusqlite::Connection) -> AppResult<()> {
    let version: i32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    
    if version < 1 { migration_v1(conn)?; }
    if version < 2 { migration_v2(conn)?; }
    // 新增迁移只在后面追加，不删除不修改旧的
    Ok(())
}
```

---

## 6. 前端规范

### 6.1 组件设计原则

```
1. 页面组件 (pages/) 负责：路由参数解析 + 状态组织 + 布局
2. 业务组件 (components/*/) 负责：UI 渲染 + 交互逻辑
3. 基础组件 (components/ui/) 负责：原子级 UI（来自 shadcn/ui）
4. 组件不允许直接调用 Tauri invoke，必须通过 store 或 hooks
5. 组件 props 用 interface，必须加 JSDoc 注释
6. 组件文件末尾 export function（不允许 export default）
```

### 6.2 Store 设计规则

```typescript
// stores/playerStore.ts
import { create } from 'zustand';
import { invoke } from '@/lib/invoke';

interface PlayerState {
  // ─── 状态（驱动 UI） ───
  currentVideo: IVideoInfo | null;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  playbackSpeed: number;
  currentSubtitleItem: ISubtitleItem | null;

  // ─── 动作 ───
  setCurrentVideo: (video: IVideoInfo) => void;
  play: () => void;
  pause: () => void;
  seekTo: (timeMs: number) => void;
  setSpeed: (speed: number) => void;

  // ─── 副作用（调用 Tauri） ───
  loadSubtitleItems: (subtitleId: string) => Promise<void>;
  savePosition: () => Promise<void>;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentVideo: null,
  isPlaying: false,
  currentTimeMs: 0,
  durationMs: 0,
  playbackSpeed: 1.0,
  currentSubtitleItem: null,

  play: () => set({ isPlaying: true }),
  pause: () => set({ isPlaying: false }),

  seekTo: (timeMs: number) => {
    // 只更新状态，实际 seek 由 HTML5 video 处理
    set({ currentTimeMs: timeMs });
  },

  loadSubtitleItems: async (subtitleId: string) => {
    const items = await invoke('get_subtitle_items', { subtitleId });
    // ...
  },
}));
```

### 6.3 Tauri invoke 封装

```typescript
// lib/invoke.ts
// 所有 invoke 调用必须经过这个封装，不允许直接调 window.__TAURI__
import { invoke as tauriInvoke } from '@tauri-apps/api/core';

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args);
  } catch (error) {
    console.error(`[invoke] ${command} failed:`, error);
    throw error;
  }
}
```

---

## 7. 数据流规范

### 7.1 核心数据流

```
用户操作 → React 组件 → zustand action → invoke() → Rust command
                                                          ↓
                                                    数据库 / ffmpeg / AI
                                                          ↓
                                                    AppResult<T>
                                                          ↓
React 组件 ← zustand state update ← invoke() resolve ←←←←
```

### 7.2 定时同步规则

```
播放进度上报:
- 每 5 秒调用 update_playback_position()
- 组件卸载前调用一次（确保最后位置保存）
- 不要每次 timeupdate 事件都调（太频繁）

字幕同步:
- 使用 requestAnimationFrame（60fps）计算 currentSubtitleItem
- 不要用 setInterval（精度不够）
- 不要每次 timeupdate 都更新状态（在 video 事件中批量处理）
```

---

## 8. 类型定义规范

### 8.1 Rust ↔ TypeScript 类型对应

```typescript
// types/media.ts
// 必须与 Rust struct 保持 100% 一致

export interface IVideoInfo {
  id: string;
  file_path: string;
  file_name: string;
  duration_ms: number;
  file_size: number;
  media_type: 'video' | 'audio';
  last_position_ms: number;
  progress: number;
}

export interface IVideoWithProgress extends IVideoInfo {
  created_at: string;
  updated_at: string;
}

export interface ISubtitleTrack {
  id: string;
  video_id: string;
  language: string;
  is_embedded: boolean;
  source: 'file' | 'embedded' | 'ai_generated' | 'downloaded';
}

export interface ISubtitleItem {
  id: number;
  subtitle_id: string;
  seq: number;
  start_ms: number;
  end_ms: number;
  text: string;
  translation: string | null;
}

export interface IWordDefinition {
  word: string;
  pronunciation: string | null;
  definitions: Array<{
    part_of_speech: string;
    meaning: string;
    examples: string[];
  }>;
  source: 'local' | 'online';
}

export interface IVocabularyItem {
  id: string;
  word: string;
  pronunciation: string | null;
  definition: string;
  context_sentence: string | null;
  video_id: string | null;
  video_title: string | null;
  status: 'new' | 'learning' | 'reviewing' | 'mastered';
  note: string | null;
  created_at: string;
}

export interface ISRSCard {
  card_id: string;
  vocabulary_id: string;
  word: string;
  pronunciation: string | null;
  definition: string;
  context_sentence: string | null;
  video_title: string | null;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: string;
}

export interface INextReview {
  next_review_at: string;
  interval_days: number;
  ease_factor: number;
}

export interface IWordPopup {
  visible: boolean;
  x: number;
  y: number;
  word: string;
  isLoading: boolean;
  definition: IWordDefinition | null;
}

export interface ILearningStats {
  total_words: number;
  words_by_video: Record<string, number>;
  today_minutes: number;
  streak_days: number;
  words_this_week: number;
}
```

---

## 9. 常用工具函数

### 9.1 Rust 工具

```rust
// ─── 时间格式化 ───
pub fn ms_to_time_string(ms: i64) -> String {
    let total_secs = ms / 1000;
    let hours = total_secs / 3600;
    let mins = (total_secs % 3600) / 60;
    let secs = total_secs % 60;
    if hours > 0 {
        format!("{:02}:{:02}:{:02}", hours, mins, secs)
    } else {
        format!("{:02}:{:02}", mins, secs)
    }
}

// ─── 文件扩展名检查 ───
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "avi", "mov", "webm", "m4v"];
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "flac", "wav", "ogg", "m4a"];
const SUBTITLE_EXTENSIONS: &[&str] = &["srt", "vtt", "ass", "ssa"];

pub fn is_video_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| VIDEO_EXTENSIONS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}
```

### 9.2 TypeScript 工具

```typescript
// lib/formatTime.ts
export function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
```

---

## 10. 开发工具与配置

### 10.1 必要工具

- Rust: `rustup` + `cargo`（版本 1.80+）
- Node: v20+（用 nvm 管理）
- 包管理: `pnpm`（强制，不用 npm/yarn）
- Tauri CLI: `cargo install tauri-cli --version "^2"`
- 格式化: `rustfmt` + `prettier`（配置在项目根目录）

### 10.2 编辑器配置

```json5
// .vscode/settings.json（必须创建）
{
  "editor.formatOnSave": true,
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": "explicit"
  },
  "[rust]": {
    "editor.defaultFormatter": "rust-lang.rust-analyzer"
  },
  "[typescript]": {
    "editor.defaultFormatter": "esbenp.prettier-vscode"
  },
  "[typescriptreact]": {
    "editor.defaultFormatter": "esbenp.prettier-vscode"
  },
  "rust-analyzer.checkOnSave": true,
  "tailwindCSS.experimental.classRegex": [
    ["cva\\(([^)]*)\\)", "[\"'`]([^\"'`]*).*?[\"'`]"]
  ],
  "typescript.tsdk": "node_modules/typescript/lib"
}
```

---

## 11. Git 规范

### 11.1 分支策略

```
main        ← 只合入已测试的完整功能
dev         ← 日常开发分支
feat/*      ← 功能开发（M1, M2...）
fix/*       ← Bug 修复

规则：
- feat 分支完成后 → 合入 dev → 测试 → 合入 main
- main 禁止直接 push
- commit 必须经过 review（AI 自审 + 用户确认）
```

### 11.2 Commit 格式

```
<type>(<scope>): <description>

type: feat | fix | refactor | docs | style | chore | test
scope: media | subtitle | dictionary | ai | db | settings | ui | srs
description: 英文，现在时，小写开头

示例:
feat(subtitle): add SRT parser with timing adjustment
fix(ui): correct word popup position when scrolled
refactor(db): extract vocabulary queries to separate file
```

---

## 12. 开发阶段与检查点

### 12.1 阶段检查清单

每次提交前必须检查以下内容：

```markdown
- [ ] cargo check 通过（Rust 后端）
- [ ] pnpm build 通过（前端 + Tauri）
- [ ] 没有新引入的 unwrap() 或 expect()
- [ ] 错误类型使用 AppError（不是自定义字符串）
- [ ] IPC 命令参数使用 camelCase
- [ ] 数据库操作在 queries.rs 中（不是 commands/ 中直接写 SQL）
- [ ] React 组件使用 named export（不是 default export）
- [ ] invoke 调用使用 lib/invoke.ts 封装（不是直接 tauriInvoke）
- [ ] 定义的 TypeScript 接口加了 I 前缀
- [ ] 新功能对应 PRD 中的需求编号
```

### 12.2 M1 阶段详细任务

```
M1 目标: 项目初始化 + 基础播放器 + 字幕 + 快捷键 + UI 骨架

Task 1: 项目初始化
  - 运行 npm create tauri-app (React + TypeScript + Vite)
  - 配置 tailwind.config.js
  - 安装 shadcn/ui (npx shadcn@latest init)
  - 配置 Cargo.toml 添加依赖
  - 创建 .vscode/settings.json
  - 验证: npm run tauri dev 能看到空白窗口

Task 2: 数据库初始化
  - 创建 db/migrations.rs (v1: videos + subtitles + subtitle_items)
  - 创建 db/models.rs (Video, Subtitle, SubtitleItem)
  - 创建 db/queries.rs (insert_video, get_video, insert_subtitle...)
  - 在 main.rs 中初始化和连接数据库
  - 验证: 启动后 SQLite 文件已创建，表已存在

Task 3: 媒体扫描 + 播放
  - 实现 media/scanner.rs (扫描目录视频文件)
  - 实现 commands/media_cmds.rs (scan_directory)
  - 创建 pages/HomePage.tsx (显示播放历史)
  - 创建 pages/PlayerPage.tsx (嵌入 HTML5 <video>)
  - 实现 drag-and-drop 导入文件
  - 验证: 拖入 MP4 文件能播放

Task 4: 字幕加载 + 显示
  - 实现 subtitle/srt.rs (SRT 解析器)
  - 实现 commands/subtitle_cmds.rs (load/query)
  - 创建 components/subtitle/SubtitlePanel.tsx
  - 创建 hooks/useSubtitleSync.ts (时间同步)
  - 验证: 加载 SRT 文件，播放时高亮当前句

Task 5: 快捷键
  - 创建 hooks/useKeyboardShortcuts.ts
  - 实现: 空格暂停, ←/→ 上下句, ↓ 重复, R 单句循环
  - 实现: E/C/B 字幕切换, T 主题切换
  - 验证: 所有快捷键生效
```

---

## 13. 禁止事项（AI 绝对不允许）

```
1. ❌ 不允许在 Rust 中使用 unwrap() 或 expect()（用 ? 和 match）
2. ❌ 不允许在前端直接调用 window.__TAURI__（必须用 lib/invoke.ts）
3. ❌ 不允许在 commands/ 中直接写 SQL（必须调 db/queries.rs）
4. ❌ 不允许在 React 组件中直接调用 invoke（必须通过 store 或 hooks）
5. ❌ 不允许添加 PRD 中未定义的功能（除非用户明确要求）
6. ❌ 不允许一次性修改超过 5 个文件（分多次提交）
7. ❌ 不允许在 CSS 中硬编码颜色值（必须用 Tailwind 类或 CSS 变量）
8. ❌ 不允许使用 CSS-in-JS（styled-components, emotion）
9. ❌ 不允许使用 class 组件（必须用 function + hooks）
10. ❌ 不允许 export default 组件（必须用 named export）
11. ❌ 不允许修改 docs/ 中的 .md 文件（PRD/ARCH/原型 不改）
12. ❌ 不允许在未确认的情况下去掉任何功能（每行代码都有理由）
```

---

## 14. M1 启动检查（下阶段代码生成前确认）

当用户确认开始写代码后，AI 必须按以下步骤操作：

```
Step 1: cd /Volumes/KeSilentA/Projects/personal/dashplayer
Step 2: 检查 rustc, cargo, node, pnpm 版本符合要求
Step 3: 运行 cargo install tauri-cli（如未安装）
Step 4: 运行 pnpm create tauri-app（交互式初始化）
Step 5: 按 M1 Task 1-5 顺序实现
Step 6: 每个 Task 完成后展示验证方法
```
