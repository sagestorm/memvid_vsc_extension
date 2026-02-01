/**
 * Memory Manager - Core wrapper for Memvid SDK operations
 * Provides a singleton interface for memory operations
 * @module memoryManager
 */

import * as fs from 'fs';
import * as path from 'path';
import type {
  MemoryEntry,
  StoredMemoryEntry,
  SearchOptions,
  SearchResult,
  SearchHit,
  AskOptions,
  AskResult,
  MemoryStats,
  TimelineEntry,
  EmbeddingConfig,
} from './types/index.js';
import {
  MemoryNotInitializedError,
  MemoryFileError,
  StoreError,
  SearchError,
  AskError,
  mapMemvidError,
} from './errors.js';

// Dynamic import for Memvid SDK (ESM module)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let memvidSdk: any = null;

/**
 * Lazy load the Memvid SDK
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getMemvidSdk(): Promise<any> {
  if (!memvidSdk) {
    memvidSdk = await import('@memvid/sdk');
  }
  return memvidSdk;
}

/**
 * Build embedder configuration for Memvid SDK based on embedding config
 * @param config - Embedding configuration
 * @returns Embedder configuration object for Memvid SDK, or undefined if no embedder
 */
function buildEmbedderConfig(config?: EmbeddingConfig): Record<string, unknown> | undefined {
  if (!config || config.provider === 'none') {
    return undefined;
  }

  switch (config.provider) {
    case 'openai':
      if (!config.openai?.apiKey) {
        console.warn('[MemoryManager] OpenAI API key not configured');
        return undefined;
      }
      return {
        type: 'openai',
        apiKey: config.openai.apiKey,
        baseUrl: config.openai.baseUrl || 'https://api.openai.com/v1',
        model: config.openai.model || 'text-embedding-3-small',
      };

    case 'azureOpenai':
      if (!config.azureOpenai?.endpoint || !config.azureOpenai?.apiKey || !config.azureOpenai?.deploymentName) {
        console.warn('[MemoryManager] Azure OpenAI configuration incomplete');
        return undefined;
      }
      return {
        type: 'azure-openai',
        endpoint: config.azureOpenai.endpoint,
        apiKey: config.azureOpenai.apiKey,
        deploymentName: config.azureOpenai.deploymentName,
        apiVersion: config.azureOpenai.apiVersion || '2024-02-01',
      };

    case 'ollama':
      return {
        type: 'ollama',
        baseUrl: config.ollama?.baseUrl || 'http://localhost:11434',
        model: config.ollama?.model || 'nomic-embed-text',
      };

    default:
      return undefined;
  }
}

/**
 * Memory Manager class - singleton wrapper for Memvid operations
 */
export class MemoryManager {
  private static instance: MemoryManager | null = null;
  private memory: unknown = null;
  private memoryPath: string = '';
  private isInitialized: boolean = false;
  private embeddingConfig?: EmbeddingConfig;

  private constructor() {}

  /**
   * Get the singleton instance of MemoryManager
   */
  public static getInstance(): MemoryManager {
    if (!MemoryManager.instance) {
      MemoryManager.instance = new MemoryManager();
    }
    return MemoryManager.instance;
  }

  /**
   * Reset the singleton instance (for testing)
   */
  public static resetInstance(): void {
    if (MemoryManager.instance) {
      MemoryManager.instance.close().catch(() => {});
      MemoryManager.instance = null;
    }
  }

  /**
   * Check if memory is initialized
   */
  public get initialized(): boolean {
    return this.isInitialized;
  }

  /**
   * Get the current memory file path
   */
  public get path(): string {
    return this.memoryPath;
  }

  /**
   * Get the current embedding provider
   */
  public get embeddingProvider(): string {
    return this.embeddingConfig?.provider || 'none';
  }

  /**
   * Initialize the memory manager with a file path
   * Creates the memory file if it doesn't exist and autoCreate is true
   * 
   * @param memoryFilePath - Path to the .mv2 memory file
   * @param autoCreate - Whether to create the file if it doesn't exist
   * @param embeddingConfig - Optional embedding configuration for semantic search
   */
  public async initialize(
    memoryFilePath: string, 
    autoCreate: boolean = true,
    embeddingConfig?: EmbeddingConfig
  ): Promise<void> {
    if (this.isInitialized && this.memoryPath === memoryFilePath) {
      return; // Already initialized with same path
    }

    // Close existing memory if open
    if (this.isInitialized) {
      await this.close();
    }

    this.memoryPath = memoryFilePath;
    this.embeddingConfig = embeddingConfig;

    try {
      // Ensure directory exists
      const dir = path.dirname(memoryFilePath);
      if (!fs.existsSync(dir)) {
        if (autoCreate) {
          fs.mkdirSync(dir, { recursive: true });
        } else {
          throw new MemoryFileError(`Directory does not exist: ${dir}`);
        }
      }

      const sdk = await getMemvidSdk();
      const fileExists = fs.existsSync(memoryFilePath);
      const embedderConfig = buildEmbedderConfig(embeddingConfig);

      // Build SDK options
      const sdkOptions: Record<string, unknown> = {
        mode: fileExists ? 'open' : 'create',
      };

      // Add embedder configuration if available
      if (embedderConfig) {
        sdkOptions.embedder = embedderConfig;
        console.log(`[MemoryManager] Using embedding provider: ${embeddingConfig?.provider}`);
      } else {
        console.log('[MemoryManager] No embedding provider configured, using BM25 search only');
      }

      if (fileExists) {
        // Open existing file
        this.memory = await sdk.use('basic', memoryFilePath, sdkOptions);
      } else if (autoCreate) {
        // Create new file with options
        if (embedderConfig) {
          this.memory = await sdk.create(memoryFilePath, { embedder: embedderConfig });
        } else {
          this.memory = await sdk.create(memoryFilePath);
        }
      } else {
        throw new MemoryFileError(`Memory file does not exist: ${memoryFilePath}`);
      }

      this.isInitialized = true;
      console.log(`[MemoryManager] Initialized with file: ${memoryFilePath}`);
    } catch (error) {
      this.isInitialized = false;
      this.memory = null;
      throw mapMemvidError(error);
    }
  }

  /**
   * Ensure memory is initialized before operations
   */
  private ensureInitialized(): void {
    if (!this.isInitialized || !this.memory) {
      throw new MemoryNotInitializedError();
    }
  }

  /**
   * Store a new entry in memory
   * 
   * @param entry - The memory entry to store
   * @returns The stored entry with assigned frameId
   */
  public async store(entry: MemoryEntry): Promise<StoredMemoryEntry> {
    this.ensureInitialized();

    try {
      const mv = this.memory as {
        put: (doc: unknown) => Promise<string>;
      };

      const createdAt = new Date().toISOString();
      
      const frameId = await mv.put({
        title: entry.title,
        label: entry.label || 'general',
        text: entry.content,
        tags: entry.tags || [],
        metadata: {
          ...entry.metadata,
          createdAt,
        },
      });

      console.log(`[MemoryManager] Stored entry: ${entry.title} (${frameId})`);

      return {
        ...entry,
        frameId,
        createdAt,
      };
    } catch (error) {
      throw new StoreError(`Failed to store entry: ${(error as Error).message}`);
    }
  }

  /**
   * Store multiple entries in batch
   * 
   * @param entries - Array of memory entries to store
   * @returns Array of stored entries with assigned frameIds
   */
  public async storeMany(entries: MemoryEntry[]): Promise<StoredMemoryEntry[]> {
    this.ensureInitialized();

    try {
      const mv = this.memory as {
        putMany: (docs: unknown[]) => Promise<string[]>;
      };

      const createdAt = new Date().toISOString();
      
      const docs = entries.map(entry => ({
        title: entry.title,
        label: entry.label || 'general',
        text: entry.content,
        tags: entry.tags || [],
        metadata: {
          ...entry.metadata,
          createdAt,
        },
      }));

      const frameIds = await mv.putMany(docs);

      console.log(`[MemoryManager] Stored ${frameIds.length} entries in batch`);

      return entries.map((entry, index) => ({
        ...entry,
        frameId: frameIds[index],
        createdAt,
      }));
    } catch (error) {
      throw new StoreError(`Failed to store entries in batch: ${(error as Error).message}`);
    }
  }

  /**
   * Extract meaningful keywords from a query (removes stopwords)
   * Supports German and English stopwords
   */
  private extractKeywords(query: string): string[] {
    // German and English stopwords
    const stopwords = new Set([
      // German
      'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'einem', 'einen',
      'und', 'oder', 'aber', 'wenn', 'weil', 'dass', 'als', 'auch', 'noch', 'schon',
      'ist', 'sind', 'war', 'waren', 'wird', 'werden', 'hat', 'haben', 'hatte', 'hatten',
      'kann', 'können', 'konnte', 'konnten', 'muss', 'müssen', 'soll', 'sollen',
      'was', 'wer', 'wie', 'wo', 'wann', 'warum', 'welche', 'welcher', 'welches',
      'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'mein', 'dein', 'sein', 'ihr',
      'nicht', 'kein', 'keine', 'keiner', 'nur', 'sehr', 'mehr', 'viel', 'alle', 'alles',
      'für', 'mit', 'bei', 'von', 'zu', 'nach', 'aus', 'über', 'unter', 'zwischen',
      'durch', 'gegen', 'ohne', 'um', 'an', 'auf', 'in', 'vor', 'hinter', 'neben',
      // English
      'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
      'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
      'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those',
      'i', 'you', 'he', 'she', 'it', 'we', 'they', 'my', 'your', 'his', 'her', 'its',
      'and', 'or', 'but', 'if', 'because', 'as', 'while', 'of', 'at', 'by', 'for',
      'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before',
      'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off',
      'can', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some',
      'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
    ]);

    // Extract words, filter stopwords and short words
    const words = query
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ') // Keep letters and numbers (Unicode-aware)
      .split(/\s+/)
      .filter(word => word.length > 2 && !stopwords.has(word));

    return [...new Set(words)]; // Remove duplicates
  }

  /**
   * Search memory by query
   * Uses keyword extraction and fallback strategy for better results
   * 
   * @param query - Search query string
   * @param options - Search options
   * @returns Search results with hits
   */
  public async search(query: string, options: SearchOptions = {}): Promise<SearchResult> {
    this.ensureInitialized();

    const startTime = Date.now();

    try {
      const mv = this.memory as {
        find: (query: string, options?: unknown) => Promise<{
          hits: Array<{
            frameId?: string;
            title?: string;
            score?: number;
            snippet?: string;
            label?: string;
            metadata?: Record<string, unknown>;
          }>;
        }>;
      };

      const searchOptions = {
        k: options.limit || 10,
        mode: options.mode || 'auto',
        snippetChars: options.snippetChars || 240,
      };

      // Try original query first (wrap in try-catch for lexical index errors)
      let result: {
        hits?: Array<Record<string, unknown>>;
      } = { hits: [] };
      
      try {
        result = await mv.find(query, searchOptions);
        console.log(`[MemoryManager] Search "${query.substring(0, 50)}..." returned ${result.hits?.length || 0} results`);
      } catch (initialError) {
        console.log(`[MemoryManager] Initial search failed (${(initialError as Error).message}), trying fallback strategies`);
        result = { hits: [] };
      }

      // If no results, try with extracted keywords (fallback strategies)
      if (!result.hits || result.hits.length === 0) {
        const keywords = this.extractKeywords(query);
        console.log(`[MemoryManager] Fallback: extracted keywords: ${keywords.join(', ')}`);
        
        if (keywords.length > 0) {
          // Try OR query with keywords (requires lexical indexing)
          try {
            const orQuery = keywords.join(' OR ');
            result = await mv.find(orQuery, searchOptions);
            console.log(`[MemoryManager] OR query "${orQuery}" returned ${result.hits?.length || 0} results`);
          } catch (orError) {
            // Lexical index not enabled - fall back to individual keyword search
            console.log(`[MemoryManager] OR query failed (lexical index disabled), trying individual keywords`);
          }
          
          // If still no results, try each keyword individually
          if (!result.hits || result.hits.length === 0) {
            for (const keyword of keywords) {
              result = await mv.find(keyword, searchOptions);
              if (result.hits && result.hits.length > 0) {
                console.log(`[MemoryManager] Single keyword "${keyword}" returned ${result.hits.length} results`);
                break;
              }
            }
          }
        }
      }

      const hits: SearchHit[] = (result.hits || []).map((hit: Record<string, unknown>) => ({
        frameId: String(hit.frame_id || hit.frameId || hit.id || ''),
        title: String(hit.title || ''),
        score: Number(hit.score) || 0,
        snippet: String(hit.snippet || ''),
        label: ((hit.labels as string[]) || [])[0], // SDK returns labels as array
        metadata: hit.metadata as Record<string, unknown> | undefined,
      }));

      // Deduplicate by frameId (SDK sometimes returns duplicates)
      const seenIds = new Set<string>();
      const uniqueHits = hits.filter(hit => {
        if (seenIds.has(hit.frameId)) {
          return false;
        }
        seenIds.add(hit.frameId);
        return true;
      });

      // Filter by label if specified
      const filteredHits = options.label 
        ? uniqueHits.filter(hit => hit.label === options.label)
        : uniqueHits;

      const searchTimeMs = Date.now() - startTime;
      console.log(`[MemoryManager] Final search returned ${filteredHits.length} results in ${searchTimeMs}ms`);

      return {
        hits: filteredHits,
        totalHits: filteredHits.length,
        searchTimeMs,
      };
    } catch (error) {
      throw new SearchError(`Search failed: ${(error as Error).message}`);
    }
  }

  /**
   * Ask a question using RAG (Retrieval Augmented Generation)
   * 
   * @param question - The question to ask
   * @param options - RAG options
   * @returns The synthesized answer
   */
  public async ask(question: string, options: AskOptions = {}): Promise<AskResult> {
    this.ensureInitialized();

    try {
      const mv = this.memory as {
        ask: (question: string, options?: unknown) => Promise<{
          text: string;
          context?: Array<{
            frameId?: string;
            title?: string;
            score?: number;
            snippet?: string;
          }>;
        }>;
      };

      const result = await mv.ask(question, {
        k: options.contextLimit || 5,
        model: options.model,
        contextOnly: options.contextOnly || false,
      });

      console.log(`[MemoryManager] RAG query: "${question.substring(0, 50)}..."`);

      return {
        text: result.text,
        context: result.context?.map(c => ({
          frameId: c.frameId || '',
          title: c.title || '',
          score: c.score || 0,
          snippet: c.snippet || '',
        })),
        model: options.model,
      };
    } catch (error) {
      throw new AskError(`RAG query failed: ${(error as Error).message}`);
    }
  }

  /**   * Get a memory entry by its frameId
   * 
   * @param frameId - The frameId to look up
   * @returns The memory entry if found, null otherwise
   */
  /**   * Get a memory entry by its frameId
   * 
   * @param frameId - The frameId to look up
   * @returns The memory entry if found, null otherwise
   */
  /**
   * Get a memory entry by its frameId using the SDK's native getFrameInfo method
   * 
   * HANDLES SDK ASYNC BEHAVIOR: Newly stored frames may not be immediately available
   * for retrieval. This method implements retry logic with exponential backoff.
   * 
   * @param frameId - The frameId to look up
   * @param retryCount - Internal parameter for retry attempts (default: 0)
   * @returns The memory entry if found, null otherwise
   */
  public async getById(frameId: number | string, retryCount: number = 0): Promise<SearchHit | null> {
    this.ensureInitialized();

    const maxRetries = 3;
    const baseDelayMs = 50; // Start with 50ms delay

    try {
      const numericId = typeof frameId === 'string' ? parseInt(frameId, 10) : frameId;
      
      if (isNaN(numericId)) {
        console.warn(`[MemoryManager] getById: Invalid frame ID "${frameId}"`);
        return null;
      }

      const mv = this.memory as {
        getFrameInfo?: (frameId: number) => Promise<Record<string, unknown>>;
        view?: (frameId: number) => Promise<string>;
      };

      // Use SDK's native getFrameInfo method if available
      if (typeof mv.getFrameInfo === 'function') {
        try {
          const frameInfo = await mv.getFrameInfo(numericId);
          
          // Get full content using view() if available
          let snippet = '';
          if (typeof mv.view === 'function') {
            try {
              const fullText = await mv.view(numericId);
              snippet = fullText.substring(0, 200);
            } catch (viewError) {
              console.warn(`[MemoryManager] view(${numericId}) failed:`, viewError);
            }
          }
          
          return {
            frameId: String(frameInfo.id || numericId),
            title: String(frameInfo.title || 'Memory Entry'),
            score: 0,
            snippet,
            label: String((frameInfo.labels as string[])?.[0] || 'general'),
            metadata: (frameInfo.metadata as Record<string, unknown>) || {},
          };
        } catch (infoError) {
          // Frame not found - might be newly stored and not yet available
          if (retryCount < maxRetries) {
            const delayMs = baseDelayMs * Math.pow(2, retryCount); // Exponential backoff
            console.log(`[MemoryManager] Frame ${numericId} not found, retrying in ${delayMs}ms (attempt ${retryCount + 1}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, delayMs));
            return this.getById(frameId, retryCount + 1);
          }
          console.warn(`[MemoryManager] getFrameInfo(${numericId}) failed after ${maxRetries} retries:`, infoError);
          // Fall through to timeline fallback
        }
      }

      // Fallback: Search in recent timeline if getFrameInfo not available or failed
      console.log(`[MemoryManager] Using timeline fallback for frame ${numericId}`);
      const timeline = await this.getTimeline(1000);
      const entry = timeline.find(e => String(e.frameId) === String(numericId));
      
      if (entry) {
        return {
          frameId: entry.frameId,
          title: entry.title,
          score: 0,
          snippet: entry.preview,
          label: entry.label || 'general',
          metadata: {},
        };
      }

      // If still not found and we haven't exhausted retries, try once more
      if (retryCount < maxRetries) {
        const delayMs = baseDelayMs * Math.pow(2, retryCount);
        console.log(`[MemoryManager] Timeline fallback failed, retrying in ${delayMs}ms (attempt ${retryCount + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
        return this.getById(frameId, retryCount + 1);
      }

      console.warn(`[MemoryManager] getById(${frameId}): Not found after all attempts`);
      return null;
    } catch (error) {
      console.warn(`[MemoryManager] getById failed: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * Get full text content of a frame by ID
   * 
   * @param frameId - The frame ID to retrieve
   * @returns Full text content of the frame
   */
  public async view(frameId: number | string): Promise<string | null> {
    this.ensureInitialized();

    try {
      const numericId = typeof frameId === 'string' ? parseInt(frameId, 10) : frameId;
      
      if (isNaN(numericId)) {
        console.warn(`[MemoryManager] view: Invalid frame ID "${frameId}"`);
        return null;
      }

      const mv = this.memory as {
        view?: (frameId: number) => Promise<string>;
      };

      if (typeof mv.view === 'function') {
        return await mv.view(numericId);
      }

      console.warn(`[MemoryManager] view method not available in SDK`);
      return null;
    } catch (error) {
      console.warn(`[MemoryManager] view failed: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * Get frame metadata by ID
   * 
   * @param frameId - The frame ID to retrieve metadata for
   * @returns Frame metadata
   */
  public async getFrameInfo(frameId: number | string): Promise<Record<string, unknown> | null> {
    this.ensureInitialized();

    try {
      const numericId = typeof frameId === 'string' ? parseInt(frameId, 10) : frameId;
      
      if (isNaN(numericId)) {
        console.warn(`[MemoryManager] getFrameInfo: Invalid frame ID "${frameId}"`);
        return null;
      }

      const mv = this.memory as {
        getFrameInfo?: (frameId: number) => Promise<Record<string, unknown>>;
      };

      if (typeof mv.getFrameInfo === 'function') {
        return await mv.getFrameInfo(numericId);
      }

      console.warn(`[MemoryManager] getFrameInfo method not available in SDK`);
      return null;
    } catch (error) {
      console.warn(`[MemoryManager] getFrameInfo failed: ${(error as Error).message}`);
      return null;
    }
  }

  /**   * Get recent entries in reverse chronological order (newest first)
   * 
   * @param limit - Maximum number of entries to return
   * @returns Array of timeline entries (newest first)
   */
  /**
   * Get timeline of recent memory entries
   * 
   * ⚠️ SDK LIMITATION DOCUMENTATION (@memvid/sdk 2.0.146)
   * 
   * CRITICAL: SDK's native timeline() method does NOT return the labels field.
   * This was discovered through debugging v0.5.3-v0.5.9 (7 iterations).
   * 
   * SDK METHOD BEHAVIOR:
   * - timeline(): Returns minimal Entry objects WITHOUT labels field
   * - find(query): Returns complete Hit objects WITH labels array
   * 
   * WORKAROUND (implemented here):
   * Use find('the') with common search term instead of timeline():
   * - 'the' is common enough to match most English text entries
   * - Returns complete hit objects including labels: string[]
   * - Must deduplicate results (SDK returns duplicates)
   * - Must sort by createdAt manually (not sorted by default)
   * 
   * WHAT DOESN'T WORK:
   * - find('') - empty string returns no results
   * - find('*') - asterisk not treated as wildcard
   * - find(' ') - space character returns nothing
   * - find('e') - single letters return nothing
   * - Only multi-character common words return results
   * 
   * LABEL STORAGE FORMAT:
   * - Stored as: put({ label: 'milestone' }) 
   * - Retrieved as: { labels: ['milestone'] } (array, not singular)
   * - Extract first element: labels[0]
   * 
   * ALTERNATIVE APPROACHES CONSIDERED:
   * 1. Use timeline() + separate getById() for labels - too slow
   * 2. Use stats() to get all IDs then batch query - no API for this
   * 3. Accept limitation and show [general] - rejected (poor UX)
   * 
   * FUTURE: If SDK adds labels support to timeline(), this workaround can be removed.
   * 
   * @param limit - Maximum number of entries to return
   * @returns Timeline entries with labels, sorted by date descending
   */
  public async getTimeline(limit: number = 20): Promise<TimelineEntry[]> {
    this.ensureInitialized();

    try {
      const mv = this.memory as {
        find: (query: string, options?: unknown) => Promise<{
          hits: Array<{
            frameId?: string;
            frame_id?: string;
            id?: string;
            title?: string;
            score?: number;
            snippet?: string;
            text?: string;
            content?: string;
            label?: string;
            labels?: string[];
            metadata?: Record<string, unknown>;
            createdAt?: string;
          }>;
        }>;
      };

      // Using find('the') workaround for timeline (see SDK limitation docs above)
      console.log('[MemoryManager] Getting timeline via search (timeline() omits labels)');
      const result = await mv.find('the', { k: Math.max(limit * 3, 100), mode: 'hybrid' });
      
      if (!result.hits || result.hits.length === 0) {
        console.log('[MemoryManager] No hits from search, timeline empty');
        return [];
      }

      console.log(`[MemoryManager] Search returned ${result.hits.length} hits for timeline`);

      // Map hits to entries
      const allEntries = result.hits.map(hit => {
        const frameId = String(hit.frame_id || hit.frameId || hit.id || '');
        const content = String(hit.snippet || hit.text || hit.content || '');
        const title = hit.title ? String(hit.title) : content.split('\n')[0].substring(0, 100) || 'Memory Entry';
        
        // Extract label from labels array (SDK returns labels as array)
        const labelsArray = (hit.labels || []) as string[];
        const label = labelsArray.length > 0 ? labelsArray[0] : 'general';
        
        const createdAt = String(
          hit.metadata?.createdAt ||
          hit.createdAt ||
          new Date().toISOString()
        );

        return {
          frameId,
          title,
          label,
          createdAt,
          preview: content.substring(0, 200),
        };
      });

      // Deduplicate by frameId (SDK sometimes returns duplicates)
      const seenIds = new Set<string>();
      const uniqueEntries = allEntries.filter(entry => {
        if (seenIds.has(entry.frameId)) {
          return false;
        }
        seenIds.add(entry.frameId);
        return true;
      });

      // Sort by date and take requested limit
      const entries = uniqueEntries
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limit);

      console.log(`[MemoryManager] Timeline returning ${entries.length} entries (sorted by date DESC)`);
      return entries;
    } catch (error) {
      console.warn(`[MemoryManager] Timeline failed: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * Get memory statistics
   * 
   * @returns Statistics about the memory store
   */
  public async getStats(): Promise<MemoryStats> {
    this.ensureInitialized();

    try {
      const mv = this.memory as {
        stats: () => Promise<{
          frame_count?: number;
          size_bytes?: number;
        }>;
      };

      const stats = await mv.stats();
      const frameCount = stats.frame_count || 0;
      const sizeBytes = stats.size_bytes || 0;

      // Format size for display
      let sizeFormatted: string;
      if (sizeBytes < 1024) {
        sizeFormatted = `${sizeBytes} B`;
      } else if (sizeBytes < 1024 * 1024) {
        sizeFormatted = `${(sizeBytes / 1024).toFixed(2)} KB`;
      } else {
        sizeFormatted = `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
      }

      console.log(`[MemoryManager] Stats: ${frameCount} entries, ${sizeFormatted}`);

      return {
        frameCount,
        sizeBytes,
        sizeFormatted,
        labels: {}, // TODO: Implement label counting if SDK supports it
      };
    } catch (error) {
      // Return default stats on error
      console.warn(`[MemoryManager] Stats not available: ${(error as Error).message}`);
      return {
        frameCount: 0,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        labels: {},
      };
    }
  }

  /**
   * Clear all entries from memory
   * Note: This creates a new empty memory file
   */
  public async clear(): Promise<void> {
    const currentPath = this.memoryPath;
    
    // Close current memory
    await this.close();

    try {
      // Delete the file if it exists
      if (fs.existsSync(currentPath)) {
        fs.unlinkSync(currentPath);
      }

      // Reinitialize with a fresh file
      await this.initialize(currentPath, true);
      console.log(`[MemoryManager] Memory cleared`);
    } catch (error) {
      throw new MemoryFileError(`Failed to clear memory: ${(error as Error).message}`);
    }
  }

  /**
   * Close the memory file and release resources
   */
  public async close(): Promise<void> {
    if (!this.isInitialized || !this.memory) {
      return;
    }

    try {
      const mv = this.memory as {
        seal?: () => Promise<void>;
      };

      if (mv.seal) {
        await mv.seal();
      }

      console.log(`[MemoryManager] Memory closed`);
    } catch (error) {
      console.warn(`[MemoryManager] Error closing memory: ${(error as Error).message}`);
    } finally {
      this.memory = null;
      this.isInitialized = false;
    }
  }
}

// Export singleton instance getter
export function getMemoryManager(): MemoryManager {
  return MemoryManager.getInstance();
}
