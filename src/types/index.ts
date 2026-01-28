/**
 * Type definitions for Memvid Agent Memory Extension
 * @module types
 */

/**
 * Represents a single memory entry to be stored
 */
export interface MemoryEntry {
  /** Brief title for the memory entry */
  title: string;
  /** The content to store in memory */
  content: string;
  /** Category label for organization (e.g., 'user-preference', 'decision', 'context') */
  label?: string;
  /** Optional tags for better searchability */
  tags?: string[];
  /** Additional metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Represents a stored memory entry with additional system fields
 */
export interface StoredMemoryEntry extends MemoryEntry {
  /** Unique frame ID assigned by Memvid */
  frameId: string;
  /** ISO timestamp when the entry was created */
  createdAt: string;
}

/**
 * Options for search operations
 */
export interface SearchOptions {
  /** Maximum number of results to return (default: 10) */
  limit?: number;
  /** Filter results by label */
  label?: string;
  /** Search mode: 'lex' (keyword), 'sem' (semantic), or 'auto' */
  mode?: 'lex' | 'sem' | 'auto';
  /** Number of characters for result snippets */
  snippetChars?: number;
}

/**
 * Represents a single search result hit
 */
export interface SearchHit {
  /** Frame ID of the matched entry */
  frameId: string;
  /** Title of the matched entry */
  title: string;
  /** Relevance score */
  score: number;
  /** Text snippet with matched content */
  snippet: string;
  /** Label of the matched entry */
  label?: string;
  /** Metadata of the matched entry */
  metadata?: Record<string, unknown>;
}

/**
 * Result of a search operation
 */
export interface SearchResult {
  /** Array of matching entries */
  hits: SearchHit[];
  /** Total number of potential matches */
  totalHits: number;
  /** Time taken for the search in milliseconds */
  searchTimeMs: number;
}

/**
 * Options for RAG (Retrieval Augmented Generation) queries
 */
export interface AskOptions {
  /** Number of memory entries to use as context (default: 5) */
  contextLimit?: number;
  /** LLM model to use for synthesis (e.g., 'openai:gpt-4o-mini') */
  model?: string;
  /** If true, return only context without LLM synthesis */
  contextOnly?: boolean;
  /** System prompt for LLM */
  systemPrompt?: string;
}

/**
 * Result of a RAG query
 */
export interface AskResult {
  /** Synthesized answer text */
  text: string;
  /** Context entries used for the answer */
  context?: SearchHit[];
  /** Model used for synthesis */
  model?: string;
}

/**
 * Statistics about the memory store
 */
export interface MemoryStats {
  /** Total number of stored entries */
  frameCount: number;
  /** Total size in bytes */
  sizeBytes: number;
  /** Human-readable size */
  sizeFormatted: string;
  /** List of unique labels with counts */
  labels: Record<string, number>;
  /** Timestamp of the oldest entry */
  oldestEntry?: string;
  /** Timestamp of the newest entry */
  newestEntry?: string;
}

/**
 * Represents an entry in the timeline view
 */
export interface TimelineEntry {
  /** Frame ID */
  frameId: string;
  /** Title */
  title: string;
  /** Label/category */
  label?: string;
  /** Creation timestamp */
  createdAt: string;
  /** Preview snippet of content */
  preview: string;
}

/**
 * Configuration settings for the extension
 */
export interface ExtensionConfig {
  /** Custom path to memory file */
  memoryFilePath: string;
  /** Embedding provider */
  embeddingProvider: 'none' | 'local' | 'openai' | 'azureOpenai' | 'ollama' | 'cohere' | 'voyage';
  /** Auto-create memory file if not exists */
  autoCreateMemory: boolean;
  /** Enable semantic search */
  enableSemanticSearch: boolean;
  /** Default search result limit */
  defaultSearchLimit: number;
}

/**
 * OpenAI configuration settings
 */
export interface OpenAIConfig {
  /** API Key */
  apiKey: string;
  /** Base URL for API */
  baseUrl: string;
  /** Embedding model */
  model: string;
}

/**
 * Azure OpenAI configuration settings
 */
export interface AzureOpenAIConfig {
  /** Azure endpoint URL */
  endpoint: string;
  /** API Key */
  apiKey: string;
  /** Deployment name */
  deploymentName: string;
  /** API version */
  apiVersion: string;
}

/**
 * Ollama configuration settings
 */
export interface OllamaConfig {
  /** Ollama server URL */
  baseUrl: string;
  /** Embedding model */
  model: string;
}

/**
 * Complete embedding configuration
 */
export interface EmbeddingConfig {
  provider: ExtensionConfig['embeddingProvider'];
  openai?: OpenAIConfig;
  azureOpenai?: AzureOpenAIConfig;
  ollama?: OllamaConfig;
}

/**
 * LLM provider type for answer generation
 */
export type LlmProviderType = 'none' | 'copilot' | 'openai' | 'azureOpenai' | 'ollama';

/**
 * OpenAI LLM configuration settings
 */
export interface OpenAILlmConfig {
  /** API Key */
  apiKey: string;
  /** Base URL for API */
  baseUrl: string;
  /** Chat model */
  model: string;
  /** Max tokens for response */
  maxTokens: number;
  /** Temperature for generation */
  temperature: number;
}

/**
 * Azure OpenAI LLM configuration settings
 */
export interface AzureOpenAILlmConfig {
  /** Azure endpoint URL */
  endpoint: string;
  /** API Key */
  apiKey: string;
  /** Deployment name for chat model */
  deploymentName: string;
  /** API version */
  apiVersion: string;
  /** Max tokens for response */
  maxTokens: number;
  /** Temperature for generation */
  temperature: number;
}

/**
 * Ollama LLM configuration settings
 */
export interface OllamaLlmConfig {
  /** Ollama server URL */
  baseUrl: string;
  /** Chat model */
  model: string;
  /** Max tokens for response */
  maxTokens: number;
  /** Temperature for generation */
  temperature: number;
}

/**
 * Complete LLM configuration for answer generation
 */
export interface LlmConfig {
  provider: LlmProviderType;
  openai?: OpenAILlmConfig;
  azureOpenai?: AzureOpenAILlmConfig;
  ollama?: OllamaLlmConfig;
}

/**
 * MCP Tool input schema for store operation
 */
export interface StoreToolInput {
  title: string;
  content: string;
  label?: string;
  tags?: string[];
}

/**
 * MCP Tool input schema for search operation
 */
export interface SearchToolInput {
  query: string;
  limit?: number;
  label?: string;
}

/**
 * MCP Tool input schema for ask operation
 */
export interface AskToolInput {
  question: string;
  contextLimit?: number;
}

/**
 * MCP Tool input schema for timeline operation
 */
export interface TimelineToolInput {
  limit?: number;
}

/**
 * Relationship types for memory links
 */
export type MemoryRelationshipType = 
  | 'supersedes' 
  | 'contradicts' 
  | 'elaborates' 
  | 'supports' 
  | 'answers' 
  | 'asks';

/**
 * MCP Tool input schema for link operation
 */
export interface LinkToolInput {
  sourceId: number;
  targetId: number;
  relationship: MemoryRelationshipType;
  note?: string;
}

/**
 * MCP Tool input schema for graph operation
 */
export interface GraphToolInput {
  frameId?: number;
  query?: string;
  relationship?: string;
  depth?: number;
}

/**
 * MCP Tool input schema for traverse operation
 */
export interface TraverseToolInput {
  startId: number;
  relationship?: string;
  direction?: 'forward' | 'backward' | 'both';
  maxDepth?: number;
}

/**
 * MCP Tool input schema for compare operation
 */
export interface CompareToolInput {
  firstId: number;
  secondId: number;
  aspects?: string[];
}

/**
 * MCP Tool input schema for validate operation
 */
export interface ValidateToolInput {
  frameId?: number;
  topic?: string;
  againstContext: string;
}

/**
 * MCP Tool input schema for diff operation
 */
export interface DiffToolInput {
  topic: string;
  fromDate?: string;
  toDate?: string;
}

/**
 * MCP Tool input schema for synthesize operation
 */
export interface SynthesizeToolInput {
  topics: string[];
  question?: string;
  includeFrameIds?: number[];
}

/**
 * MCP Tool input schema for patterns operation
 */
export interface PatternsToolInput {
  scope?: string;
  patternType?: 'frequency' | 'relationships' | 'evolution' | 'gaps';
  minOccurrences?: number;
}

/**
 * MCP Tool input schema for meta_analyze operation
 */
export interface MetaAnalyzeToolInput {
  timeframe?: 'session' | 'week' | 'all';
  aspect?: 'velocity' | 'domains' | 'methods' | 'quality';
}

/**
 * MCP Tool input schema for deprecate operation
 */
export interface DeprecateToolInput {
  frameId: number;
  reason: string;
  supersededBy?: number;
}

/**
 * MCP Tool input schema for supersede operation
 */
export interface SupersedeToolInput {
  originalId: number;
  newMemory: StoreToolInput;
  evolutionNote: string;
}

/**
 * MCP Tool input schema for annotate operation
 */
export interface AnnotateToolInput {
  frameId: number;
  annotation: string;
  annotationType: 'clarification' | 'correction' | 'context' | 'question';
}

/**
 * MCP Tool input schema for introspect operation
 */
export interface IntrospectToolInput {
  scope?: string;
  checkType?: 'contradictions' | 'gaps' | 'stale' | 'all';
}

/**
 * MCP Tool input schema for curiosity operation
 */
export interface CuriosityToolInput {
  topic?: string;
  limit?: number;
}

/**
 * MCP Tool input schema for digest operation
 */
export interface DigestToolInput {
  topic: string;
  createSynthesis?: boolean;
}

/**
 * MCP Tool input schema for similar operation
 */
export interface SimilarToolInput {
  frameId: number;
  limit?: number;
  threshold?: number;
}

/**
 * MCP Tool input schema for update operation
 */
export interface UpdateToolInput {
  frameId: number;
  title?: string;
  content?: string;
  tags?: string[];
  note: string;
  supersede?: boolean;
}

/**
 * Represents a memory link (relationship between memories)
 */
export interface MemoryLink {
  /** Unique frame ID of the link itself */
  linkId: string;
  /** Source memory frame ID */
  sourceId: number;
  /** Target memory frame ID */
  targetId: number;
  /** Type of relationship */
  relationship: MemoryRelationshipType;
  /** Optional note about the relationship */
  note?: string;
  /** When the link was created */
  createdAt: string;
}

/**
 * MCP Tool response content
 */
export interface McpToolResponse {
  content: Array<{
    type: 'text' | 'image' | 'resource';
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}
