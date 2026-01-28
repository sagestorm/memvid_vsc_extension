/**
 * MCP Tool Schemas - JSON Schema definitions for all MCP tools
 * @module tools/schemas
 */

/**
 * Schema for the memvid_store tool
 */
export const storeToolSchema = {
  name: 'memvid_store',
  description: 'Store information in the agent\'s persistent memory for later retrieval. Use this to remember important context, decisions, user preferences, code patterns, or any information that should persist across sessions.',
  inputSchema: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'A brief, descriptive title for the memory entry (e.g., "User prefers dark mode", "Project uses React 18")',
      },
      content: {
        type: 'string',
        description: 'The detailed content to store in memory. Be specific and include relevant context.',
      },
      label: {
        type: 'string',
        description: 'Category label for organization. Common labels: user-preference, decision, context, code-pattern, project-info, error-solution',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional tags for better searchability (e.g., ["typescript", "react", "performance"])',
      },
    },
    required: ['title', 'content'],
  },
};

/**
 * Schema for the memvid_search tool
 */
export const searchToolSchema = {
  name: 'memvid_search',
  description: 'Search the agent\'s memory using keywords. Returns relevant memory entries matching the search query. Use this to recall specific information that was previously stored.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'The search query - keywords or phrases to find in memory',
      },
      limit: {
        type: 'number',
        description: 'Maximum number of results to return (default: 10)',
      },
      label: {
        type: 'string',
        description: 'Optional: filter results by label (e.g., "user-preference", "decision")',
      },
    },
    required: ['query'],
  },
};

/**
 * Schema for the memvid_ask tool
 */
export const askToolSchema = {
  name: 'memvid_ask',
  description: 'Ask a natural language question about the agent\'s stored memories. Uses RAG (Retrieval Augmented Generation) to synthesize an answer from relevant memory entries. Best for complex queries that require understanding context.',
  inputSchema: {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'The question to ask about stored memories (e.g., "What are the user\'s coding preferences?", "What decisions were made about the database?")',
      },
      contextLimit: {
        type: 'number',
        description: 'Number of memory entries to use as context for answering (default: 5)',
      },
    },
    required: ['question'],
  },
};

/**
 * Schema for the memvid_timeline tool
 */
export const timelineToolSchema = {
  name: 'memvid_timeline',
  description: 'Retrieve recent memory entries in chronological order. Useful for understanding recent context, reviewing what was discussed, or getting a history of stored information.',
  inputSchema: {
    type: 'object',
    properties: {
      limit: {
        type: 'number',
        description: 'Maximum number of entries to return (default: 20)',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_stats tool
 */
export const statsToolSchema = {
  name: 'memvid_stats',
  description: 'Get statistics about the agent\'s memory, including total number of entries, storage size, and available labels. Useful for understanding the current state of the memory.',
  inputSchema: {
    type: 'object',
    properties: {},
    required: [],
  },
};

/**
 * Schema for the memvid_link tool
 */
export const linkToolSchema = {
  name: 'memvid_link',
  description: 'Create an explicit relationship between two memories. Use this to build knowledge graphs showing how memories connect - what supersedes what, what contradicts what, what elaborates on what.',
  inputSchema: {
    type: 'object',
    properties: {
      sourceId: {
        type: 'number',
        description: 'Frame ID of the source memory (the memory making the connection)',
      },
      targetId: {
        type: 'number',
        description: 'Frame ID of the target memory (the memory being connected to)',
      },
      relationship: {
        type: 'string',
        enum: ['supersedes', 'contradicts', 'elaborates', 'supports', 'answers', 'asks'],
        description: 'Type of relationship: supersedes (replaces), contradicts (conflicts with), elaborates (expands on), supports (agrees with), answers (responds to question), asks (poses question about)',
      },
      note: {
        type: 'string',
        description: 'Optional explanation of why this relationship exists',
      },
    },
    required: ['sourceId', 'targetId', 'relationship'],
  },
};

/**
 * Schema for the memvid_graph tool
 */
export const graphToolSchema = {
  name: 'memvid_graph',
  description: 'Query the knowledge graph structure of memories. Find what memories connect to a specific memory, or search for memories and show their connections.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Optional: specific memory to show connections for',
      },
      query: {
        type: 'string',
        description: 'Optional: search for memories matching this query and show their connections',
      },
      relationship: {
        type: 'string',
        description: 'Optional: filter to specific relationship type (supersedes, contradicts, etc.)',
      },
      depth: {
        type: 'number',
        description: 'How many relationship hops to traverse (default: 1)',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_traverse tool
 */ 
export const traverseToolSchema = {
  name: 'memvid_traverse',
  description: 'Navigate relationship chains through the knowledge graph. Follow connections from a starting memory to see chains of related insights.',
  inputSchema: {
    type: 'object',
    properties: {
      startId: {
        type: 'number',
        description: 'Frame ID of the memory to start traversal from',
      },
      relationship: {
        type: 'string',
        description: 'Optional: follow only this type of relationship',
      },
      direction: {
        type: 'string',
        enum: ['forward', 'backward', 'both'],
        description: 'Direction to traverse: forward (this memory links to...), backward (what links to this memory), both (all connections)',
      },
      maxDepth: {
        type: 'number',  
        description: 'Maximum number of hops to traverse (default: 3)',
      },
    },
    required: ['startId'],
  },
};

/**
 * Schema for the memvid_compare tool
 */
export const compareToolSchema = {
  name: 'memvid_compare',
  description: 'Compare two memories side-by-side to identify similarities, differences, and relationships. Useful for understanding how knowledge has evolved or detecting contradictions.',
  inputSchema: {
    type: 'object',
    properties: {
      firstId: {
        type: 'number',
        description: 'Frame ID of the first memory to compare',
      },
      secondId: {
        type: 'number',
        description: 'Frame ID of the second memory to compare',
      },
      aspects: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional: specific aspects to compare (e.g., ["approach", "outcome", "context"])',
      },
    },
    required: ['firstId', 'secondId'],
  },
};

/**
 * Schema for the memvid_similar tool
 */
export const similarToolSchema = {
  name: 'memvid_similar',
  description: 'Find memories similar to a given one. Useful for discovering related knowledge, detecting duplicates, or finding patterns across memories.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Frame ID of the memory to find similar entries for',
      },
      limit: {
        type: 'number',
        description: 'Maximum number of similar memories to return (default: 5)',
      },
      threshold: {
        type: 'number',
        description: 'Minimum similarity score (0-1) to include results (default: 0.3)',
      },
    },
    required: ['frameId'],
  },
};

/**
 * Schema for the memvid_update tool
 */
export const updateToolSchema = {
  name: 'memvid_update',
  description: 'Create an updated version of a memory entry. Preserves append-only architecture by storing update as new entry with "supersedes" link to original. Use when knowledge evolves or errors need correction.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Frame ID of the memory to update',
      },
      title: {
        type: 'string',
        description: 'Optional: new title (if omitted, keeps original)',
      },
      content: {
        type: 'string',
        description: 'Optional: new content (if omitted, keeps original)',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional: new tags (if omitted, keeps original)',
      },
      note: {
        type: 'string',
        description: 'Required: explanation of what changed and why',
      },
      supersede: {
        type: 'boolean',
        description: 'If true, creates "supersedes" link marking original as outdated (default: true)',
      },
    },
    required: ['frameId', 'note'],
  },
};

/**
 * Schema for the memvid_validate tool
 */
export const validateToolSchema = {
  name: 'memvid_validate',
  description: 'Check if memories are still current by validating against new information. Detects if stored knowledge is outdated or conflicts with new context.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Optional: specific memory to validate',
      },
      topic: {
        type: 'string',
        description: 'Optional: validate all memories on a specific topic',
      },
      againstContext: {
        type: 'string',
        description: 'New information to validate against',
      },
    },
    required: ['againstContext'],
  },
};

/**
 * Schema for the memvid_diff tool
 */
export const diffToolSchema = {
  name: 'memvid_diff',
  description: 'Show how understanding of a topic has evolved over time. Traces changes in knowledge across memory timeline.',
  inputSchema: {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        description: 'The concept or topic to trace evolution for',
      },
      fromDate: {
        type: 'string',
        description: 'Optional: ISO date to start from',
      },
      toDate: {
        type: 'string',
        description: 'Optional: ISO date to end at',
      },
    },
    required: ['topic'],
  },
};

/**
 * Schema for the memvid_synthesize tool
 */
export const synthesizeToolSchema = {
  name: 'memvid_synthesize',
  description: 'Generate new insights by combining multiple memories. Uses LLM to synthesize understanding across different contexts.',
  inputSchema: {
    type: 'object',
    properties: {
      topics: {
        type: 'array',
        items: { type: 'string' },
        description: 'Concepts to synthesize',
      },
      question: {
        type: 'string',
        description: 'Optional: specific synthesis goal or question',
      },
      includeFrameIds: {
        type: 'array',
        items: { type: 'number' },
        description: 'Optional: specific memories to include',
      },
    },
    required: ['topics'],
  },
};

/**
 * Schema for the memvid_patterns tool
 */
export const patternsToolSchema = {
  name: 'memvid_patterns',
  description: 'Surface emergent patterns across memory corpus. Find recurring themes, relationships, or knowledge gaps.',
  inputSchema: {
    type: 'object',
    properties: {
      scope: {
        type: 'string',
        description: 'Optional: limit to specific topic or label',
      },
      patternType: {
        type: 'string',
        enum: ['frequency', 'relationships', 'evolution', 'gaps'],
        description: 'Type of pattern to detect',
      },
      minOccurrences: {
        type: 'number',
        description: 'Minimum occurrences to consider a pattern (default: 2)',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_meta_analyze tool
 */
export const metaAnalyzeToolSchema = {
  name: 'memvid_meta_analyze',
  description: 'Analyze how learning itself happens. Provides meta-insights about the learning process, knowledge velocity, and quality.',
  inputSchema: {
    type: 'object',
    properties: {
      timeframe: {
        type: 'string',
        enum: ['session', 'week', 'all'],
        description: 'Time period to analyze',
      },
      aspect: {
        type: 'string',
        enum: ['velocity', 'domains', 'methods', 'quality'],
        description: 'Aspect of learning to analyze',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_deprecate tool
 */
export const deprecateToolSchema = {
  name: 'memvid_deprecate',
  description: 'Mark a memory as outdated (soft delete). Creates deprecation link while preserving original entry. Deprecated memories are flagged in search results.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Frame ID of memory to deprecate',
      },
      reason: {
        type: 'string',
        description: 'Why this memory is being deprecated',
      },
      supersededBy: {
        type: 'number',
        description: 'Optional: Frame ID of replacement memory',
      },
    },
    required: ['frameId', 'reason'],
  },
};

/**
 * Schema for the memvid_supersede tool
 */
export const supersedeToolSchema = {
  name: 'memvid_supersede',
  description: 'Replace understanding with evolved version. Stores new memory and automatically creates supersedes link to original, deprecating the old version.',
  inputSchema: {
    type: 'object',
    properties: {
      originalId: {
        type: 'number',
        description: 'Frame ID of memory being superseded',
      },
      newMemory: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          content: { type: 'string' },
          label: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'content'],
        description: 'The replacement memory',
      },
      evolutionNote: {
        type: 'string',
        description: 'What changed and why',
      },
    },
    required: ['originalId', 'newMemory', 'evolutionNote'],
  },
};

/**
 * Schema for the memvid_annotate tool
 */
export const annotateToolSchema = {
  name: 'memvid_annotate',
  description: 'Add meta-commentary to existing memory. Creates annotation entry linked to original, displayed when original is retrieved.',
  inputSchema: {
    type: 'object',
    properties: {
      frameId: {
        type: 'number',
        description: 'Frame ID of memory to annotate',
      },
      annotation: {
        type: 'string',
        description: 'The commentary to add',
      },
      annotationType: {
        type: 'string',
        enum: ['clarification', 'correction', 'context', 'question'],
        description: 'Type of annotation',
      },
    },
    required: ['frameId', 'annotation', 'annotationType'],
  },
};

/**
 * Schema for the memvid_introspect tool
 */
export const introspectToolSchema = {
  name: 'memvid_introspect',
  description: 'Find contradictions, inconsistencies, or knowledge gaps in memory. Analyzes corpus for issues that need attention.',
  inputSchema: {
    type: 'object',
    properties: {
      scope: {
        type: 'string',
        description: 'Optional: limit analysis to specific topic',
      },
      checkType: {
        type: 'string',
        enum: ['contradictions', 'gaps', 'stale', 'all'],
        description: 'Type of issues to check for',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_curiosity tool
 */
export const curiosityToolSchema = {
  name: 'memvid_curiosity',
  description: 'Surface questions generated by knowledge gaps. Analyzes memory to identify what should be explored next.',
  inputSchema: {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        description: 'Optional: focus area for questions',
      },
      limit: {
        type: 'number',
        description: 'Maximum number of questions to generate (default: 10)',
      },
    },
    required: [],
  },
};

/**
 * Schema for the memvid_digest tool
 */
export const digestToolSchema = {
  name: 'memvid_digest',
  description: 'Consolidate related memories into synthesis. Optionally stores consolidated understanding as new memory with source links.',
  inputSchema: {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        description: 'Topic to consolidate',
      },
      createSynthesis: {
        type: 'boolean',
        description: 'If true, stores result as new memory (default: false)',
      },
    },
    required: ['topic'],
  },
};

/**
 * All available tool schemas
 */
export const allToolSchemas = [
  storeToolSchema,
  searchToolSchema,
  askToolSchema,
  timelineToolSchema,
  statsToolSchema,
  linkToolSchema,
  graphToolSchema,
  traverseToolSchema,
  compareToolSchema,
  similarToolSchema,
  updateToolSchema,
  validateToolSchema,
  diffToolSchema,
  synthesizeToolSchema,
  patternsToolSchema,
  metaAnalyzeToolSchema,
  deprecateToolSchema,
  supersedeToolSchema,
  annotateToolSchema,
  introspectToolSchema,
  curiosityToolSchema,
  digestToolSchema,
];

/** Tool schema type */
export type ToolSchema = typeof storeToolSchema | typeof searchToolSchema | typeof askToolSchema | typeof timelineToolSchema | typeof statsToolSchema;

/**
 * Get a tool schema by name
 * @param name - Tool name
 * @returns Tool schema or undefined
 */
export function getToolSchema(name: string): ToolSchema | undefined {
  return allToolSchemas.find(schema => schema.name === name) as ToolSchema | undefined;
}
