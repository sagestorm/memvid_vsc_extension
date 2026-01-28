# Memvid SDK Limitations and Workarounds

This document captures discovered limitations of `@memvid/sdk` (version 2.0.146) and the workarounds implemented in this extension.

**Last Updated:** 2026-01-28  
**Discovered Through:** v0.5.3-v0.5.9 debugging sessions

---

## Critical Limitations

### 1. timeline() Method Does Not Return Labels

**Discovered:** v0.5.3-v0.5.9 (7 iteration debugging cycle)

**Problem:**
The SDK's `timeline()` method returns minimal `Entry` objects that do NOT include the `labels` field, even though labels are correctly stored in the memory file.

**Evidence:**
```typescript
// Storage works correctly:
await memory.put({ label: 'milestone' });
// Stored as: { labels: ['milestone'] } ✅

// But timeline() returns:
const entries = await memory.timeline();
// entries[0].labels === undefined ❌
```

**Impact:**
- Timeline UI cannot display category labels
- Falls back to showing [general] for all entries
- Poor user experience (cannot distinguish entry types)

**Workaround Implemented:**
Use `find()` method with a common search term instead of `timeline()`:

```typescript
// Instead of:
// const entries = await memory.timeline(limit);

// Use:
const result = await memory.find('the', { 
  k: limit * 3, 
  mode: 'hybrid' 
});

// Extract labels from hits:
const label = (hit.labels && hit.labels.length > 0) 
  ? hit.labels[0] 
  : 'general';
```

**Why 'the' Works:**
- Word 'the' is common in English text
- Matches most memory entries
- Returns complete `Hit` objects with all fields including `labels`

**Trade-offs:**
- Slightly slower than timeline() (requires search)
- May miss entries without common words
- Requires manual sorting by date
- Returns duplicates (needs deduplication)

**Location:** `src/memoryManager.ts` - `getTimeline()` method

---

### 2. Empty/Wildcard Queries Don't Return All Entries

**Discovered:** v0.5.5-v0.5.8

**Problem:**
No "match all" query pattern exists for `find()`:

```typescript
// These don't work:
await memory.find('');       // Returns no results
await memory.find('*');      // Not treated as wildcard
await memory.find(' ');      // Returns nothing
await memory.find('e');      // Single letters return nothing
```

**Only multi-character common words return results.**

**Workaround:**
Use specific common words like 'the', 'a', 'is', 'in', 'to', etc.

**Impact:**
- Cannot reliably retrieve ALL entries
- Entries without common words may be missed
- Timeline may be incomplete for non-English or technical content

**Location:** `src/memoryManager.ts` - `getTimeline()` method

---

### 3. Label Storage Format Asymmetry

**Discovered:** v0.5.4

**Problem:**
Labels are stored as arrays but accepted as singular strings:

```typescript
// Store singular:
await memory.put({ label: 'milestone' });

// Retrieved as array:
const hit = await memory.find('query');
hit.labels // ['milestone'] - array, not string
```

**Workaround:**
Always access `labels[0]` when reading, never `label`:

```typescript
const label = (hit.labels && hit.labels.length > 0)
  ? hit.labels[0]
  : 'general';
```

**Location:** Throughout `src/memoryManager.ts`

---

### 4. Duplicate Results from find()

**Discovered:** v0.5.3 (search deduplication)

**Problem:**
The SDK's `find()` method sometimes returns duplicate entries with the same `frame_id`:

```typescript
const result = await memory.find('query');
// result.hits may contain duplicates:
// [{ frame_id: '123' }, { frame_id: '123' }, ...]
```

**Workaround:**
Deduplicate using Set:

```typescript
const seenIds = new Set<string>();
const uniqueHits = hits.filter(hit => {
  if (seenIds.has(hit.frameId)) {
    return false;
  }
  seenIds.add(hit.frameId);
  return true;
});
```

**Location:** 
- `src/memoryManager.ts` - `search()` method
- `src/memoryManager.ts` - `getTimeline()` method

---

## Version Compatibility Issues

### 5. Schema Drift with Floating Version Ranges

**Discovered:** v0.5.2 (memory corruption incidents)

**Problem:**
Using caret ranges in package.json allowed automatic updates:
```json
"@memvid/sdk": "^2.0.146"
```

This allowed npm to install 2.0.147+ which had schema-incompatible changes, causing memory file corruption.

**Solution:**
Pin exact SDK version:
```json
"@memvid/sdk": "2.0.146"
```

**Impact:**
- Prevents automatic updates that break memory files
- Requires manual version updates
- Need to test thoroughly before updating

**Location:** `package.json`

---

## API Design Patterns

### 6. Method Return Type Inconsistencies

**Pattern Observed:**

| Method | Returns | Includes Labels | Includes Metadata | Performance |
|--------|---------|-----------------|-------------------|-------------|
| `timeline()` | `Entry[]` | ❌ No | Partial | Fast |
| `find()` | `{hits: Hit[]}` | ✅ Yes | ✅ Yes | Slower |
| `stats()` | `Stats` | N/A | ✅ Yes | Fast |

**Recommendation:**
- Use `timeline()` only when labels not needed
- Use `find()` when need complete information
- Accept performance trade-off for completeness

---

## Undocumented Behaviors

### 7. Lexical Index Error Handling

**Discovered:** v0.5.1 (knowledge gap detection)

**Problem:**
Complex OR queries fail with "lexical index not enabled" error:
```typescript
await memory.find('keyword1 OR keyword2 OR keyword3');
// Throws: "Lexical index required for OR queries"
```

**Workaround:**
Fall back to individual keyword searches:
```typescript
for (const keyword of keywords) {
  result = await memory.find(keyword);
  if (result.hits.length > 0) break;
}
```

**Location:** `src/memoryManager.ts` - `search()` method fallback strategies

---

## Testing Recommendations

### What to Test After SDK Updates

1. **Label Retrieval:**
   ```typescript
   // Store with label, verify retrieval
   await memory.put({ label: 'test', content: 'data' });
   const timeline = await getTimeline();
   assert(timeline[0].label === 'test');
   ```

2. **Deduplication:**
   ```typescript
   // Verify no duplicate frame_ids in results
   const ids = results.map(r => r.frameId);
   assert(new Set(ids).size === ids.length);
   ```

3. **Memory Corruption:**
   ```typescript
   // Before/after stats should match
   const before = await memory.stats();
   // ... operations ...
   const after = await memory.stats();
   assert(after.frame_count >= before.frame_count);
   ```

---

## Future SDK Improvements (Wishlist)

If contributing to @memvid/sdk, consider:

1. ✨ Add `labels` field to timeline() return type
2. ✨ Support wildcard/empty queries to match all entries
3. ✨ Add `getAllEntries()` convenience method
4. ✨ Deduplicate results internally
5. ✨ Consistent return types across methods
6. ✨ Better TypeScript type definitions
7. ✨ Comprehensive API documentation

---

## Change Log

| Date | Version | Change |
|------|---------|--------|
| 2026-01-28 | v0.5.9 | Initial documentation of timeline() label limitation |
| 2026-01-28 | v0.5.9 | Documented find() query patterns and workarounds |
| 2026-01-28 | v0.5.2 | Documented schema drift and version pinning |

---

*This document should be updated whenever new SDK behaviors are discovered. Store significant findings in memvid with label "sdk-knowledge".*
