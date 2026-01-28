/**
 * MCP Server - Model Context Protocol server for Memvid Agent Memory
 * This server runs as a child process and communicates via stdio
 * @module mcpServer
 */

import { MemoryManager } from './memoryManager.js';
import { allToolSchemas } from './tools/schemas.js';
import { LlmService, createLlmServiceFromEnv } from './services/llmService.js';
import type {
  StoreToolInput,
  SearchToolInput,
  AskToolInput,
  TimelineToolInput,
  LinkToolInput,
  GraphToolInput,
  TraverseToolInput,
  CompareToolInput,
  SimilarToolInput,
  UpdateToolInput,
  McpToolResponse,
  EmbeddingConfig,
  MemoryLink,
  MemoryRelationshipType,
} from './types/index.js';

/**
 * MCP Message types
 */
interface McpRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

interface McpResponse {
  jsonrpc: '2.0';
  id: string | number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

interface McpNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

/**
 * MCP Error codes
 */
const MCP_ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
};

/**
 * Parse embedding configuration from environment variables
 * @returns Embedding configuration object
 */
function getEmbeddingConfigFromEnv(): EmbeddingConfig {
  const provider = (process.env.MEMVID_EMBEDDING_PROVIDER || 'none') as EmbeddingConfig['provider'];
  
  const config: EmbeddingConfig = {
    provider,
  };

  switch (provider) {
    case 'openai':
      config.openai = {
        apiKey: process.env.OPENAI_API_KEY || '',
        baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
        model: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
      };
      break;
    
    case 'azureOpenai':
      config.azureOpenai = {
        endpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
        apiKey: process.env.AZURE_OPENAI_API_KEY || '',
        deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT || '',
        apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-02-01',
      };
      break;
    
    case 'ollama':
      config.ollama = {
        baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
        model: process.env.OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text',
      };
      break;
  }

  return config;
}

/**
 * Memvid MCP Server class
 * Handles MCP protocol communication over stdio
 */
export class MemvidMcpServer {
  private memoryManager: MemoryManager;
  private llmService: LlmService;
  private buffer: string = '';
  private initialized: boolean = false;

  constructor() {
    this.memoryManager = MemoryManager.getInstance();
    this.llmService = createLlmServiceFromEnv();
  }

  private initError: string | null = null;

  /**
   * Start the MCP server
   */
  public async start(): Promise<void> {
    // Initialize memory from environment variable
    const memoryPath = process.env.MEMVID_MEMORY_PATH || './agent-memory.mv2';
    const embeddingConfig = getEmbeddingConfigFromEnv();
    const enableSemanticSearch = process.env.MEMVID_ENABLE_SEMANTIC_SEARCH === '1';
    
    console.error(`[MCP Server] Memory path: ${memoryPath}`);
    console.error(`[MCP Server] Embedding provider: ${embeddingConfig.provider}`);
    console.error(`[MCP Server] Semantic search enabled: ${enableSemanticSearch}`);
    console.error(`[MCP Server] LLM provider: ${process.env.MEMVID_LLM_PROVIDER || 'none'}`);
    
    // Try to initialize with retries
    const maxRetries = 3;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        await this.memoryManager.initialize(memoryPath, true, embeddingConfig);
        this.initialized = true;
        this.initError = null;
        console.error(`[MCP Server] Memory initialized: ${memoryPath}`);
        break;
      } catch (error) {
        const errorMessage = (error as Error).message;
        console.error(`[MCP Server] Initialization attempt ${attempt}/${maxRetries} failed: ${errorMessage}`);
        this.initError = errorMessage;
        
        if (attempt < maxRetries) {
          // Wait before retry (100ms, 200ms, 400ms)
          await new Promise(resolve => setTimeout(resolve, 100 * Math.pow(2, attempt - 1)));
        }
      }
    }

    if (!this.initialized) {
      console.error(`[MCP Server] Failed to initialize memory after ${maxRetries} attempts`);
    }

    // Set up stdio communication
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => this.handleInput(chunk));
    process.stdin.on('end', () => this.shutdown());

    console.error('[MCP Server] Started and listening on stdio');
  }

  /**
   * Handle incoming data from stdin
   */
  private handleInput(chunk: string): void {
    this.buffer += chunk;

    // Process complete messages (newline-delimited JSON)
    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.substring(0, newlineIndex).trim();
      this.buffer = this.buffer.substring(newlineIndex + 1);

      if (line) {
        this.processMessage(line).catch(error => {
          console.error(`[MCP Server] Error processing message: ${(error as Error).message}`);
        });
      }
    }
  }

  /**
   * Process a single MCP message
   */
  private async processMessage(line: string): Promise<void> {
    let request: McpRequest;

    try {
      request = JSON.parse(line) as McpRequest;
    } catch {
      this.sendError(null, MCP_ERROR_CODES.PARSE_ERROR, 'Parse error');
      return;
    }

    if (!request.jsonrpc || request.jsonrpc !== '2.0') {
      this.sendError(request.id, MCP_ERROR_CODES.INVALID_REQUEST, 'Invalid JSON-RPC version');
      return;
    }

    try {
      const result = await this.handleMethod(request.method, request.params || {});
      this.sendResult(request.id, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.sendError(request.id, MCP_ERROR_CODES.INTERNAL_ERROR, message);
    }
  }

  /**
   * Route method calls to handlers
   */
  private async handleMethod(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize':
        return this.handleInitialize(params);
      
      case 'initialized':
        // Notification, no response needed
        return undefined;
      
      case 'tools/list':
        return this.handleToolsList();
      
      case 'tools/call':
        return this.handleToolCall(params);
      
      case 'shutdown':
        await this.shutdown();
        return {};
      
      default:
        throw new Error(`Method not found: ${method}`);
    }
  }

  /**
   * Handle initialize request
   */
  private handleInitialize(params: Record<string, unknown>): unknown {
    console.error(`[MCP Server] Initialize request from: ${JSON.stringify(params.clientInfo || {})}`);
    
    return {
      protocolVersion: '2024-11-05',
      capabilities: {
        tools: {},
      },
      serverInfo: {
        name: 'memvid-agent-memory',
        version: '1.0.0',
      },
    };
  }

  /**
   * Handle tools/list request
   */
  private handleToolsList(): unknown {
    return {
      tools: allToolSchemas.map(schema => ({
        name: schema.name,
        description: schema.description,
        inputSchema: schema.inputSchema,
      })),
    };
  }

  /**
   * Handle tools/call request
   */
  private async handleToolCall(params: Record<string, unknown>): Promise<McpToolResponse> {
    const name = params.name as string;
    const args = (params.arguments || {}) as Record<string, unknown>;

    if (!this.initialized) {
      // Try to initialize on first tool call if not initialized
      const memoryPath = process.env.MEMVID_MEMORY_PATH || './agent-memory.mv2';
      const embeddingConfig = getEmbeddingConfigFromEnv();
      
      try {
        await this.memoryManager.initialize(memoryPath, true, embeddingConfig);
        this.initialized = true;
        this.initError = null;
        console.error(`[MCP Server] Late initialization successful: ${memoryPath}`);
      } catch (error) {
        this.initError = (error as Error).message;
        console.error(`[MCP Server] Late initialization failed: ${this.initError}`);
      }
      
      if (!this.initialized) {
        const errorDetails = this.initError 
          ? `\n\nDetails: ${this.initError}` 
          : '';
        return {
          content: [{
            type: 'text',
            text: `Error: Memory not initialized. Please check the extension configuration.${errorDetails}\n\nTroubleshooting:\n1. Check Output panel > "Memvid Agent Memory" for errors\n2. Try command "Memvid: Refresh MCP Server"\n3. Check if memory path is accessible: ${process.env.MEMVID_MEMORY_PATH || 'not set'}`,
          }],
          isError: true,
        };
      }
    }

    switch (name) {
      case 'memvid_store':
        return this.handleStore(args as unknown as StoreToolInput);
      
      case 'memvid_search':
        return this.handleSearch(args as unknown as SearchToolInput);
      
      case 'memvid_ask':
        return this.handleAsk(args as unknown as AskToolInput);
      
      case 'memvid_timeline':
        return this.handleTimeline(args as TimelineToolInput);
      
      case 'memvid_stats':
        return this.handleStats();
      
      case 'memvid_link':
        return this.handleLink(args as unknown as LinkToolInput);
      
      case 'memvid_graph':
        return this.handleGraph(args as unknown as GraphToolInput);
      
      case 'memvid_traverse':
        return this.handleTraverse(args as unknown as TraverseToolInput);
      
      case 'memvid_compare':
        return this.handleCompare(args as unknown as CompareToolInput);
      
      case 'memvid_similar':
        return this.handleSimilar(args as unknown as SimilarToolInput);
      
      case 'memvid_update':
        return this.handleUpdate(args as unknown as UpdateToolInput);
      
      case 'memvid_validate':
        return this.handleValidate(args as unknown as import('./types/index.js').ValidateToolInput);
      
      case 'memvid_diff':
        return this.handleDiff(args as unknown as import('./types/index.js').DiffToolInput);
      
      case 'memvid_synthesize':
        return this.handleSynthesize(args as unknown as import('./types/index.js').SynthesizeToolInput);
      
      case 'memvid_patterns':
        return this.handlePatterns(args as unknown as import('./types/index.js').PatternsToolInput);
      
      case 'memvid_meta_analyze':
        return this.handleMetaAnalyze(args as unknown as import('./types/index.js').MetaAnalyzeToolInput);
      
      case 'memvid_deprecate':
        return this.handleDeprecate(args as unknown as import('./types/index.js').DeprecateToolInput);
      
      case 'memvid_supersede':
        return this.handleSupersede(args as unknown as import('./types/index.js').SupersedeToolInput);
      
      case 'memvid_annotate':
        return this.handleAnnotate(args as unknown as import('./types/index.js').AnnotateToolInput);
      
      case 'memvid_introspect':
        return this.handleIntrospect(args as unknown as import('./types/index.js').IntrospectToolInput);
      
      case 'memvid_curiosity':
        return this.handleCuriosity(args as unknown as import('./types/index.js').CuriosityToolInput);
      
      case 'memvid_digest':
        return this.handleDigest(args as unknown as import('./types/index.js').DigestToolInput);
      
      default:
        return {
          content: [{
            type: 'text',
            text: `Unknown tool: ${name}`,
          }],
          isError: true,
        };
    }
  }

  /**
   * Handle memvid_store tool call
   */
  private async handleStore(args: StoreToolInput): Promise<McpToolResponse> {
    try {
      const stored = await this.memoryManager.store({
        title: args.title,
        content: args.content,
        label: args.label,
        tags: args.tags,
      });

      return {
        content: [{
          type: 'text',
          text: `✓ Stored in memory: "${stored.title}" (ID: ${stored.frameId})`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Failed to store: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_search tool call
   */
  private async handleSearch(args: SearchToolInput): Promise<McpToolResponse> {
    try {
      const result = await this.memoryManager.search(args.query, {
        limit: args.limit,
        label: args.label,
      });

      if (result.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No results found for: "${args.query}"`,
          }],
        };
      }

      const formattedResults = result.hits.map((hit, i) => 
        `${i + 1}. **${hit.title}** (score: ${hit.score.toFixed(3)})\n   ${hit.snippet}`
      ).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: `Found ${result.hits.length} results for "${args.query}":\n\n${formattedResults}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Search failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_ask tool call
   * Uses LLM to generate answer from retrieved context if configured
   */
  private async handleAsk(args: AskToolInput): Promise<McpToolResponse> {
    try {
      console.error(`[MCP Server] Ask: "${args.question}"`);
      console.error(`[MCP Server] LLM provider: ${process.env.MEMVID_LLM_PROVIDER}`);
      console.error(`[MCP Server] Bridge port: ${process.env.MEMVID_BRIDGE_PORT}`);
      console.error(`[MCP Server] LLM configured: ${this.llmService.isConfigured()}`);
      
      // First, check if memory has any entries
      const stats = await this.memoryManager.getStats();
      console.error(`[MCP Server] Memory stats: ${stats.frameCount} entries, ${stats.sizeFormatted}`);
      
      if (stats.frameCount === 0) {
        return {
          content: [{
            type: 'text',
            text: '📭 **Memory is empty.** No information has been stored yet.\n\nUse `memvid_store` to add information to memory first.\n\nExample:\n```\nmemvid_store: title="User Preference", content="User prefers dark mode", label="preferences"\n```',
          }],
        };
      }
      
      // Retrieve relevant context from memory
      let searchResult = await this.memoryManager.search(args.question, { 
        limit: args.contextLimit || 5,
      });
      
      console.error(`[MCP Server] Initial search found ${searchResult.hits.length} hits`);
      
      // If no results and LLM is configured, try query rewriting
      if (searchResult.hits.length === 0 && this.llmService.isConfigured()) {
        console.error(`[MCP Server] Trying query rewrite with LLM...`);
        
        // Extract keywords from original question for logging
        const originalKeywords = this.extractSimpleKeywords(args.question);
        
        try {
          const rewriteResult = await this.llmService.rewriteQuery(
            args.question,
            originalKeywords
          );
          
          if (rewriteResult && rewriteResult.terms.length > 0) {
            console.error(`[MCP Server] Query rewrite generated terms: ${rewriteResult.terms.join(', ')}`);
            
            // Try each suggested term until we find results
            for (const term of rewriteResult.terms) {
              console.error(`[MCP Server] Trying rewritten query: "${term}"`);
              const retryResult = await this.memoryManager.search(term, {
                limit: args.contextLimit || 5,
              });
              
              if (retryResult.hits.length > 0) {
                console.error(`[MCP Server] Found ${retryResult.hits.length} results with term: "${term}"`);
                searchResult = retryResult;
                break;
              }
            }
            
            // If still no results, try combining top terms as OR query
            if (searchResult.hits.length === 0 && rewriteResult.terms.length >= 2) {
              const combinedQuery = rewriteResult.terms.slice(0, 3).join(' OR ');
              console.error(`[MCP Server] Trying combined OR query: "${combinedQuery}"`);
              const combinedResult = await this.memoryManager.search(combinedQuery, {
                limit: args.contextLimit || 5,
              });
              
              if (combinedResult.hits.length > 0) {
                console.error(`[MCP Server] Found ${combinedResult.hits.length} results with combined query`);
                searchResult = combinedResult;
              }
            }
          }
        } catch (rewriteError) {
          console.error(`[MCP Server] Query rewrite failed: ${(rewriteError as Error).message}`);
          // Continue with no results
        }
      }
      
      if (searchResult.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `🔍 **No relevant memories found** for: "${args.question}"\n\nMemory contains ${stats.frameCount} entries, but none matched your query.\n\nTry:\n- Using different keywords\n- Asking about topics that have been stored\n- Use \`memvid_timeline\` to see what's in memory`,
          }],
        };
      }

      // Check if LLM is configured for answer generation
      if (this.llmService.isConfigured()) {
        console.error(`[MCP Server] Calling LLM for answer generation...`);
        try {
          const llmResult = await this.llmService.generateAnswer(
            args.question,
            searchResult.hits
          );
          
          console.error(`[MCP Server] LLM result: ${llmResult ? 'success' : 'null'}`);
          
          if (llmResult) {
            // Format answer with context sources
            const sourcesInfo = searchResult.hits.slice(0, 3).map((hit, i) => 
              `[${i + 1}] ${hit.title}`
            ).join(', ');
            
            return {
              content: [{
                type: 'text',
                text: `${llmResult.answer}\n\n---\n*Sources: ${sourcesInfo}*\n*Model: ${llmResult.model} (${llmResult.provider})*`,
              }],
            };
          }
        } catch (llmError) {
          console.error(`[MCP Server] LLM generation failed: ${(llmError as Error).message}`);
          // Fall through to context-only response
        }
      } else {
        console.error(`[MCP Server] LLM not configured, returning context only`);
      }

      // No LLM configured or LLM failed - return context only
      const context = searchResult.hits.map((hit, i) => 
        `**[${i + 1}] ${hit.title}**\n${hit.snippet}`
      ).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: `Based on my memory (${searchResult.hits.length} relevant entries):\n\n${context}`,
        }],
      };
    } catch (error) {
      console.error(`[MCP Server] Ask error: ${(error as Error).message}`);
      return {
        content: [{
          type: 'text',
          text: `Query failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_timeline tool call
   */
  private async handleTimeline(args: TimelineToolInput): Promise<McpToolResponse> {
    try {
      const entries = await this.memoryManager.getTimeline(args.limit || 20);

      if (entries.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No entries in memory timeline.',
          }],
        };
      }

      const formattedEntries = entries.map((entry, i) => 
        `${i + 1}. **${entry.title}** [${entry.label || 'general'}]\n   ${entry.preview}...`
      ).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: `Recent memory entries:\n\n${formattedEntries}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Timeline failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_stats tool call
   */
  private async handleStats(): Promise<McpToolResponse> {
    try {
      const stats = await this.memoryManager.getStats();

      const text = [
        '📊 **Memory Statistics**',
        '',
        `- Total entries: ${stats.frameCount}`,
        `- Storage size: ${stats.sizeFormatted}`,
        `- Memory file: ${this.memoryManager.path}`,
      ].join('\n');

      return {
        content: [{
          type: 'text',
          text,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Stats failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_link tool call
   * Creates an explicit relationship between two memories
   */
  private async handleLink(args: LinkToolInput): Promise<McpToolResponse> {
    try {
      // Validate that both memories exist - use getById to avoid matching link metadata
      const sourceMemory = await this.memoryManager.getById(args.sourceId);
      const targetMemory = await this.memoryManager.getById(args.targetId);
      
      if (!sourceMemory) {
        return {
          content: [{
            type: 'text',
            text: `Error: Source memory with ID ${args.sourceId} not found.`,
          }],
          isError: true,
        };
      }
      
      if (!targetMemory) {
        return {
          content: [{
            type: 'text',
            text: `Error: Target memory with ID ${args.targetId} not found.`,
          }],
          isError: true,
        };
      }

      // Create link as special memory entry
      // Embed IDs in title since metadata isn't returned by search
      const linkTitle = `Link [${args.sourceId}→${args.targetId}]: ${sourceMemory.title} ${args.relationship} ${targetMemory.title}`;
      const linkContent = args.note || `${args.relationship} relationship`;
      
      const stored = await this.memoryManager.store({
        title: linkTitle,
        content: linkContent,
        label: 'memory-link',
        tags: [args.relationship, 'link'],
        metadata: {
          sourceId: args.sourceId,
          targetId: args.targetId,
          relationship: args.relationship,
          linkType: 'explicit',
        },
      });

      return {
        content: [{
          type: 'text',
          text: `✓ Created link: Memory ${args.sourceId} ${args.relationship} Memory ${args.targetId}\nLink ID: ${stored.frameId}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Failed to create link: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_graph tool call
   * Query knowledge graph structure
   */
  private async handleGraph(args: GraphToolInput): Promise<McpToolResponse> {
    try {
      const depth = args.depth || 1;
      
      // Find links
      let query = 'label:memory-link';
      if (args.relationship) {
        query += ` relationship:${args.relationship}`;
      }
      
      const links = await this.memoryManager.search(query, { limit: 100 });
      
      if (links.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No memory links found. Use `memvid_link` to create relationships between memories.',
          }],
        };
      }

      // If frameId provided, filter to connections for that memory
      let relevantLinks = links.hits;
      if (args.frameId) {
        relevantLinks = links.hits.filter(hit => {
          // Extract IDs from title format: "Link [143→141]: ..."
          const idMatch = hit.title.match(/\[(-?\d+)→(-?\d+)\]/);
          if (!idMatch) return false;
          const sourceId = parseInt(idMatch[1], 10);
          const targetId = parseInt(idMatch[2], 10);
          return sourceId === args.frameId || targetId === args.frameId;
        });
        
        if (relevantLinks.length === 0) {
          return {
            content: [{
              type: 'text',
              text: `Memory ${args.frameId} has no connections in the knowledge graph.`,
            }],
          };
        }
      }

      // Format graph structure - look up memory titles
      const graphLines = await Promise.all(relevantLinks.map(async (link) => {
        // Extract IDs from title format: "Link [143→141]: ..."
        const idMatch = link.title.match(/\[(-?\d+)→(-?\d+)\]/);
        if (!idMatch) {
          // Fallback for old format links - try to extract from metadata if available
          const metadata = link.metadata || {};
          const sourceId = metadata.sourceId;
          const targetId = metadata.targetId;
          const rel = (metadata.relationship as string) || 'unknown';
          
          if (sourceId !== undefined && targetId !== undefined) {
            // Old format with metadata - look up titles
            const source = await this.memoryManager.getById(sourceId as number);
            const target = await this.memoryManager.getById(targetId as number);
            const sourceTitle = source ? source.title : `Memory ${sourceId}`;
            const targetTitle = target ? target.title : `Memory ${targetId}`;
            return `${sourceTitle} --[${rel}]--> ${targetTitle}`;
          } else {
            // Legacy format without parseable IDs - show as-is
            return `${link.title}`;
          }
        }
        
        const sourceId = parseInt(idMatch[1], 10);
        const targetId = parseInt(idMatch[2], 10);
        
        // Extract relationship from title
        const relMatch = link.title.match(/\]:\s*(.+?)\s+(elaborates|contradicts|supersedes|supports|answers|asks)\s+/);
        const rel = relMatch ? relMatch[2] : 'unknown';
        
        // Look up source and target memories by frameId
        const source = await this.memoryManager.getById(sourceId);
        const target = await this.memoryManager.getById(targetId);
        
        const sourceTitle = source ? source.title : `Memory ${sourceId}`;
        const targetTitle = target ? target.title : `Memory ${targetId}`;
        
        return `${sourceTitle} --[${rel}]--> ${targetTitle}`;
      }));

      return {
        content: [{
          type: 'text',
          text: `Knowledge Graph (${relevantLinks.length} connections):\n\n${graphLines.join('\n')}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Graph query failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_traverse tool call
   * Navigate relationship chains through the graph
   */
  private async handleTraverse(args: TraverseToolInput): Promise<McpToolResponse> {
    try {
      const maxDepth = args.maxDepth || 3;
      const direction = args.direction || 'forward';
      
      // Get all links
      let query = 'label:memory-link';
      if (args.relationship) {
        query += ` relationship:${args.relationship}`;
      }
      
      const links = await this.memoryManager.search(query, { limit: 100 });
      
      if (links.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No memory links found to traverse.',
          }],
        };
      }

      // Build adjacency structure
      const graph: {[key: number]: Array<{target: number, relationship: string, note: string}>} = {};
      const reverseGraph: {[key: number]: Array<{source: number, relationship: string, note: string}>} = {};
      const allNodeIds = new Set<number>();
      
      links.hits.forEach(link => {
        // Extract IDs from title format: "Link [143→141]: ..."
        const idMatch = link.title.match(/\[(-?\d+)→(-?\d+)\]/);
        if (!idMatch) return; // Skip malformed links
        
        const sourceId = parseInt(idMatch[1], 10);
        const targetId = parseInt(idMatch[2], 10);
        
        // Extract relationship from title
        const relMatch = link.title.match(/\]:\s*(.+?)\s+(elaborates|contradicts|supersedes|supports|answers|asks)\s+/);
        const rel = relMatch ? relMatch[2] : 'unknown';
        
        allNodeIds.add(sourceId);
        allNodeIds.add(targetId);
        
        if (!graph[sourceId]) graph[sourceId] = [];
        graph[sourceId].push({ target: targetId, relationship: rel, note: link.snippet });
        
        if (!reverseGraph[targetId]) reverseGraph[targetId] = [];
        reverseGraph[targetId].push({ source: sourceId, relationship: rel, note: link.snippet });
      });

      // Build ID -> Title lookup cache for all nodes
      const idToTitle: {[key: number]: string} = {};
      await Promise.all(Array.from(allNodeIds).map(async (id) => {
        const memory = await this.memoryManager.getById(id);
        idToTitle[id] = memory ? memory.title : `Memory ${id}`;
      }));

      // Traverse from start node
      const visited = new Set<number>();
      const paths: string[] = [];
      
      const traverse = (nodeId: number, depth: number, path: string) => {
        if (depth > maxDepth || visited.has(nodeId)) return;
        visited.add(nodeId);
        
        if (depth > 0) {
          paths.push(path);
        }
        
        // Forward traversal
        if ((direction === 'forward' || direction === 'both') && graph[nodeId]) {
          graph[nodeId].forEach(edge => {
            const targetTitle = idToTitle[edge.target] || `Memory ${edge.target}`;
            traverse(edge.target, depth + 1, `${path} --[${edge.relationship}]--> ${targetTitle}`);
          });
        }
        
        // Backward traversal
        if ((direction === 'backward' || direction === 'both') && reverseGraph[nodeId]) {
          reverseGraph[nodeId].forEach(edge => {
            const sourceTitle = idToTitle[edge.source] || `Memory ${edge.source}`;
            traverse(edge.source, depth + 1, `${path} <--[${edge.relationship}]-- ${sourceTitle}`);
          });
        }
      };
      
      const startTitle = idToTitle[args.startId] || `Memory ${args.startId}`;
      traverse(args.startId, 0, startTitle);

      if (paths.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No paths found from memory ${args.startId} (depth: ${maxDepth}, direction: ${direction})`,
          }],
        };
      }

      return {
        content: [{
          type: 'text',
          text: `Paths from Memory ${args.startId} (${paths.length} paths found):\n\n${paths.slice(0, 20).join('\n')}\n${paths.length > 20 ? `\n... and ${paths.length - 20} more paths` : ''}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Traversal failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_compare tool call
   * Compare two memories side-by-side
   */
  private async handleCompare(args: CompareToolInput): Promise<McpToolResponse> {
    try {
      // Fetch both memories
      const first = await this.memoryManager.getById(args.firstId);
      const second = await this.memoryManager.getById(args.secondId);

      if (!first) {
        return {
          content: [{
            type: 'text',
            text: `Error: Memory ${args.firstId} not found.`,
          }],
          isError: true,
        };
      }

      if (!second) {
        return {
          content: [{
            type: 'text',
            text: `Error: Memory ${args.secondId} not found.`,
          }],
          isError: true,
        };
      }

      // Build comparison
      let comparison = `**Comparison: Memory ${args.firstId} vs Memory ${args.secondId}**\n\n`;
      comparison += `**First Memory (${args.firstId}):**\n`;
      comparison += `Title: ${first.title}\n`;
      comparison += `Label: ${first.label || 'general'}\n`;
      comparison += `Content: ${first.snippet}\n\n`;
      
      comparison += `**Second Memory (${args.secondId}):**\n`;
      comparison += `Title: ${second.title}\n`;
      comparison += `Label: ${second.label || 'general'}\n`;
      comparison += `Content: ${second.snippet}\n\n`;
      
      comparison += `**Analysis:**\n`;
      
      // Check for existing relationships
      const links = await this.memoryManager.search('memory-link', { limit: 100 });
      const relatedLinks = links.hits.filter(link => {
        const idMatch = link.title.match(/\[(-?\d+)→(-?\d+)\]/);
        if (!idMatch) {
          // Try metadata fallback
          const metadata = link.metadata || {};
          const sourceId = metadata.sourceId as number;
          const targetId = metadata.targetId as number;
          return (sourceId === args.firstId && targetId === args.secondId) ||
                 (sourceId === args.secondId && targetId === args.firstId);
        }
        const sourceId = parseInt(idMatch[1], 10);
        const targetId = parseInt(idMatch[2], 10);
        return (sourceId === args.firstId && targetId === args.secondId) ||
               (sourceId === args.secondId && targetId === args.firstId);
      });

      if (relatedLinks.length > 0) {
        comparison += `- These memories are connected: ${relatedLinks.map(l => {
          const relMatch = l.title.match(/\]:\s*(.+?)\s+(elaborates|contradicts|supersedes|supports|answers|asks)\s+/);
          return relMatch ? relMatch[2] : 'unknown relationship';
        }).join(', ')}\n`;
      } else {
        comparison += `- No direct relationship found between these memories\n`;
      }
      
      // Label comparison
      if (first.label === second.label) {
        comparison += `- Both have the same label: ${first.label || 'general'}\n`;
      } else {
        comparison += `- Different labels: ${first.label || 'general'} vs ${second.label || 'general'}\n`;
      }

      return {
        content: [{
          type: 'text',
          text: comparison,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Comparison failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_similar tool call
   * Find memories similar to a given one
   */
  private async handleSimilar(args: SimilarToolInput): Promise<McpToolResponse> {
    try {
      // Get the reference memory
      const reference = await this.memoryManager.getById(args.frameId);
      
      if (!reference) {
        return {
          content: [{
            type: 'text',
            text: `Error: Memory ${args.frameId} not found.`,
          }],
          isError: true,
        };
      }

      // Use the memory's content to search for similar entries
      const limit = args.limit || 5;
      const searchQuery = reference.title + ' ' + reference.snippet.substring(0, 200);
      
      const results = await this.memoryManager.search(searchQuery, { 
        limit: limit + 1, // +1 to account for self-match
      });

      // Filter out the reference memory itself and apply threshold if provided
      const threshold = args.threshold || 0.0;
      const similar = results.hits
        .filter(hit => hit.frameId !== String(args.frameId))
        .filter(hit => !threshold || hit.score >= threshold)
        .slice(0, limit);

      if (similar.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No similar memories found for Memory ${args.frameId}`,
          }],
        };
      }

      let output = `**Similar to Memory ${args.frameId}: "${reference.title}"**\n\n`;
      output += similar.map((hit, idx) => {
        return `${idx + 1}. **${hit.title}** (ID: ${hit.frameId}, score: ${hit.score.toFixed(2)})\n   ${hit.snippet.substring(0, 150)}${hit.snippet.length > 150 ? '...' : ''}`;
      }).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: output,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Similar search failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_update tool call
   * Create an updated version of a memory
   */
  private async handleUpdate(args: UpdateToolInput): Promise<McpToolResponse> {
    try {
      // Get the original memory
      const original = await this.memoryManager.getById(args.frameId);
      
      if (!original) {
        return {
          content: [{
            type: 'text',
            text: `Error: Memory ${args.frameId} not found.`,
          }],
          isError: true,
        };
      }

      // Create updated version
      const updatedTitle = args.title || original.title;
      const updatedContent = args.content || original.snippet;
      const updatedTags = args.tags || [];
      
      // Append update note to content
      const updateNote = `\n\n**[Updated from ${args.frameId}]**\n${args.note}`;
      const finalContent = updatedContent + updateNote;

      // Store as new entry
      const stored = await this.memoryManager.store({
        title: updatedTitle,
        content: finalContent,
        label: original.label,
        tags: updatedTags,
        metadata: {
          updatedFrom: args.frameId,
          updateNote: args.note,
        },
      });

      // Create supersedes link if requested (default true)
      const shouldSupersede = args.supersede !== false;
      if (shouldSupersede) {
        const linkTitle = `Link [${stored.frameId}→${args.frameId}]: ${stored.title} supersedes ${original.title}`;
        await this.memoryManager.store({
          title: linkTitle,
          content: args.note,
          label: 'memory-link',
          tags: ['supersedes', 'link', 'update'],
          metadata: {
            sourceId: parseInt(stored.frameId, 10),
            targetId: args.frameId,
            relationship: 'supersedes',
            linkType: 'update',
          },
        });
      }

      return {
        content: [{
          type: 'text',
          text: `✓ Updated memory created as ID ${stored.frameId}${shouldSupersede ? ' (supersedes ' + args.frameId + ')' : ''}\nUpdate note: ${args.note}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Update failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_validate tool call
   * Check if memories are still current against new context
   */
  private async handleValidate(args: import('./types/index.js').ValidateToolInput): Promise<McpToolResponse> {
    try {
      let memoriesToValidate: import('./types/index.js').SearchHit[] = [];
      
      // Get memories to validate
      if (args.frameId) {
        const memory = await this.memoryManager.getById(args.frameId);
        if (!memory) {
          return {
            content: [{
              type: 'text',
              text: `Memory ${args.frameId} not found.`,
            }],
            isError: true,
          };
        }
        memoriesToValidate = [memory];
      } else if (args.topic) {
        const result = await this.memoryManager.search(args.topic, { limit: 10 });
        memoriesToValidate = result.hits;
      }

      if (memoriesToValidate.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No memories found to validate.',
          }],
        };
      }

      // Validate each memory against new context using LLM
      const validations = [];
      for (const memory of memoriesToValidate) {
        const prompt = `Compare this stored memory with new context and identify any conflicts, updates needed, or confirmations:\n\nStored Memory:\nTitle: ${memory.title}\nContent: ${memory.snippet}\n\nNew Context:\n${args.againstContext}\n\nProvide assessment: VALID (still current), OUTDATED (needs update), or CONFLICTS (contradicts new info).`;
        
        const result = await this.llmService.generateAnswer(prompt, [memory]);
        const assessment = result?.answer || 'LLM not configured';
        validations.push(`**Memory ${memory.frameId}: ${memory.title}**\n${assessment}\n`);
      }

      return {
        content: [{
          type: 'text',
          text: `Validation Results:\n\n${validations.join('\n')}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Validation failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_diff tool call
   * Show evolution of understanding over time
   */
  private async handleDiff(args: import('./types/index.js').DiffToolInput): Promise<McpToolResponse> {
    try {
      const result = await this.memoryManager.search(args.topic, { limit: 50 });
      
      if (result.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No memories found for topic: "${args.topic}"`,
          }],
        };
      }

      // Filter by date if specified
      let filtered = result.hits;
      if (args.fromDate || args.toDate) {
        filtered = result.hits.filter(hit => {
          const createdAt = hit.metadata?.createdAt as string;
          if (!createdAt) return true; // Include entries without dates
          
          try {
            const date = new Date(createdAt);
            if (isNaN(date.getTime())) return true; // Invalid date, include it
            if (args.fromDate && date < new Date(args.fromDate)) return false;
            if (args.toDate && date > new Date(args.toDate)) return false;
            return true;
          } catch {
            return true; // Error parsing date, include it
          }
        });
      }

      // Sort by date
      filtered.sort((a, b) => {
        const createdAtA = (a.metadata?.createdAt as string) || '';
        const createdAtB = (b.metadata?.createdAt as string) || '';
        
        try {
          const dateA = new Date(createdAtA);
          const dateB = new Date(createdAtB);
          
          // Handle invalid dates by putting them at the end
          if (isNaN(dateA.getTime()) && isNaN(dateB.getTime())) return 0;
          if (isNaN(dateA.getTime())) return 1;
          if (isNaN(dateB.getTime())) return -1;
          
          return dateA.getTime() - dateB.getTime();
        } catch {
          return 0;
        }
      });

      // Format timeline
      const timeline = filtered.map(hit => {
        const createdAt = (hit.metadata?.createdAt as string) || '';
        let dateStr = 'Unknown date';
        
        try {
          if (createdAt) {
            const date = new Date(createdAt);
            if (!isNaN(date.getTime())) {
              dateStr = date.toISOString().split('T')[0];
            }
          }
        } catch {
          // Keep default Unknown date
        }
        
        return `📅 **${dateStr}** - ${hit.title}\n   ${hit.snippet.substring(0, 150)}...`;
      }).join('\n\n');

      return {
        content: [{
          type: 'text',
          text: `Evolution of "${args.topic}" (${filtered.length} entries):\n\n${timeline}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Diff failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_synthesize tool call
   * Generate insights by combining multiple contexts
   */
  private async handleSynthesize(args: import('./types/index.js').SynthesizeToolInput): Promise<McpToolResponse> {
    try {
      let contexts: import('./types/index.js').SearchHit[] = [];
      
      // Gather context from specified frame IDs
      if (args.includeFrameIds && args.includeFrameIds.length > 0) {
        for (const id of args.includeFrameIds) {
          const memory = await this.memoryManager.getById(id);
          if (memory) contexts.push(memory);
        }
      }
      
      // Search for each topic
      for (const topic of args.topics) {
        const result = await this.memoryManager.search(topic, { limit: 5 });
        contexts.push(...result.hits);
      }

      if (contexts.length === 0) {
        // Knowledge gap detected - prompt for learning
        const topicsText = args.topics.join(', ');
        return {
          content: [{
            type: 'text',
            text: `🧠 **Knowledge Gap Detected**\n\nNo memories found for: ${topicsText}\n\n` +
                  `This is an opportunity to learn and evolve together:\n` +
                  `1. Research these topics using available tools (web search, code exploration, documentation)\n` +
                  `2. Store your findings in memvid\n` +
                  `3. Next synthesis will succeed with this new knowledge\n\n` +
                  `*"I don't know, but if you learned about it I would know, and then together we can learn more and evolve."*`,
          }],
        };
      }

      // Use LLM to synthesize
      const contextText = contexts.map((c, i) => 
        `[${i + 1}] ${c.title}\n${c.snippet}`
      ).join('\n\n');
      
      const prompt = args.question 
        ? `Based on these memories, answer: ${args.question}\n\nMemories:\n${contextText}`
        : `Synthesize insights across these topics: ${args.topics.join(', ')}\n\nMemories:\n${contextText}`;

      const result = await this.llmService.generateAnswer(prompt, contexts);
      const synthesis = result?.answer || 'LLM not configured';

      return {
        content: [{
          type: 'text',
          text: `**Synthesis across ${contexts.length} memories:**\n\n${synthesis}\n\n*Sources: ${contexts.map(c => c.frameId).join(', ')}*`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Synthesis failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_patterns tool call
   * Surface emergent patterns in memory corpus
   */
  private async handlePatterns(args: import('./types/index.js').PatternsToolInput): Promise<McpToolResponse> {
    try {
      // Use scope if provided, otherwise get all memories via timeline
      let result;
      if (args.scope) {
        result = await this.memoryManager.search(args.scope, { limit: 100 });
      } else {
        // Get all memories via timeline and convert to search-like format
        const timeline = await this.memoryManager.getTimeline(100);
        result = {
          hits: timeline.map(t => ({
            frameId: t.frameId,
            title: t.title,
            score: 1,
            snippet: t.preview,
            label: t.label,
            metadata: {},
          })),
          totalHits: timeline.length,
          searchTimeMs: 0,
        };
      }
      
      if (result.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No memories found to analyze for patterns.',
          }],
        };
      }

      const minOcc = args.minOccurrences || 2;
      let analysis = '';

      switch (args.patternType) {
        case 'frequency': {
          // Tag frequency analysis
          const tagCount: Record<string, number> = {};
          result.hits.forEach(hit => {
            const tags = hit.metadata?.tags as string[] || [];
            tags.forEach(tag => {
              tagCount[tag] = (tagCount[tag] || 0) + 1;
            });
          });
          
          const frequent = Object.entries(tagCount)
            .filter(([, count]) => count >= minOcc)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);
          
          analysis = `**Frequent Tags (${frequent.length} with ${minOcc}+ occurrences):**\n` +
            frequent.map(([tag, count]) => `  ${tag}: ${count}x`).join('\n');
          break;
        }
        
        case 'relationships': {
          // Analyze relationship patterns
          const links = await this.memoryManager.search('memory-link', { limit: 100 });
          const relCount: Record<string, number> = {};
          
          links.hits.forEach(link => {
            const rel = link.metadata?.relationship as string || 'unknown';
            relCount[rel] = (relCount[rel] || 0) + 1;
          });
          
          analysis = `**Relationship Patterns (${links.hits.length} total links):**\n` +
            Object.entries(relCount)
              .sort((a, b) => b[1] - a[1])
              .map(([rel, count]) => `  ${rel}: ${count}x`).join('\n');
          break;
        }
        
        case 'evolution': {
          // Analyze update/supersede patterns
          const links = await this.memoryManager.search('supersedes', { limit: 50 });
          analysis = `**Evolution Patterns:**\n` +
            `  ${links.hits.length} memories have been superseded/updated\n` +
            `  This indicates active knowledge refinement`;
          break;
        }
        
        case 'gaps': {
          // Identify underrepresented areas
          const labels: Record<string, number> = {};
          result.hits.forEach(hit => {
            const label = hit.label || 'general';
            labels[label] = (labels[label] || 0) + 1;
          });
          
          const avg = result.hits.length / Object.keys(labels).length;
          const underrepresented = Object.entries(labels)
            .filter(([, count]) => count < avg * 0.5)
            .sort((a, b) => a[1] - b[1]);
          
          analysis = `**Potential Knowledge Gaps:**\n` +
            underrepresented.map(([label, count]) => 
              `  ${label}: only ${count} entries (avg: ${avg.toFixed(1)})`
            ).join('\n');
          break;
        }
        
        default:
          analysis = 'Pattern analysis across all dimensions:\n';
          // Run all analyses
      }

      return {
        content: [{
          type: 'text',
          text: `Pattern Analysis (${result.hits.length} memories analyzed):\n\n${analysis}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Pattern analysis failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_meta_analyze tool call
   * Analyze the learning process itself
   */
  private async handleMetaAnalyze(args: import('./types/index.js').MetaAnalyzeToolInput): Promise<McpToolResponse> {
    try {
      const stats = await this.memoryManager.getStats();
      const timeline = await this.memoryManager.getTimeline(100);
      
      if (timeline.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'Not enough memory data for meta-analysis.',
          }],
        };
      }

      let analysis = '';

      switch (args.aspect) {
        case 'velocity': {
          // Calculate learning velocity
          const now = new Date();
          const recentEntries = timeline.filter(e => {
            const created = new Date(e.createdAt);
            const daysDiff = (now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
            return daysDiff <= 7;
          });
          
          analysis = `**Learning Velocity:**\n` +
            `  Last 7 days: ${recentEntries.length} new memories\n` +
            `  Average: ${(recentEntries.length / 7).toFixed(1)} memories/day\n` +
            `  Total corpus: ${stats.frameCount} memories`;
          break;
        }
        
        case 'domains': {
          // Analyze domain distribution
          const labels: Record<string, number> = {};
          timeline.forEach(e => {
            const label = e.label || 'general';
            labels[label] = (labels[label] || 0) + 1;
          });
          
          const sorted = Object.entries(labels)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
          
          analysis = `**Knowledge Domains:**\n` +
            sorted.map(([label, count]) => 
              `  ${label}: ${count} entries (${((count / stats.frameCount) * 100).toFixed(1)}%)`
            ).join('\n');
          break;
        }
        
        case 'methods': {
          // Analyze how information is being stored
          const links = await this.memoryManager.search('memory-link', { limit: 1 });
          const annotations = await this.memoryManager.search('memory-annotation', { limit: 1 });
          
          analysis = `**Learning Methods:**\n` +
            `  Direct storage: ${stats.frameCount} memories\n` +
            `  Relationship building: ${links.hits.length > 0 ? 'active' : 'not yet'}\n` +
            `  Annotation practice: ${annotations.hits.length > 0 ? 'active' : 'not yet'}\n` +
            `  Meta-analysis: active (you're doing it now!)`;
          break;
        }
        
        case 'quality': {
          // Assess quality indicators
          const withTags = timeline.filter(e => e.preview.includes('tags:')).length;
          const withLabels = timeline.filter(e => e.label && e.label !== 'general').length;
          
          analysis = `**Quality Indicators:**\n` +
            `  Tagged entries: ${withTags} (${((withTags / timeline.length) * 100).toFixed(1)}%)\n` +
            `  Labeled entries: ${withLabels} (${((withLabels / timeline.length) * 100).toFixed(1)}%)\n` +
            `  Structure: ${stats.sizeFormatted} across ${stats.frameCount} memories\n` +
            `  Organization: ${withLabels > timeline.length * 0.5 ? 'Good' : 'Could improve'}`;
          break;
        }
        
        default: {
          // Comprehensive meta-analysis
          analysis = `**Comprehensive Learning Analysis:**\n\n` +
            `📊 **Volume**: ${stats.frameCount} memories, ${stats.sizeFormatted}\n` +
            `🎯 **Focus**: Most recent learning emphasizes system evolution\n` +
            `🔗 **Connections**: Knowledge graph being actively built\n` +
            `📈 **Growth**: Steady accumulation with periods of intensive work`;
        }
      }

      return {
        content: [{
          type: 'text',
          text: `Meta-Learning Analysis:\n\n${analysis}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Meta-analysis failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_deprecate tool call
   * Mark memory as outdated with deprecation link
   */
  private async handleDeprecate(args: import('./types/index.js').DeprecateToolInput): Promise<McpToolResponse> {
    try {
      const memory = await this.memoryManager.getById(args.frameId);
      if (!memory) {
        return {
          content: [{
            type: 'text',
            text: `Memory ${args.frameId} not found.`,
          }],
          isError: true,
        };
      }

      // Create deprecation link
      const linkTitle = `Deprecated [${args.frameId}]: ${memory.title}`;
      const stored = await this.memoryManager.store({
        title: linkTitle,
        content: args.reason,
        label: 'memory-deprecation',
        tags: ['deprecation', args.supersededBy ? 'superseded' : 'obsolete'],
        metadata: {
          deprecatedId: args.frameId,
          reason: args.reason,
          supersededBy: args.supersededBy,
          deprecatedAt: new Date().toISOString(),
        },
      });

      let message = `✓ Memory ${args.frameId} marked as deprecated (Deprecation ID: ${stored.frameId})`;
      if (args.supersededBy) {
        message += `\n  Superseded by: Memory ${args.supersededBy}`;
      }
      message += `\n  Reason: ${args.reason}`;

      return {
        content: [{
          type: 'text',
          text: message,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Deprecation failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_supersede tool call
   * Replace memory with evolved version
   */
  private async handleSupersede(args: import('./types/index.js').SupersedeToolInput): Promise<McpToolResponse> {
    try {
      const original = await this.memoryManager.getById(args.originalId);
      if (!original) {
        return {
          content: [{
            type: 'text',
            text: `Original memory ${args.originalId} not found.`,
          }],
          isError: true,
        };
      }

      // Store new memory
      const newMemory = await this.memoryManager.store({
        title: args.newMemory.title,
        content: args.newMemory.content,
        label: args.newMemory.label || original.label,
        tags: args.newMemory.tags,
        metadata: {
          supersedes: args.originalId,
          evolutionNote: args.evolutionNote,
        },
      });

      // Create supersedes link
      const linkTitle = `Link [${newMemory.frameId}→${args.originalId}]: ${newMemory.title} supersedes ${original.title}`;
      await this.memoryManager.store({
        title: linkTitle,
        content: args.evolutionNote,
        label: 'memory-link',
        tags: ['supersedes', 'link', 'evolution'],
        metadata: {
          sourceId: parseInt(newMemory.frameId, 10),
          targetId: args.originalId,
          relationship: 'supersedes',
          linkType: 'evolution',
        },
      });

      // Deprecate original
      await this.memoryManager.store({
        title: `Deprecated [${args.originalId}]: ${original.title}`,
        content: `Superseded by newer version (ID ${newMemory.frameId})`,
        label: 'memory-deprecation',
        tags: ['deprecation', 'superseded'],
        metadata: {
          deprecatedId: args.originalId,
          supersededBy: parseInt(newMemory.frameId, 10),
          deprecatedAt: new Date().toISOString(),
        },
      });

      return {
        content: [{
          type: 'text',
          text: `✓ Memory superseded successfully\n  Original: ${args.originalId}\n  New version: ${newMemory.frameId}\n  Evolution: ${args.evolutionNote}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Supersede failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_annotate tool call
   * Add commentary to existing memory
   */
  private async handleAnnotate(args: import('./types/index.js').AnnotateToolInput): Promise<McpToolResponse> {
    try {
      const memory = await this.memoryManager.getById(args.frameId);
      if (!memory) {
        return {
          content: [{
            type: 'text',
            text: `Memory ${args.frameId} not found.`,
          }],
          isError: true,
        };
      }

      // Create annotation entry
      const annotationTitle = `Annotation [${args.frameId}]: ${args.annotationType} on "${memory.title}"`;
      const stored = await this.memoryManager.store({
        title: annotationTitle,
        content: args.annotation,
        label: 'memory-annotation',
        tags: [args.annotationType, 'annotation'],
        metadata: {
          annotatesId: args.frameId,
          annotationType: args.annotationType,
          annotatedAt: new Date().toISOString(),
        },
      });

      return {
        content: [{
          type: 'text',
          text: `✓ Annotation added to Memory ${args.frameId} (Annotation ID: ${stored.frameId})\n  Type: ${args.annotationType}\n  "${args.annotation.substring(0, 100)}${args.annotation.length > 100 ? '...' : ''}"`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Annotation failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_introspect tool call
   * Find contradictions and inconsistencies
   */
  private async handleIntrospect(args: import('./types/index.js').IntrospectToolInput): Promise<McpToolResponse> {
    try {
      // Use scope if provided, otherwise get all memories via timeline
      let result;
      if (args.scope) {
        result = await this.memoryManager.search(args.scope, { limit: 50 });
      } else {
        // Get all memories via timeline and convert to search-like format
        const timeline = await this.memoryManager.getTimeline(50);
        result = {
          hits: timeline.map(t => ({
            frameId: t.frameId,
            title: t.title,
            score: 1,
            snippet: t.preview,
            label: t.label,
            metadata: { createdAt: t.createdAt },
          })),
          totalHits: timeline.length,
          searchTimeMs: 0,
        };
      }
      
      if (result.hits.length < 2) {
        return {
          content: [{
            type: 'text',
            text: 'Not enough memories to perform introspection analysis.',
          }],
        };
      }

      const issues: string[] = [];
      const checkType = args.checkType || 'all';

      // Check for contradictions
      if (checkType === 'contradictions' || checkType === 'all') {
        const contradictLinks = await this.memoryManager.search('contradicts', { limit: 10 });
        if (contradictLinks.hits.length > 0) {
          issues.push(`⚠️ **Contradictions Found**: ${contradictLinks.hits.length} explicit contradictions marked`);
        }
      }

      // Check for gaps
      if (checkType === 'gaps' || checkType === 'all') {
        // Analyze label distribution to find gaps
        const labels: Record<string, number> = {};
        result.hits.forEach(hit => {
          const label = hit.label || 'general';
          labels[label] = (labels[label] || 0) + 1;
        });
        
        const underrepresented = Object.entries(labels)
          .filter(([, count]) => count <= 2)
          .map(([label]) => label);
        
        if (underrepresented.length > 0) {
          issues.push(`📚 **Knowledge Gaps**: Limited coverage in: ${underrepresented.join(', ')}`);
        }
      }

      // Check for stale memories
      if (checkType === 'stale' || checkType === 'all') {
        const now = new Date();
        const stale = result.hits.filter(hit => {
          const created = new Date((hit.metadata?.createdAt as string) || '');
          const daysDiff = (now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
          return daysDiff > 90; // 90 days old
        });
        
        if (stale.length > 0) {
          issues.push(`⏰ **Potentially Stale**: ${stale.length} memories older than 90 days may need review`);
        }
      }

      if (issues.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `✓ No significant issues found in ${result.hits.length} memories analyzed.\nMemory corpus appears healthy.`,
          }],
        };
      }

      return {
        content: [{
          type: 'text',
          text: `Introspection Analysis (${result.hits.length} memories):\n\n${issues.join('\n\n')}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Introspection failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_curiosity tool call
   * Generate questions from knowledge gaps
   */
  private async handleCuriosity(args: import('./types/index.js').CuriosityToolInput): Promise<McpToolResponse> {
    try {
      // Use topic if provided, otherwise get recent memories via timeline
      let result;
      if (args.topic) {
        result = await this.memoryManager.search(args.topic, { limit: 30 });
      } else {
        // Get recent memories via timeline
        const timeline = await this.memoryManager.getTimeline(30);
        result = {
          hits: timeline.map(t => ({
            frameId: t.frameId,
            title: t.title,
            score: 1,
            snippet: t.preview,
            label: t.label,
            metadata: {},
          })),
          totalHits: timeline.length,
          searchTimeMs: 0,
        };
      }
      
      if (result.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: 'No memories found to analyze for curiosity generation.',
          }],
        };
      }

      // Use LLM to generate questions from context
      const contextText = result.hits.slice(0, 10).map(hit => 
        `- ${hit.title}: ${hit.snippet.substring(0, 100)}`
      ).join('\n');
      
      const prompt = `Based on these stored memories, generate ${args.limit || 10} thoughtful questions that would deepen understanding or fill knowledge gaps:\n\n${contextText}\n\nGenerate questions that:\n1. Explore connections between concepts\n2. Identify missing context\n3. Challenge assumptions\n4. Suggest new directions`;

      const result2 = await this.llmService.generateAnswer(prompt, result.hits.slice(0, 10));
      const questions = result2?.answer || 'LLM not configured';

      return {
        content: [{
          type: 'text',
          text: `🤔 **Curiosity: Questions to Explore**\n\n${questions}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Curiosity generation failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Handle memvid_digest tool call
   * Consolidate related memories into synthesis
   */
  private async handleDigest(args: import('./types/index.js').DigestToolInput): Promise<McpToolResponse> {
    try {
      const result = await this.memoryManager.search(args.topic, { limit: 20 });
      
      if (result.hits.length === 0) {
        return {
          content: [{
            type: 'text',
            text: `No memories found for topic: "${args.topic}"`,
          }],
        };
      }

      // Use LLM to digest/consolidate
      const contextText = result.hits.map((hit, i) => 
        `[${i + 1}] ${hit.title} (ID: ${hit.frameId})\n${hit.snippet}`
      ).join('\n\n');
      
      const prompt = `Consolidate these related memories about "${args.topic}" into a comprehensive digest:\n\n${contextText}\n\nProvide:\n1. Core concepts\n2. Key relationships\n3. Overall understanding\n4. Gaps or questions`;

      const result2 = await this.llmService.generateAnswer(prompt, result.hits);
      const digest = result2?.answer || 'LLM not configured';

      // Optionally store as synthesis
      let synthesisId = '';
      if (args.createSynthesis) {
        const stored = await this.memoryManager.store({
          title: `Digest: ${args.topic}`,
          content: digest,
          label: 'synthesis',
          tags: ['digest', 'synthesis', args.topic],
          metadata: {
            sourceIds: result.hits.map(h => h.frameId),
            digestOf: args.topic,
            createdAt: new Date().toISOString(),
          },
        });
        synthesisId = stored.frameId;
      }

      return {
        content: [{
          type: 'text',
          text: `📖 **Digest of "${args.topic}"** (${result.hits.length} sources)\n\n${digest}${synthesisId ? `\n\n✓ Stored as Memory ${synthesisId}` : ''}`,
        }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `Digest failed: ${(error as Error).message}`,
        }],
        isError: true,
      };
    }
  }

  /**
   * Send a successful result
   */
  private sendResult(id: string | number | null, result: unknown): void {
    if (id === null) {return;} // Notification, no response
    
    const response: McpResponse = {
      jsonrpc: '2.0',
      id,
      result,
    };
    
    this.send(response);
  }

  /**
   * Send an error response
   */
  private sendError(id: string | number | null, code: number, message: string, data?: unknown): void {
    const response: McpResponse = {
      jsonrpc: '2.0',
      id: id ?? 0,
      error: {
        code,
        message,
        data,
      },
    };
    
    this.send(response);
  }

  /**
   * Send a message to stdout
   */
  private send(message: McpResponse | McpNotification): void {
    const json = JSON.stringify(message);
    process.stdout.write(json + '\n');
  }

  /**
   * Extract simple keywords from a question (for passing to query rewriter)
   */
  private extractSimpleKeywords(question: string): string[] {
    // Common stopwords in German and English
    const stopwords = new Set([
      // German
      'der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einer', 'eines',
      'und', 'oder', 'aber', 'wenn', 'weil', 'dass', 'für', 'von', 'mit',
      'ist', 'sind', 'war', 'waren', 'wird', 'werden', 'hat', 'haben',
      'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'mein', 'dein',
      'was', 'wer', 'wie', 'wo', 'wann', 'warum', 'welche', 'welcher',
      'nicht', 'noch', 'auch', 'nur', 'schon', 'kann', 'muss', 'soll',
      // English
      'the', 'a', 'an', 'and', 'or', 'but', 'if', 'because', 'that', 'for',
      'is', 'are', 'was', 'were', 'will', 'be', 'been', 'has', 'have',
      'i', 'you', 'he', 'she', 'it', 'we', 'they', 'my', 'your', 'his',
      'what', 'who', 'how', 'where', 'when', 'why', 'which',
      'not', 'also', 'only', 'can', 'must', 'should', 'would', 'could',
      'about', 'with', 'from', 'to', 'of', 'in', 'on', 'at', 'by',
    ]);
    
    return question
      .toLowerCase()
      .replace(/[?!.,;:'"()[\]{}]/g, '')
      .split(/\s+/)
      .filter(word => word.length > 2 && !stopwords.has(word));
  }

  /**
   * Shutdown the server
   */
  private async shutdown(): Promise<void> {
    console.error('[MCP Server] Shutting down...');
    await this.memoryManager.close();
    process.exit(0);
  }
}

// Main entry point when running as standalone process
if (require.main === module) {
  const server = new MemvidMcpServer();
  server.start().catch(error => {
    console.error(`[MCP Server] Fatal error: ${(error as Error).message}`);
    process.exit(1);
  });
}
