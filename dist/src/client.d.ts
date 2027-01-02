import * as grpc from '@grpc/grpc-js';
export interface Event {
    /** Empty for historical events without a recorded write context. */
    writeId: string;
    eventType: string;
    data: any;
    metadata?: Record<string, any>;
    position: Position;
    dateCreated: string;
}
export interface EventToSave {
    eventType: string;
    data: any;
    metadata?: Record<string, any>;
    /**
     * Refuse the save unless a rule applies to this event. Servers without
     * ServerCapability.DEFINITIONS ignore it.
     */
    needsRule?: boolean;
}
export interface Position {
    commitPosition: number | string;
    preparePosition: number | string;
}
export interface Tag {
    key: string;
    value: string;
    operator?: string;
}
export interface Criterion {
    tags: Tag[];
}
export interface Query {
    criteria: Criterion[];
}
/** Save a batch with one optional content-query condition. */
export interface SaveEventsRequest {
    boundary: string;
    query: {
        expectedPosition: Position;
        subsetQuery?: Query;
    };
    events: EventToSave[];
}
/** One complete query paired with its latest observed matching position. */
export interface ConsistencyObservation {
    query: Query;
    position: Position;
}
/** An atomic event batch guarded by zero or more query-level observations. */
export interface SaveEventsV2Request {
    boundary: string;
    events: EventToSave[];
    consistency?: ConsistencyObservation[];
}
export interface GetEventsRequest {
    query?: Query;
    fromPosition?: Position;
    count?: number;
    direction?: 'ASC' | 'DESC';
    boundary: string;
}
export interface GetLatestByCriteriaRequest {
    boundary: string;
    criteria: Criterion[];
}
export interface LatestCriterionResult {
    criterion: Criterion;
    event?: Event;
}
export interface GetLatestByCriteriaResponse {
    results: LatestCriterionResult[];
    contextPosition: Position;
}
export interface SubscribeRequest {
    afterPosition?: Position;
    query?: Query;
    subscriberName: string;
    boundary: string;
}
export interface ViewOrder {
    field: string;
    descending?: boolean;
}
/** Counts the selected rows that also match its own query. */
export interface ViewTotal {
    query?: Query;
    /** A field to add up. */
    sum?: string;
    /** Gives one total for each value of this field. */
    by?: string;
}
export interface ViewRead {
    name: string;
    orderBy?: ViewOrder[];
    /** Continue after the row with this cursor, in the same order. */
    afterRow?: string;
    /** Wait until the rows include every event up to this position. */
    reached?: Position;
    /** Cover every selected row, whatever limit and afterRow are. */
    totals?: ViewTotal[];
}
export interface QueryRequest {
    boundary: string;
    /** Selects every application event if it is left out. With view, it selects rows. */
    query?: Query;
    /** Exclusive, in the order of direction. */
    afterPosition?: Position;
    direction?: 'ASC' | 'DESC';
    /** The most events or rows. Reads every match if it is left out. */
    limit?: number;
    /** Only the newest match of each criterion, from one snapshot. */
    latestPerCriterion?: boolean;
    /** Keep delivering new events until you stop reading. */
    follow?: boolean;
    /** With follow: allow one follower with this name in the boundary at a time. */
    subscriberName?: string;
    /** Read the rows of a view instead of events. */
    view?: ViewRead;
}
export type QueryResponse = {
    type: 'event';
    event: Event;
}
/** The result for one criterion, in request order. */
 | {
    type: 'latest';
    event?: Event;
}
/** The newest matching position, after every existing match. */
 | {
    type: 'contextPosition';
    position: Position;
} | {
    type: 'row';
    data: any;
    cursor: string;
}
/** total is the index of the total in the request. sum is a decimal in text. */
 | {
    type: 'total';
    total: number;
    by: string;
    count: number;
    sum: string;
};
export interface CallOptions {
    /** Fail if the whole call takes longer. There is no limit by default. */
    timeoutMs?: number;
    signal?: AbortSignal;
}
export interface TryDefinitionRequest {
    boundary: string;
    /** The data of the event that would define it. */
    definition: any;
    /** The most violations, rows, or requests to return. 100 if it is left out. All are counted either way. */
    limit?: number;
}
export interface DryRunRuleResponse {
    /** Events that the rule judges, and those of them that break it. */
    evaluated: number;
    rejected: number;
    /** The earliest rejected events. */
    violations: {
        position: Position;
        reason: string;
    }[];
    /** Fields that the rule reads but that no judged event has. */
    unseenFields: string[];
    /** The fields of each event index that the rule needs and the boundary lacks. */
    missingIndexes: IndexField[][];
}
export interface PreviewViewResponse {
    /** The first rows in order of their key. */
    rows: any[];
    count: number;
    /** The event that would stop the view, and why. Empty if none does. */
    failure: string;
    missingIndexes: IndexField[][];
    /** Save the view with this observation to adopt exactly what was previewed. */
    definitions?: ConsistencyObservation;
}
export interface PreviewReactionResponse {
    /** Requests by row. A row that gives none has a problem instead. */
    requests: {
        row: any;
        eventType: string;
        data?: any;
        problem: string;
    }[];
    /** Rows that are due now, and the others. */
    due: number;
    later: number;
    /** Save the reaction with this observation to adopt exactly what was previewed. */
    definitions?: ConsistencyObservation;
}
export interface WriteResult {
    writeId: string;
    logPosition: Position;
}
export interface GetWriteContextRequest {
    boundary: string;
    writeId: string;
}
export interface WriteContext {
    writeId: string;
    consistency: ConsistencyObservation[];
}
export declare enum ValueType {
    TEXT = "TEXT",
    NUMERIC = "NUMERIC",
    BOOLEAN = "BOOLEAN",
    TIMESTAMPTZ = "TIMESTAMPTZ"
}
export declare enum ConditionCombinator {
    AND = "AND",
    OR = "OR"
}
export interface IndexField {
    jsonKey: string;
    valueType: ValueType;
}
export interface IndexCondition {
    key: string;
    operator: string;
    value: string;
}
export interface CreateIndexRequest {
    boundary: string;
    name: string;
    fields: IndexField[];
    conditions?: IndexCondition[];
    conditionCombinator?: ConditionCombinator;
}
export interface CreateIndexResponse {
}
export interface DropIndexRequest {
    boundary: string;
    name: string;
}
export interface DropIndexResponse {
}
export declare enum IndexState {
    UNSPECIFIED = "INDEX_STATE_UNSPECIFIED",
    BUILDING = "INDEX_STATE_BUILDING",
    READY = "INDEX_STATE_READY"
}
export interface IndexDefinition {
    name: string;
    fields: IndexField[];
    conditions: IndexCondition[];
    conditionCombinator: ConditionCombinator;
    state: IndexState;
}
export interface ListIndexesResponse {
    indexes: IndexDefinition[];
}
export interface GetIndexResponse {
    index: IndexDefinition;
}
export declare enum StorageBackend {
    UNSPECIFIED = "STORAGE_BACKEND_UNSPECIFIED",
    POSTGRES = "STORAGE_BACKEND_POSTGRES",
    SQLITE = "STORAGE_BACKEND_SQLITE"
}
export declare enum ServerCapability {
    UNSPECIFIED = "SERVER_CAPABILITY_UNSPECIFIED",
    COMMAND_CONTEXT_CONSISTENCY = "SERVER_CAPABILITY_COMMAND_CONTEXT_CONSISTENCY",
    CATCH_UP_SUBSCRIPTIONS = "SERVER_CAPABILITY_CATCH_UP_SUBSCRIPTIONS",
    INDEX_MANAGEMENT = "SERVER_CAPABILITY_INDEX_MANAGEMENT",
    BOUNDARY_CATALOG = "SERVER_CAPABILITY_BOUNDARY_CATALOG",
    GRPC_HEALTH = "SERVER_CAPABILITY_GRPC_HEALTH",
    QUERY = "SERVER_CAPABILITY_QUERY",
    DEFINITIONS = "SERVER_CAPABILITY_DEFINITIONS"
}
export interface ServerInfo {
    version: string;
    gitCommit: string;
    buildTime: string;
    backend: StorageBackend;
    nodeId: string;
    capabilities: ServerCapability[];
}
/**
 * Logger interface for client logging
 */
export interface Logger {
    debug(message: string, ...args: any[]): void;
    info(message: string, ...args: any[]): void;
    warn(message: string, ...args: any[]): void;
    error(message: string, ...args: any[]): void;
}
export interface EventStoreClientOptions {
    /**
     * Server hostname or DNS name. Can be a comma-separated list of hosts for load balancing.
     * If using DNS-based load balancing, provide a single DNS name that resolves to multiple IPs.
     */
    host?: string;
    /**
     * Server port. Required when using a single host or comma-separated hosts.
     * Not required when using a target string.
     */
    port?: number;
    /**
     * Alternative to host:port. A fully qualified gRPC target string in the format:
     * dns:[//authority/]host[:port] or ipv4:host:port or ipv6:[host]:port
     * Examples: "dns:///eventstore.example.com:5005", "ipv4:10.0.0.10:5005"
     * When provided, this takes precedence over host and port.
     */
    target?: string;
    /**
     * gRPC credentials for secure connections
     */
    credentials?: grpc.ChannelCredentials;
    /**
     * Load balancing policy to use. Options: 'round_robin', 'pick_first'
     * - round_robin: Distributes requests across all available servers
     * - pick_first: Connects to the first available server
     */
    loadBalancingPolicy?: 'round_robin' | 'pick_first';
    /**
     * Additional @grpc/grpc-js channel options. Orisun sets high-throughput
     * defaults for message size and HTTP/2 flow control; values here override
     * those defaults.
     */
    channelOptions?: grpc.ChannelOptions;
    /**
     * Custom logger implementation
     */
    logger?: Logger;
    /**
     * Enable or disable logging
     */
    enableLogging?: boolean;
}
/**
 * orisun client operations
 */
export declare class EventStoreClient {
    private client;
    private channel;
    private logger;
    private disposed;
    constructor(options?: EventStoreClientOptions);
    private logConnection;
    private mapEvent;
    private validateSaveRequest;
    private grpcEvents;
    private invokeSave;
    /** Save a batch using the single-query client API. */
    saveEvents(request: SaveEventsRequest): Promise<WriteResult>;
    /**
     * Save events after atomically validating every consistency observation.
     */
    saveEventsV2(request: SaveEventsV2Request): Promise<WriteResult>;
    /** Retrieve the complete observations checked when a write committed. */
    getWriteContext(request: GetWriteContextRequest): Promise<WriteContext>;
    /**
     * Get events from a boundary
     * @throws {Error} If the request is invalid or the operation fails
     */
    getEvents(request: GetEventsRequest): Promise<Event[]>;
    /**
     * Get the latest event matching each criterion from one server-side read snapshot.
     *
     * Pair the returned contextPosition with the same combined criteria as one
     * SaveEventsV2 consistency observation. The position belongs to the complete
     * OR query, not to an individual criterion.
     */
    getLatestByCriteria(request: GetLatestByCriteriaRequest): Promise<GetLatestByCriteriaResponse>;
    /**
     * Subscribe to events using async iteration (for await...of)
     * @param request The subscription request
     * @param onEvent Event handler function
     * @param onError Optional error handler function
     * @returns gRPC stream that can be cancelled
     */
    subscribeToEvents(request: SubscribeRequest, onEvent: (event: Event) => Promise<void>, onError?: (error: Error) => void): grpc.ClientReadableStream<any>;
    /**
     * Read matching events once, the latest match of each criterion, the rows of a
     * view, or, with follow, every new event until you leave the loop or abort.
     *
     * Delivery is at least once across calls: store the position of the last event
     * you handled, and continue from it with afterPosition.
     */
    query(request: QueryRequest, options?: CallOptions): AsyncGenerator<QueryResponse, void, void>;
    private readQuery;
    private mapQueryResponse;
    /** Judge the events already in a boundary by a proposed rule. Saves nothing. */
    dryRunRule(request: TryDefinitionRequest, options?: CallOptions): Promise<DryRunRuleResponse>;
    /** Build a proposed view from the whole log and return its first rows. Saves nothing. */
    previewView(request: TryDefinitionRequest, options?: CallOptions): Promise<PreviewViewResponse>;
    /** Return the first requests that a proposed reaction would save now. Saves nothing. */
    previewReaction(request: TryDefinitionRequest, options?: CallOptions): Promise<PreviewReactionResponse>;
    private tryDefinition;
    private requireRequest;
    private grpcOptions;
    private requestError;
    private mapObservation;
    private mapMissingIndexes;
    private mapIndexFields;
    /**
     * Close the client connection and clean up resources
     */
    close(): void;
    /**
     * Ping the server to check connectivity
     * @returns Promise<void> Resolves if the server responds successfully
     */
    ping(): Promise<void>;
    /**
     * Return build, backend, node identity, and capability information for the
     * server that handles this call.
     */
    getServerInfo(): Promise<ServerInfo>;
    createIndex(request: CreateIndexRequest): Promise<CreateIndexResponse>;
    dropIndex(request: DropIndexRequest): Promise<DropIndexResponse>;
    listIndexes(boundary: string): Promise<ListIndexesResponse>;
    getIndex(boundary: string, name: string): Promise<GetIndexResponse>;
    private mapIndexDefinition;
    /**
     * Check if the client is connected to the server
     * @returns Promise<boolean> True if connected, false otherwise
     */
    healthCheck(): Promise<boolean>;
}
//# sourceMappingURL=client.d.ts.map