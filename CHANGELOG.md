# Changelog

All notable changes to the Memvid Agent Memory extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.5] - 2026-01-28

### Fixed
- **Timeline labels finally working**: Completely replaced timeline() with search-based implementation
- SDK's timeline() method confirmed to NOT return labels field at all
- Timeline now uses find('') which returns complete hit objects including labels array
- Results sorted by createdAt for proper chronological order

### Changed
- Removed all timeline() code paths - search is the only reliable method
- Timeline now fetches more entries than needed and sorts/slices for better results

## [0.5.4] - 2026-01-28

### Fixed
- **Timeline label extraction corrected**: SDK stores labels as array, now extracting correctly from `entry.labels[0]`
- Timeline now uses native `timeline()` method (fast) with proper label extraction from labels array
- Falls back to checking `metadata.label` if labels array not present

### Technical Details
- SDK converts singular `label` in put() to `labels` array in storage
- Timeline extraction now checks both `entry.labels` array and `metadata.label` fallback
- Removed incorrect attempt to use `find('*')` which doesn't support wildcards that way

## [0.5.3] - 2026-01-28

### Fixed
- **Timeline label display**: Labels now correctly extracted from SDK's `labels` array (was showing 'general' for all)
- **Search duplicate results**: Added deduplication logic to prevent SDK from returning same frameId multiple times  
- **Search label extraction**: Fixed to use `labels` array from SDK instead of non-existent `label` field

### Changed
- **Extension bundling optimized**: Bundled @modelcontextprotocol/sdk with esbuild (only @memvid/sdk external)
- **Enhanced .vscodeignore**: Excludes test files, docs, and unnecessary files from node_modules
- **Reduced package size**: Significantly smaller VSIX by excluding dev dependencies and build artifacts

## [0.5.2] - 2026-01-28

### Added
- **Version Migration System**: Automatic detection of extension upgrades
- **Automatic Memory Backup**: Backs up .mv2 file before every version upgrade to `.mv2.backup-v{oldVersion}`
- **Migration Logging**: Detailed logs of version transitions for debugging
- **Migration Framework**: Infrastructure for version-specific data migrations

### Fixed
- **Pinned SDK versions**: Removed caret (^) from @memvid/sdk (2.0.146) and @modelcontextprotocol/sdk (1.25.2)
- **Schema drift prevention**: Locked to specific SDK versions to prevent incompatible changes
- **Memory corruption during upgrades**: Automatic backup prevents data loss on version transitions

### Changed
- Extension now stores version in globalState for upgrade detection
- First-time activation vs. upgrade explicitly logged for diagnostics

## [0.5.1] - 2026-01-28

### Fixed
- Lexical index error when OR query fallback is triggered - wrapped in try-catch for graceful degradation
- Search now falls back to individual keyword queries when OR queries fail

### Added
- Knowledge gap detection in synthesis - transforms empty results into collaborative learning prompts
- Meta-cognitive loop: when no memories found, agent is prompted to research, store, and re-query

### Changed
- Synthesis now returns structured learning prompt when no memories found instead of silent failure
- Enhanced error handling in memory search operations

## [0.1.0] - 2026-01-09

### Added
- Initial release
- MCP server with automatic registration (no mcp.json required)
- `memvid_store` tool for storing information in memory
- `memvid_search` tool for keyword-based search
- `memvid_ask` tool for RAG queries
- `memvid_timeline` tool for chronological memory view
- `memvid_stats` tool for memory statistics
- Commands for memory management:
  - Open memory file
  - Clear memory
  - Show statistics
  - Refresh MCP server
- Configuration options:
  - Custom memory file path
  - Embedding provider selection
  - Auto-create memory setting
  - Semantic search toggle
  - Default search limit
- Welcome message for first-time users
- Support for workspace and global storage locations
