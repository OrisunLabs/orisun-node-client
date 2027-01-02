import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import {promisify} from 'util';
import * as path from 'path';

// Client-friendly interfaces that match the expected API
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
 query: { expectedPosition: Position; subsetQuery?: Query; };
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

export type QueryResponse =
    | {type: 'event'; event: Event}
    /** The result for one criterion, in request order. */
    | {type: 'latest'; event?: Event}
    /** The newest matching position, after every existing match. */
    | {type: 'contextPosition'; position: Position}
    | {type: 'row'; data: any; cursor: string}
    /** total is the index of the total in the request. sum is a decimal in text. */
    | {type: 'total'; total: number; by: string; count: number; sum: string};

export interface CallOptions {
    /** Fail if the whole call takes longer. There is no limit by default. */
    timeoutMs?: number;
    signal?: AbortSignal;
}

export interface TryDefinitionRequest {
    boundary: string;
    /** The data of the event that would define it. */
    definition: any;
    /** The most violations, rows, or requests to return. Returns only the counts if it is left out. */
    limit?: number;
}

export interface DryRunRuleResponse {
    /** Events that the rule judges, and those of them that break it. */
    evaluated: number;
    rejected: number;
    /** The earliest rejected events. */
    violations: {position: Position; reason: string}[];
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
    requests: {row: any; eventType: string; data?: any; problem: string}[];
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

// Preserve int64 values outside JavaScript's safe integer range for CCC reuse.
function positionValue(value: string | number): string | number {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : String(value);
}

function positionToGrpc(position?: Position): any {
    return position && {commit_position: position.commitPosition, prepare_position: position.preparePosition};
}

function positionFromGrpc(position: any): Position {
    return {
        commitPosition: positionValue(position?.commit_position ?? '-1'),
        preparePosition: positionValue(position?.prepare_position ?? '-1')
    };
}

export enum ValueType {
    TEXT = 'TEXT',
    NUMERIC = 'NUMERIC',
    BOOLEAN = 'BOOLEAN',
    TIMESTAMPTZ = 'TIMESTAMPTZ'
}

export enum ConditionCombinator {
    AND = 'AND',
    OR = 'OR'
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

export enum IndexState {
    UNSPECIFIED = 'INDEX_STATE_UNSPECIFIED',
    BUILDING = 'INDEX_STATE_BUILDING',
    READY = 'INDEX_STATE_READY'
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

export enum StorageBackend {
    UNSPECIFIED = 'STORAGE_BACKEND_UNSPECIFIED',
    POSTGRES = 'STORAGE_BACKEND_POSTGRES',
    SQLITE = 'STORAGE_BACKEND_SQLITE'
}

export enum ServerCapability {
    UNSPECIFIED = 'SERVER_CAPABILITY_UNSPECIFIED',
    COMMAND_CONTEXT_CONSISTENCY = 'SERVER_CAPABILITY_COMMAND_CONTEXT_CONSISTENCY',
    CATCH_UP_SUBSCRIPTIONS = 'SERVER_CAPABILITY_CATCH_UP_SUBSCRIPTIONS',
    INDEX_MANAGEMENT = 'SERVER_CAPABILITY_INDEX_MANAGEMENT',
    BOUNDARY_CATALOG = 'SERVER_CAPABILITY_BOUNDARY_CATALOG',
    GRPC_HEALTH = 'SERVER_CAPABILITY_GRPC_HEALTH',
    QUERY = 'SERVER_CAPABILITY_QUERY',
    DEFINITIONS = 'SERVER_CAPABILITY_DEFINITIONS'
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
 * Validates client options and throws errors for invalid configurations
 */
function validateClientOptions(options: EventStoreClientOptions): void {
    // Validate connection options
    if (!options.target && !options.host) {
        throw new Error('Either host or target must be provided');
    }

    if (options.host && !options.target && !options.port) {
        throw new Error('Port must be provided when using host without target');
    }

    if (options.port && (options.port < 1 || options.port > 65535)) {
        throw new Error('Port must be between 1 and 65535');
    }

    // Validate load balancing policy
    if (options.loadBalancingPolicy &&
        !['round_robin', 'pick_first'].includes(options.loadBalancingPolicy)) {
        throw new Error('loadBalancingPolicy must be either "round_robin" or "pick_first"');
    }
}

/**
 * Default no-op logger that doesn't log anything
 */
class NoopLogger implements Logger {
    debug(message: string, ...args: any[]): void {
    }

    info(message: string, ...args: any[]): void {
    }

    warn(message: string, ...args: any[]): void {
    }

    error(message: string, ...args: any[]): void {
    }
}

const ORISUN_DEFAULT_MAX_MESSAGE_SIZE = 100 * 1024 * 1024;
const ORISUN_DEFAULT_FLOW_CONTROL_WINDOW = 1024 * 1024;

/**
 * orisun client operations
 */
export class EventStoreClient {
    private client: any;
    private channel!: grpc.Channel;
    private logger: Logger;
    private disposed: boolean = false;

    constructor(options: EventStoreClientOptions = {}) {
        // Validate options
        validateClientOptions(options);

        const {
            host = 'localhost',
            port = 5005,
            target,
            credentials = grpc.credentials.createInsecure(),
            loadBalancingPolicy = 'round_robin',
            channelOptions: userChannelOptions = {},
            logger,
            enableLogging = false
        } = options;

        // Initialize logger
        this.logger = enableLogging ? (logger || console) : new NoopLogger();

        // Load the protobuf definition
        const PROTO_PATH = path.join(__dirname, '../protos/eventstore.proto');
        const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
            keepCase: true,
            longs: String,
            enums: String,
            defaults: true,
            oneofs: true,
        });

        const eventStoreProto = grpc.loadPackageDefinition(packageDefinition) as any;

        // Create the client with keep-alive options and load balancing
        const channelOptions: grpc.ChannelOptions = {
            // 'grpc.keepalive_time_ms': keepaliveTimeMs,
            // 'grpc.keepalive_timeout_ms': keepaliveTimeoutMs,
            // 'grpc.keepalive_permit_without_calls': keepalivePermitWithoutCalls ? 1 : 0,
            // 'grpc.http2.min_time_between_pings_ms': keepaliveTimeMs,
            // 'grpc.http2.max_pings_without_data': 0,
            'grpc.max_receive_message_length': ORISUN_DEFAULT_MAX_MESSAGE_SIZE,
            'grpc.max_send_message_length': ORISUN_DEFAULT_MAX_MESSAGE_SIZE,
            'grpc-node.flow_control_window': ORISUN_DEFAULT_FLOW_CONTROL_WINDOW,
            'grpc.lb_policy_name': loadBalancingPolicy,
            'grpc.service_config': JSON.stringify({
                loadBalancingConfig: [{[loadBalancingPolicy]: {}}]
            }),
            ...userChannelOptions
        };

        // Determine the target string
        let targetString: string;

        if (target) {
            // Use the provided target string directly
            targetString = target;
        } else if (host.includes(',')) {
            // Handle comma-separated list of hosts for manual load balancing
            const hosts = host.split(',').map(h => h.trim());
            targetString = hosts.map(h => `${h}:${port}`).join(',');
        } else {
            // Standard host:port format
            targetString = `${host}:${port}`;
        }

        this.client = new eventStoreProto.orisun.EventStore(
            targetString,
            credentials,
            channelOptions
        );

        // Set up logger
        this.logger = options.logger || {
            debug: () => {
            },
            info: () => {
            },
            warn: () => {
            },
            error: () => {
            }
        };

        if (options.enableLogging) {
            this.logger.info('EventStoreClient initialized');
        }

        // Perform mandatory health check immediately after connection
        // Use setImmediate to perform health check after constructor completes
        setImmediate(async () => {
            // Skip health check if client has been disposed
            if (this.disposed) {
                return;
            }

            // Skip health check during testing
            if (process.env.NODE_ENV === 'test') {
                this.logger.info('Skipping health check during testing');
                return;
            }

            try {
                const isHealthy = await this.healthCheck();
                if (!isHealthy) {
                    const error = new Error('EventStore connection health check failed');
                    this.logger.error('Initial health check failed:', error);
                    throw error;
                }
                this.logger.info('Initial health check passed - connection established');
            } catch (error) {
                this.logger.error('Initial health check error:', error);
                throw error;
            }
        });
    }

    private mapEvent(event: any): Event {
        const position = {
            commitPosition: positionValue(event.position?.commit_position || '0'),
            preparePosition: positionValue(event.position?.prepare_position || '0')
        };
        const dateCreated = event.date_created
            ? new Date(Number(event.date_created.seconds || '0') * 1000 + Math.floor(Number(event.date_created.nanos || 0) / 1000000)).toISOString()
            : new Date().toISOString();

        try {
            return {
                writeId: event.write_id || '',
                eventType: event.event_type,
                data: JSON.parse(event.data),
                metadata: JSON.parse(event.metadata || '{}'),
                position,
                dateCreated
            };
        } catch (parseError) {
            this.logger.error(`Failed to parse event data or metadata: ${(parseError as Error).message}`);
            return {
                writeId: event.write_id || '',
                eventType: event.event_type,
                data: event.data,
                metadata: event.metadata || '{}',
                position,
                dateCreated
            };
        }
    }

    private validateSaveRequest(request: {boundary: string; events: EventToSave[]} | null | undefined, requestName: string): void {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!request) {
            throw new Error(`${requestName} cannot be null or undefined`);
        }
        if (!request.boundary) {
            throw new Error('Boundary is required');
        }
        if (!request.events || !Array.isArray(request.events) || request.events.length === 0) {
            throw new Error('At least one event is required');
        }
        request.events.forEach((event, index) => {
            if (!event.eventType) {
                throw new Error(`Event at index ${index} is missing eventType`);
            }
            if (event.data === undefined || event.data === null) {
                throw new Error(`Event at index ${index} is missing data`);
            }
        });
    }

    private grpcEvents(events: EventToSave[]): any[] {
        return events.map(event => ({
            event_type: event.eventType,
            data: JSON.stringify(event.data),
            metadata: JSON.stringify(event.metadata || {}),
            ...(event.needsRule && {needs_rule: true})
        }));
    }

    private async invokeSave(method: 'saveEvents' | 'saveEventsV2', grpcRequest: any, eventCount: number): Promise<WriteResult> {
        try {
            const operation = method === 'saveEventsV2' ? 'save events v2' : 'save events';
            const response = await new Promise<any>((resolve, reject) => {
                this.client[method](grpcRequest, (error: any, result: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(result);
                });
            });

            return {
                writeId: response.write_id || '',
                logPosition: {
                    commitPosition: positionValue(response.log_position?.commit_position ?? '0'),
                    preparePosition: positionValue(response.log_position?.prepare_position ?? '0')
                }
            };
        } catch (error) {
            this.logger.error('Failed to save events:', error);
            const enhancedError = new Error(`Failed to save events: ${(error as Error).message}`);
            enhancedError.stack = (error as Error).stack;
            (enhancedError as any).originalError = error;
            (enhancedError as any).eventCount = eventCount;
            throw enhancedError;
        }
    }

    /** Save a batch using the single-query client API. */
    async saveEvents(request: SaveEventsRequest): Promise<WriteResult> {
        this.validateSaveRequest(request, 'SaveEventsRequest');
        const query = request.query?.subsetQuery;
        return this.saveEventsV2({
            boundary: request.boundary,
            events: request.events,
            consistency: query?.criteria?.length ? [{
                query,
                position: request.query.expectedPosition || {commitPosition: -1, preparePosition: -1}
            }] : []
        });
    }

    /**
     * Save events after atomically validating every consistency observation.
     */
    async saveEventsV2(request: SaveEventsV2Request): Promise<WriteResult> {
        this.validateSaveRequest(request, 'SaveEventsV2Request');

        const consistency = request.consistency || [];
        consistency.forEach((observation, observationIndex) => {
            if (!observation?.query || !observation.position) {
                throw new Error(`Consistency observation at index ${observationIndex} must include query and position`);
            }
            if (!Array.isArray(observation.query.criteria) || observation.query.criteria.length === 0) {
                throw new Error(`Consistency observation at index ${observationIndex} must include at least one criterion`);
            }
            observation.query.criteria.forEach((criterion, criterionIndex) => {
                if (!criterion || !Array.isArray(criterion.tags) || criterion.tags.length === 0) {
                    throw new Error(`Criterion at index ${criterionIndex} in consistency observation ${observationIndex} must include at least one tag`);
                }
            });
        });

        const grpcRequest = {
            boundary: request.boundary,
            events: this.grpcEvents(request.events),
            consistency: consistency.map(observation => ({
                query: observation.query,
                position: {
                    commit_position: observation.position.commitPosition,
                    prepare_position: observation.position.preparePosition
                }
            }))
        };

        return this.invokeSave('saveEventsV2', grpcRequest, request.events.length);
    }

    /** Retrieve the complete observations checked when a write committed. */
    async getWriteContext(request: GetWriteContextRequest): Promise<WriteContext> {
        if (this.disposed) throw new Error('Client has been disposed');
        if (!request?.boundary || !request.writeId) {
            throw new Error('Boundary and write ID are required');
        }
        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getWriteContext(
                    {boundary: request.boundary, write_id: request.writeId},
                    (error: any, result: any) => error ? reject(error) : resolve(result)
                );
            });
            return {
                writeId: response.write_id,
                consistency: (response.consistency || []).map((observation: any) => ({
                    query: observation.query,
                    position: {
                        commitPosition: positionValue(observation.position.commit_position),
                        preparePosition: positionValue(observation.position.prepare_position)
                    }
                }))
            };
        } catch (error) {
            const enhancedError = new Error(`Failed to get write context: ${(error as Error).message}`);
            (enhancedError as any).originalError = error;
            (enhancedError as any).boundary = request.boundary;
            (enhancedError as any).writeId = request.writeId;
            throw enhancedError;
        }
    }

    /**
     * Get events from a boundary
     * @throws {Error} If the request is invalid or the operation fails
     */
    async getEvents(request: GetEventsRequest): Promise<Event[]> {
        // Check if client is disposed
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        if (!request) {
            throw new Error('GetEventsRequest cannot be null or undefined');
        }

        if (!request.boundary) {
            throw new Error('Boundary is required');
        }

        // Validate count if provided
        if (request.count !== undefined && request.count <= 0) {
            throw new Error('Count must be greater than 0');
        }

        const countValue = request.count || 100;
        this.logger.debug(`Setting count to: ${countValue}`);

        // Use plain object instead of protobuf classes
        const grpcRequest: any = {
            boundary: request.boundary,
            count: countValue,
            direction: request.direction === 'DESC' ? 1 : 0 // DESC = 1, ASC = 0
        };

        if (request.query) {
            grpcRequest.query = request.query;
        }

        if (request.fromPosition) {
            grpcRequest.from_position = {
                commit_position: request.fromPosition.commitPosition,
                prepare_position: request.fromPosition.preparePosition
            };
        }

        this.logger.debug(`Getting events with count: ${countValue}`);

        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getEvents(grpcRequest, (error: any, response: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }

                    resolve(response);
                });
            });

            if (!response || !response.events || response.events.length === 0) {
                this.logger.warn(`No events returned`);
                return [];
            }

            const events = response.events.map((event: any) => this.mapEvent(event));

            this.logger.debug(`Successfully retrieved ${events.length} events`);
            return events;
        } catch (error) {
            this.logger.error(`Failed to get events:`, error);

            // Enhance error with context
            const enhancedError = new Error(
                `Failed to get events: ${(error as Error).message}`
            );
            enhancedError.stack = (error as Error).stack;
            (enhancedError as any).originalError = error;
            (enhancedError as any).boundary = request.boundary;

            throw enhancedError;
        }
    }

    /**
     * Get the latest event matching each criterion from one server-side read snapshot.
     *
     * Pair the returned contextPosition with the same combined criteria as one
     * SaveEventsV2 consistency observation. The position belongs to the complete
     * OR query, not to an individual criterion.
     */
    async getLatestByCriteria(request: GetLatestByCriteriaRequest): Promise<GetLatestByCriteriaResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        if (!request) {
            throw new Error('GetLatestByCriteriaRequest cannot be null or undefined');
        }

        if (!request.boundary) {
            throw new Error('Boundary is required');
        }

        if (!request.criteria || !Array.isArray(request.criteria) || request.criteria.length === 0) {
            throw new Error('At least one criterion is required');
        }

        request.criteria.forEach((criterion, index) => {
            if (!criterion || !criterion.tags || !Array.isArray(criterion.tags) || criterion.tags.length === 0) {
                throw new Error(`Criterion at index ${index} must include at least one tag`);
            }
        });

        const grpcRequest = {
            boundary: request.boundary,
            criteria: request.criteria
        };

        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getLatestByCriteria(grpcRequest, (error: any, response: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });

            return {
                results: (response.results || []).map((result: any) => ({
                    criterion: result.criterion,
                    event: result.event ? this.mapEvent(result.event) : undefined
                })),
                contextPosition: {
                    commitPosition: positionValue(response.context_position?.commit_position || '-1'),
                    preparePosition: positionValue(response.context_position?.prepare_position || '-1')
                }
            };
        } catch (error) {
            this.logger.error(`Failed to get latest events by criteria:`, error);
            const enhancedError = new Error(
                `Failed to get latest events by criteria: ${(error as Error).message}`
            );
            enhancedError.stack = (error as Error).stack;
            (enhancedError as any).originalError = error;
            (enhancedError as any).boundary = request.boundary;
            throw enhancedError;
        }
    }

    /**
     * Subscribe to events using async iteration (for await...of)
     * @param request The subscription request
     * @param onEvent Event handler function
     * @param onError Optional error handler function
     * @returns gRPC stream that can be cancelled
     */
    subscribeToEvents(
        request: SubscribeRequest,
        onEvent: (event: Event) => Promise<void>,
        onError?: (error: Error) => void
    ): grpc.ClientReadableStream<any> {
        // Check if client is disposed
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        if (!request) {
            throw new Error('SubscribeRequest cannot be null or undefined');
        }

        if (!request.boundary) {
            throw new Error('Boundary is required');
        }

        if (!request.subscriberName) {
            throw new Error('Subscriber name is required');
        }

        if (!onEvent || typeof onEvent !== 'function') {
            throw new Error('Event handler function is required');
        }

        this.logger.debug(`Subscribing with subscriber '${request.subscriberName}' (async)`);

        let stream: grpc.ClientReadableStream<any>;

        try {
            // Subscribe to all events - use plain object
            const grpcRequest: any = {
                subscriber_name: request.subscriberName,
                boundary: request.boundary,
            };

            if (request.afterPosition) {
                grpcRequest.after_position = {
                    commit_position: request.afterPosition.commitPosition,
                    prepare_position: request.afterPosition.preparePosition
                };
            }

            if (request.query) {
                grpcRequest.query = request.query;
            }

            stream = this.client.catchUpSubscribeToEvents(grpcRequest);

        } catch (error) {
            this.logger.error(`Failed to create subscription: `, error);

            // Enhance error with context
            const enhancedError = new Error(
                `Failed to create subscription: ${(error as Error).message}`
            );
            enhancedError.stack = (error as Error).stack;
            (enhancedError as any).originalError = error;
            (enhancedError as any).subscriberName = request.subscriberName;

            throw enhancedError;
        }

        this.logger.debug(`Successfully subscribed to eventstore (async)`);

        // Start async iteration in background
        (async () => {
            try {
                // Use for await...of for cleaner async iteration
                for await (const event of stream) {
                    try {
                        const parsedEvent: Event = {
                            writeId: event.write_id || '',
                            eventType: event.event_type,
                            data: JSON.parse(event.data),
                            metadata: JSON.parse(event.metadata || '{}'),
                            position: {
                                commitPosition: positionValue(event.position?.commit_position || '0'),
                                preparePosition: positionValue(event.position?.prepare_position || '0')
                            },
                            dateCreated: event.date_created ? new Date(Number(event.date_created.seconds) * 1000 + Math.floor(event.date_created.nanos / 1000000)).toISOString() : new Date().toISOString()
                        };

                        // Events are processed sequentially with await
                        await onEvent(parsedEvent);
                    } catch (parseError) {
                        this.logger.error(`Failed to parse event data or metadata: ${(parseError as Error).message}`);

                        // Call error handler with enhanced error
                        const enhancedError = new Error(
                            `Failed to parse event: ${(parseError as Error).message}`
                        );
                        enhancedError.stack = (parseError as Error).stack;
                        (enhancedError as any).originalError = parseError;
                        (enhancedError as any).eventType = event.event_type;
                        (enhancedError as any).position = {
                            commitPosition: positionValue(event.position?.commit_position || '0'),
                            preparePosition: positionValue(event.position?.prepare_position || '0')
                        };

                        if (onError) {
                            onError(enhancedError);
                        } else {
                            this.logger.error('Subscription parse error:', enhancedError);
                        }
                    }
                }

                this.logger.debug(`Subscription ended (async)`);
            } catch (error) {
                this.logger.error(`Subscription error:`, error);

                // Enhance error with context
                const enhancedError = new Error(
                    `Subscription error: ${(error as Error).message}`
                );
                enhancedError.stack = (error as Error).stack;
                (enhancedError as any).originalError = error;
                (enhancedError as any).subscriberName = request.subscriberName;

                if (onError) {
                    onError(enhancedError);
                } else {
                    this.logger.error('Unhandled subscription error:', enhancedError);
                }
            }
        })();

        return stream;
    }

    /**
     * Read matching events once, the latest match of each criterion, the rows of a
     * view, or, with follow, every new event until you leave the loop or abort.
     *
     * Delivery is at least once across calls: store the position of the last event
     * you handled, and continue from it with afterPosition.
     */
    query(request: QueryRequest, options: CallOptions = {}): AsyncGenerator<QueryResponse, void, void> {
        this.requireRequest(request);
        const {view} = request;
        return this.readQuery(request.boundary, {
            boundary: request.boundary,
            query: request.query,
            after_position: positionToGrpc(request.afterPosition),
            direction: request.direction || 'ASC',
            limit: request.limit || 0,
            latest_per_criterion: request.latestPerCriterion || false,
            follow: request.follow || false,
            subscriber_name: request.subscriberName || '',
            view: view && {
                name: view.name,
                order_by: (view.orderBy || []).map(({field, descending}) => ({field, descending: descending || false})),
                after_row: view.afterRow || '',
                reached: positionToGrpc(view.reached),
                totals: (view.totals || []).map(({query, sum, by}) => ({query, sum: sum || '', by: by || ''}))
            }
        }, options);
    }

    private async *readQuery(boundary: string, grpcRequest: any, options: CallOptions): AsyncGenerator<QueryResponse, void, void> {
        const {signal} = options;
        signal?.throwIfAborted();
        const stream: grpc.ClientReadableStream<any> = this.client.query(grpcRequest, this.grpcOptions(options));
        const cancel = () => stream.cancel();
        signal?.addEventListener('abort', cancel, {once: true});
        // Cancelling makes the stream fail after the loop has stopped listening.
        stream.on('error', () => {});
        try {
            for await (const response of stream) {
                const mapped = this.mapQueryResponse(response);
                if (mapped) yield mapped;
            }
        } catch (error) {
            throw this.requestError('query', error, boundary, signal);
        } finally {
            signal?.removeEventListener('abort', cancel);
            stream.cancel();
        }
    }

    private mapQueryResponse(response: any): QueryResponse | undefined {
        switch (response.response) {
            case 'event':
                return {type: 'event', event: this.mapEvent(response.event)};
            case 'latest':
                return {type: 'latest', event: response.latest.event ? this.mapEvent(response.latest.event) : undefined};
            case 'context_position':
                return {type: 'contextPosition', position: positionFromGrpc(response.context_position)};
            case 'row':
                return {type: 'row', data: JSON.parse(response.row.data), cursor: response.row.cursor};
            case 'total': {
                const {total, by, count, sum} = response.total;
                return {type: 'total', total, by, count: Number(count), sum};
            }
        }
        return undefined;
    }

    /** Judge the events already in a boundary by a proposed rule. Saves nothing. */
    async dryRunRule(request: TryDefinitionRequest, options: CallOptions = {}): Promise<DryRunRuleResponse> {
        const response = await this.tryDefinition('dryRunRule', request, options);
        return {
            evaluated: Number(response.evaluated),
            rejected: Number(response.rejected),
            violations: (response.violations || []).map((violation: any) => ({
                position: positionFromGrpc(violation.position), reason: violation.reason
            })),
            unseenFields: response.unseen_fields || [],
            missingIndexes: this.mapMissingIndexes(response.missing_indexes)
        };
    }

    /** Build a proposed view from the whole log and return its first rows. Saves nothing. */
    async previewView(request: TryDefinitionRequest, options: CallOptions = {}): Promise<PreviewViewResponse> {
        const response = await this.tryDefinition('previewView', request, options);
        return {
            rows: (response.rows || []).map((row: string) => JSON.parse(row)),
            count: Number(response.count),
            failure: response.failure || '',
            missingIndexes: this.mapMissingIndexes(response.missing_indexes),
            definitions: this.mapObservation(response.definitions)
        };
    }

    /** Return the first requests that a proposed reaction would save now. Saves nothing. */
    async previewReaction(request: TryDefinitionRequest, options: CallOptions = {}): Promise<PreviewReactionResponse> {
        const response = await this.tryDefinition('previewReaction', request, options);
        return {
            requests: (response.requests || []).map((item: any) => ({
                row: JSON.parse(item.row),
                eventType: item.event_type,
                data: item.data ? JSON.parse(item.data) : undefined,
                problem: item.problem || ''
            })),
            due: Number(response.due),
            later: Number(response.later),
            definitions: this.mapObservation(response.definitions)
        };
    }

    private async tryDefinition(
        method: 'dryRunRule' | 'previewView' | 'previewReaction', request: TryDefinitionRequest, options: CallOptions
    ): Promise<any> {
        this.requireRequest(request);
        if (!request.definition) {
            throw new Error('Definition is required');
        }
        const {signal} = options;
        signal?.throwIfAborted();
        let cancel = () => {};
        try {
            return await new Promise<any>((resolve, reject) => {
                const call = this.client[method]({
                    boundary: request.boundary, definition: JSON.stringify(request.definition), limit: request.limit || 0
                }, this.grpcOptions(options), (error: any, response: any) => error ? reject(error) : resolve(response));
                cancel = () => call.cancel();
                signal?.addEventListener('abort', cancel, {once: true});
            });
        } catch (error) {
            throw this.requestError(method, error, request.boundary, signal);
        } finally {
            signal?.removeEventListener('abort', cancel);
        }
    }

    private requireRequest(request: {boundary: string}): void {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!request?.boundary) {
            throw new Error('Boundary is required');
        }
    }

    private grpcOptions(options: CallOptions): any {
        return options.timeoutMs === undefined ? {} : {deadline: Date.now() + options.timeoutMs};
    }

    private requestError(operation: string, error: unknown, boundary: string, signal?: AbortSignal): unknown {
        if (signal?.aborted) {
            return signal.reason;
        }
        this.logger.error(`Failed to ${operation}:`, error);
        const enhancedError = new Error(`Failed to ${operation}: ${(error as Error).message}`);
        (enhancedError as any).originalError = error;
        (enhancedError as any).boundary = boundary;
        return enhancedError;
    }

    private mapObservation(observation: any): ConsistencyObservation | undefined {
        return observation ? {query: observation.query, position: positionFromGrpc(observation.position)} : undefined;
    }

    private mapMissingIndexes(indexes: any[]): IndexField[][] {
        return (indexes || []).map(index => this.mapIndexFields(index.fields));
    }

    private mapIndexFields(fields: any[]): IndexField[] {
        return (fields || []).map(field => ({jsonKey: field.json_key, valueType: field.value_type as ValueType}));
    }

    /**
     * Close the client connection and clean up resources
     */
    close(): void {
        if (this.disposed) {
            this.logger.debug('EventStoreClient already disposed');
            return;
        }

        this.logger.debug('Closing EventStoreClient connection');

        try {
            // No rate limiter or circuit breaker to clean up

            // In newer versions of gRPC, we need to close the channel
            if (this.client && typeof this.client.close === 'function') {
                this.client.close();
            } else if (this.client && (this.client as any).channel) {
                // Try to close the underlying channel
                const channel = (this.client as any).channel;
                if (typeof channel.close === 'function') {
                    channel.close();
                }
            }

            this.disposed = true;
            this.logger.debug('EventStoreClient connection closed successfully');
        } catch (error) {
            this.logger.error('Error closing EventStoreClient connection:', error);
            throw new Error(`Failed to close EventStoreClient: ${(error as Error).message}`);
        }
    }

    /**
     * Ping the server to check connectivity
     * @returns Promise<void> Resolves if the server responds successfully
     */
    async ping(): Promise<void> {
        // Check if client is disposed
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        this.logger.debug('Pinging server');

        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.ping({}, (error: any, response: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }

                    setTimeout(() => {
                            resolve(response);
                        },
                        1000
                    );
                });
            });

            this.logger.debug('Ping successful');
        } catch (error) {
            this.logger.error('Ping failed:', error);
            throw new Error(`Ping failed: ${(error as Error).message}`);
        }
    }

    /**
     * Return build, backend, node identity, and capability information for the
     * server that handles this call.
     */
    async getServerInfo(): Promise<ServerInfo> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getServerInfo({}, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });

            return {
                version: response.version,
                gitCommit: response.git_commit,
                buildTime: response.build_time,
                backend: response.backend as StorageBackend,
                nodeId: response.node_id,
                capabilities: (response.capabilities || []) as ServerCapability[]
            };
        } catch (error) {
            this.logger.error('Failed to get server info:', error);
            throw new Error(`Failed to get server info: ${(error as Error).message}`);
        }
    }

    async createIndex(request: CreateIndexRequest): Promise<CreateIndexResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        if (!request) {
            throw new Error('CreateIndexRequest cannot be null or undefined');
        }

        if (!request.boundary) {
            throw new Error('Boundary is required');
        }

        if (!request.name) {
            throw new Error('Index name is required');
        }

        if (!request.fields || !Array.isArray(request.fields) || request.fields.length === 0) {
            throw new Error('Fields must be a non-empty array');
        }

        this.logger.debug(`Creating index '${request.name}' for boundary '${request.boundary}'`);

        const grpcRequest = {
            boundary: request.boundary,
            name: request.name,
            fields: request.fields.map(f => ({
                json_key: f.jsonKey,
                value_type: f.valueType
            })),
            conditions: (request.conditions || []).map(c => ({
                key: c.key,
                operator: c.operator,
                value: c.value
            })),
            condition_combinator: request.conditionCombinator || ConditionCombinator.AND
        };

        try {
            await new Promise<any>((resolve, reject) => {
                this.client.createIndex(grpcRequest, (error: any, response: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });

            this.logger.info(`Successfully created index '${request.name}' for boundary '${request.boundary}'`);
            return {};
        } catch (error) {
            this.logger.error(`Failed to create index:`, error);
            throw new Error(`Failed to create index: ${(error as Error).message}`);
        }
    }

    async dropIndex(request: DropIndexRequest): Promise<DropIndexResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        if (!request) {
            throw new Error('DropIndexRequest cannot be null or undefined');
        }

        if (!request.boundary) {
            throw new Error('Boundary is required');
        }

        if (!request.name) {
            throw new Error('Index name is required');
        }

        this.logger.debug(`Dropping index '${request.name}' for boundary '${request.boundary}'`);

        try {
            await new Promise<any>((resolve, reject) => {
                this.client.dropIndex({
                    boundary: request.boundary,
                    name: request.name
                }, (error: any, response: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });

            this.logger.info(`Successfully dropped index '${request.name}' for boundary '${request.boundary}'`);
            return {};
        } catch (error) {
            this.logger.error(`Failed to drop index:`, error);
            throw new Error(`Failed to drop index: ${(error as Error).message}`);
        }
    }

    async listIndexes(boundary: string): Promise<ListIndexesResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!boundary) {
            throw new Error('Boundary is required');
        }
        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.listIndexes({boundary}, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {
                indexes: (response.indexes || []).map((index: any) => this.mapIndexDefinition(index))
            };
        } catch (error) {
            this.logger.error('Failed to list indexes:', error);
            throw new Error(`Failed to list indexes: ${(error as Error).message}`);
        }
    }

    async getIndex(boundary: string, name: string): Promise<GetIndexResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!boundary) {
            throw new Error('Boundary is required');
        }
        if (!name) {
            throw new Error('Index name is required');
        }
        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getIndex({boundary, name}, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {index: this.mapIndexDefinition(response.index)};
        } catch (error) {
            this.logger.error('Failed to get index:', error);
            throw new Error(`Failed to get index: ${(error as Error).message}`);
        }
    }

    private mapIndexDefinition(index: any): IndexDefinition {
        return {
            name: index.name,
            fields: this.mapIndexFields(index.fields),
            conditions: (index.conditions || []).map((condition: any) => ({
                key: condition.key,
                operator: condition.operator,
                value: condition.value
            })),
            conditionCombinator: index.condition_combinator as ConditionCombinator,
            state: index.state as IndexState
        };
    }

    /**
     * Check if the client is connected to the server
     * @returns Promise<boolean> True if connected, false otherwise
     */
    async healthCheck(): Promise<boolean> {
        // Check if client is disposed
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        this.logger.debug('Performing health check');

        try {
            // Use ping instead of getEvents for health check
            await this.ping();

            // Try to make a simple call to test connectivity
            await this.getEvents({
                boundary: 'orisun_admin',
                count: 1
            });
            this.logger.debug('Health check successful');
            return true;
        } catch (error) {
            this.logger.warn('Health check failed:', error);
            return false;
        }
    }
}
