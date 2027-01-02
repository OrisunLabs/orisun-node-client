"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventStoreClient = exports.ServerCapability = exports.StorageBackend = exports.IndexState = exports.ConditionCombinator = exports.ValueType = void 0;
const grpc = __importStar(require("@grpc/grpc-js"));
const protoLoader = __importStar(require("@grpc/proto-loader"));
const path = __importStar(require("path"));
// Preserve int64 values outside JavaScript's safe integer range for CCC reuse.
function positionValue(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : String(value);
}
function positionToGrpc(position) {
    return position && { commit_position: position.commitPosition, prepare_position: position.preparePosition };
}
function positionFromGrpc(position) {
    return {
        commitPosition: positionValue(position?.commit_position ?? '-1'),
        preparePosition: positionValue(position?.prepare_position ?? '-1')
    };
}
var ValueType;
(function (ValueType) {
    ValueType["TEXT"] = "TEXT";
    ValueType["NUMERIC"] = "NUMERIC";
    ValueType["BOOLEAN"] = "BOOLEAN";
    ValueType["TIMESTAMPTZ"] = "TIMESTAMPTZ";
})(ValueType || (exports.ValueType = ValueType = {}));
var ConditionCombinator;
(function (ConditionCombinator) {
    ConditionCombinator["AND"] = "AND";
    ConditionCombinator["OR"] = "OR";
})(ConditionCombinator || (exports.ConditionCombinator = ConditionCombinator = {}));
var IndexState;
(function (IndexState) {
    IndexState["UNSPECIFIED"] = "INDEX_STATE_UNSPECIFIED";
    IndexState["BUILDING"] = "INDEX_STATE_BUILDING";
    IndexState["READY"] = "INDEX_STATE_READY";
})(IndexState || (exports.IndexState = IndexState = {}));
var StorageBackend;
(function (StorageBackend) {
    StorageBackend["UNSPECIFIED"] = "STORAGE_BACKEND_UNSPECIFIED";
    StorageBackend["POSTGRES"] = "STORAGE_BACKEND_POSTGRES";
    StorageBackend["SQLITE"] = "STORAGE_BACKEND_SQLITE";
})(StorageBackend || (exports.StorageBackend = StorageBackend = {}));
var ServerCapability;
(function (ServerCapability) {
    ServerCapability["UNSPECIFIED"] = "SERVER_CAPABILITY_UNSPECIFIED";
    ServerCapability["COMMAND_CONTEXT_CONSISTENCY"] = "SERVER_CAPABILITY_COMMAND_CONTEXT_CONSISTENCY";
    ServerCapability["CATCH_UP_SUBSCRIPTIONS"] = "SERVER_CAPABILITY_CATCH_UP_SUBSCRIPTIONS";
    ServerCapability["INDEX_MANAGEMENT"] = "SERVER_CAPABILITY_INDEX_MANAGEMENT";
    ServerCapability["BOUNDARY_CATALOG"] = "SERVER_CAPABILITY_BOUNDARY_CATALOG";
    ServerCapability["GRPC_HEALTH"] = "SERVER_CAPABILITY_GRPC_HEALTH";
    ServerCapability["QUERY"] = "SERVER_CAPABILITY_QUERY";
    ServerCapability["DEFINITIONS"] = "SERVER_CAPABILITY_DEFINITIONS";
})(ServerCapability || (exports.ServerCapability = ServerCapability = {}));
/**
 * Validates client options and throws errors for invalid configurations
 */
function validateClientOptions(options) {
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
class NoopLogger {
    debug(message, ...args) {
    }
    info(message, ...args) {
    }
    warn(message, ...args) {
    }
    error(message, ...args) {
    }
}
const ORISUN_DEFAULT_MAX_MESSAGE_SIZE = 100 * 1024 * 1024;
const ORISUN_DEFAULT_FLOW_CONTROL_WINDOW = 1024 * 1024;
/**
 * orisun client operations
 */
class EventStoreClient {
    constructor(options = {}) {
        this.disposed = false;
        // Validate options
        validateClientOptions(options);
        const { host = 'localhost', port = 5005, target, credentials = grpc.credentials.createInsecure(), loadBalancingPolicy = 'round_robin', channelOptions: userChannelOptions = {}, logger, enableLogging = false } = options;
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
        const eventStoreProto = grpc.loadPackageDefinition(packageDefinition);
        // Create the client with keep-alive options and load balancing
        const channelOptions = {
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
                loadBalancingConfig: [{ [loadBalancingPolicy]: {} }]
            }),
            ...userChannelOptions
        };
        // Determine the target string
        let targetString;
        if (target) {
            // Use the provided target string directly
            targetString = target;
        }
        else if (host.includes(',')) {
            // Handle comma-separated list of hosts for manual load balancing
            const hosts = host.split(',').map(h => h.trim());
            targetString = hosts.map(h => `${h}:${port}`).join(',');
        }
        else {
            // Standard host:port format
            targetString = `${host}:${port}`;
        }
        this.client = new eventStoreProto.orisun.EventStore(targetString, credentials, channelOptions);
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
            }
            catch (error) {
                this.logger.error('Initial health check error:', error);
                throw error;
            }
        });
    }
    mapEvent(event) {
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
        }
        catch (parseError) {
            this.logger.error(`Failed to parse event data or metadata: ${parseError.message}`);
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
    validateSaveRequest(request, requestName) {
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
    grpcEvents(events) {
        return events.map(event => ({
            event_type: event.eventType,
            data: JSON.stringify(event.data),
            metadata: JSON.stringify(event.metadata || {}),
            ...(event.needsRule && { needs_rule: true })
        }));
    }
    async invokeSave(method, grpcRequest, eventCount) {
        try {
            const operation = method === 'saveEventsV2' ? 'save events v2' : 'save events';
            const response = await new Promise((resolve, reject) => {
                this.client[method](grpcRequest, (error, result) => {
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
        }
        catch (error) {
            this.logger.error('Failed to save events:', error);
            const enhancedError = new Error(`Failed to save events: ${error.message}`);
            enhancedError.stack = error.stack;
            enhancedError.originalError = error;
            enhancedError.eventCount = eventCount;
            throw enhancedError;
        }
    }
    /** Save a batch using the single-query client API. */
    async saveEvents(request) {
        this.validateSaveRequest(request, 'SaveEventsRequest');
        const query = request.query?.subsetQuery;
        return this.saveEventsV2({
            boundary: request.boundary,
            events: request.events,
            consistency: query?.criteria?.length ? [{
                    query,
                    position: request.query.expectedPosition || { commitPosition: -1, preparePosition: -1 }
                }] : []
        });
    }
    /**
     * Save events after atomically validating every consistency observation.
     */
    async saveEventsV2(request) {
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
    async getWriteContext(request) {
        if (this.disposed)
            throw new Error('Client has been disposed');
        if (!request?.boundary || !request.writeId) {
            throw new Error('Boundary and write ID are required');
        }
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.getWriteContext({ boundary: request.boundary, write_id: request.writeId }, (error, result) => error ? reject(error) : resolve(result));
            });
            return {
                writeId: response.write_id,
                consistency: (response.consistency || []).map((observation) => ({
                    query: observation.query,
                    position: {
                        commitPosition: positionValue(observation.position.commit_position),
                        preparePosition: positionValue(observation.position.prepare_position)
                    }
                }))
            };
        }
        catch (error) {
            const enhancedError = new Error(`Failed to get write context: ${error.message}`);
            enhancedError.originalError = error;
            enhancedError.boundary = request.boundary;
            enhancedError.writeId = request.writeId;
            throw enhancedError;
        }
    }
    /**
     * Get events from a boundary
     * @throws {Error} If the request is invalid or the operation fails
     */
    async getEvents(request) {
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
        const grpcRequest = {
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
            const response = await new Promise((resolve, reject) => {
                this.client.getEvents(grpcRequest, (error, response) => {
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
            const events = response.events.map((event) => this.mapEvent(event));
            this.logger.debug(`Successfully retrieved ${events.length} events`);
            return events;
        }
        catch (error) {
            this.logger.error(`Failed to get events:`, error);
            // Enhance error with context
            const enhancedError = new Error(`Failed to get events: ${error.message}`);
            enhancedError.stack = error.stack;
            enhancedError.originalError = error;
            enhancedError.boundary = request.boundary;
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
    async getLatestByCriteria(request) {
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
            const response = await new Promise((resolve, reject) => {
                this.client.getLatestByCriteria(grpcRequest, (error, response) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });
            return {
                results: (response.results || []).map((result) => ({
                    criterion: result.criterion,
                    event: result.event ? this.mapEvent(result.event) : undefined
                })),
                contextPosition: {
                    commitPosition: positionValue(response.context_position?.commit_position || '-1'),
                    preparePosition: positionValue(response.context_position?.prepare_position || '-1')
                }
            };
        }
        catch (error) {
            this.logger.error(`Failed to get latest events by criteria:`, error);
            const enhancedError = new Error(`Failed to get latest events by criteria: ${error.message}`);
            enhancedError.stack = error.stack;
            enhancedError.originalError = error;
            enhancedError.boundary = request.boundary;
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
    subscribeToEvents(request, onEvent, onError) {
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
        let stream;
        try {
            // Subscribe to all events - use plain object
            const grpcRequest = {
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
        }
        catch (error) {
            this.logger.error(`Failed to create subscription: `, error);
            // Enhance error with context
            const enhancedError = new Error(`Failed to create subscription: ${error.message}`);
            enhancedError.stack = error.stack;
            enhancedError.originalError = error;
            enhancedError.subscriberName = request.subscriberName;
            throw enhancedError;
        }
        this.logger.debug(`Successfully subscribed to eventstore (async)`);
        // Start async iteration in background
        (async () => {
            try {
                // Use for await...of for cleaner async iteration
                for await (const event of stream) {
                    try {
                        const parsedEvent = {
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
                    }
                    catch (parseError) {
                        this.logger.error(`Failed to parse event data or metadata: ${parseError.message}`);
                        // Call error handler with enhanced error
                        const enhancedError = new Error(`Failed to parse event: ${parseError.message}`);
                        enhancedError.stack = parseError.stack;
                        enhancedError.originalError = parseError;
                        enhancedError.eventType = event.event_type;
                        enhancedError.position = {
                            commitPosition: positionValue(event.position?.commit_position || '0'),
                            preparePosition: positionValue(event.position?.prepare_position || '0')
                        };
                        if (onError) {
                            onError(enhancedError);
                        }
                        else {
                            this.logger.error('Subscription parse error:', enhancedError);
                        }
                    }
                }
                this.logger.debug(`Subscription ended (async)`);
            }
            catch (error) {
                this.logger.error(`Subscription error:`, error);
                // Enhance error with context
                const enhancedError = new Error(`Subscription error: ${error.message}`);
                enhancedError.stack = error.stack;
                enhancedError.originalError = error;
                enhancedError.subscriberName = request.subscriberName;
                if (onError) {
                    onError(enhancedError);
                }
                else {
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
    query(request, options = {}) {
        this.requireRequest(request);
        const { view } = request;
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
                order_by: (view.orderBy || []).map(({ field, descending }) => ({ field, descending: descending || false })),
                after_row: view.afterRow || '',
                reached: positionToGrpc(view.reached),
                totals: (view.totals || []).map(({ query, sum, by }) => ({ query, sum: sum || '', by: by || '' }))
            }
        }, options);
    }
    async *readQuery(boundary, grpcRequest, options) {
        const { signal } = options;
        signal?.throwIfAborted();
        const stream = this.client.query(grpcRequest, this.grpcOptions(options));
        const cancel = () => stream.cancel();
        signal?.addEventListener('abort', cancel, { once: true });
        // Cancelling makes the stream fail after the loop has stopped listening.
        stream.on('error', () => { });
        try {
            for await (const response of stream) {
                const mapped = this.mapQueryResponse(response);
                if (mapped)
                    yield mapped;
            }
        }
        catch (error) {
            throw this.requestError('query', error, boundary, signal);
        }
        finally {
            signal?.removeEventListener('abort', cancel);
            stream.cancel();
        }
    }
    mapQueryResponse(response) {
        switch (response.response) {
            case 'event':
                return { type: 'event', event: this.mapEvent(response.event) };
            case 'latest':
                return { type: 'latest', event: response.latest.event ? this.mapEvent(response.latest.event) : undefined };
            case 'context_position':
                return { type: 'contextPosition', position: positionFromGrpc(response.context_position) };
            case 'row':
                return { type: 'row', data: JSON.parse(response.row.data), cursor: response.row.cursor };
            case 'total': {
                const { total, by, count, sum } = response.total;
                return { type: 'total', total, by, count: Number(count), sum };
            }
        }
        return undefined;
    }
    /** Judge the events already in a boundary by a proposed rule. Saves nothing. */
    async dryRunRule(request, options = {}) {
        const response = await this.tryDefinition('dryRunRule', request, options);
        return {
            evaluated: Number(response.evaluated),
            rejected: Number(response.rejected),
            violations: (response.violations || []).map((violation) => ({
                position: positionFromGrpc(violation.position), reason: violation.reason
            })),
            unseenFields: response.unseen_fields || [],
            missingIndexes: this.mapMissingIndexes(response.missing_indexes)
        };
    }
    /** Build a proposed view from the whole log and return its first rows. Saves nothing. */
    async previewView(request, options = {}) {
        const response = await this.tryDefinition('previewView', request, options);
        return {
            rows: (response.rows || []).map((row) => JSON.parse(row)),
            count: Number(response.count),
            failure: response.failure || '',
            missingIndexes: this.mapMissingIndexes(response.missing_indexes),
            definitions: this.mapObservation(response.definitions)
        };
    }
    /** Return the first requests that a proposed reaction would save now. Saves nothing. */
    async previewReaction(request, options = {}) {
        const response = await this.tryDefinition('previewReaction', request, options);
        return {
            requests: (response.requests || []).map((item) => ({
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
    async tryDefinition(method, request, options) {
        this.requireRequest(request);
        if (!request.definition) {
            throw new Error('Definition is required');
        }
        const { signal } = options;
        signal?.throwIfAborted();
        let cancel = () => { };
        try {
            return await new Promise((resolve, reject) => {
                const call = this.client[method]({
                    boundary: request.boundary, definition: JSON.stringify(request.definition), limit: request.limit || 0
                }, this.grpcOptions(options), (error, response) => error ? reject(error) : resolve(response));
                cancel = () => call.cancel();
                signal?.addEventListener('abort', cancel, { once: true });
            });
        }
        catch (error) {
            throw this.requestError(method, error, request.boundary, signal);
        }
        finally {
            signal?.removeEventListener('abort', cancel);
        }
    }
    requireRequest(request) {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!request?.boundary) {
            throw new Error('Boundary is required');
        }
    }
    grpcOptions(options) {
        return options.timeoutMs === undefined ? {} : { deadline: Date.now() + options.timeoutMs };
    }
    requestError(operation, error, boundary, signal) {
        if (signal?.aborted) {
            return signal.reason;
        }
        this.logger.error(`Failed to ${operation}:`, error);
        const enhancedError = new Error(`Failed to ${operation}: ${error.message}`);
        enhancedError.originalError = error;
        enhancedError.boundary = boundary;
        return enhancedError;
    }
    mapObservation(observation) {
        return observation ? { query: observation.query, position: positionFromGrpc(observation.position) } : undefined;
    }
    mapMissingIndexes(indexes) {
        return (indexes || []).map(index => this.mapIndexFields(index.fields));
    }
    mapIndexFields(fields) {
        return (fields || []).map(field => ({ jsonKey: field.json_key, valueType: field.value_type }));
    }
    /**
     * Close the client connection and clean up resources
     */
    close() {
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
            }
            else if (this.client && this.client.channel) {
                // Try to close the underlying channel
                const channel = this.client.channel;
                if (typeof channel.close === 'function') {
                    channel.close();
                }
            }
            this.disposed = true;
            this.logger.debug('EventStoreClient connection closed successfully');
        }
        catch (error) {
            this.logger.error('Error closing EventStoreClient connection:', error);
            throw new Error(`Failed to close EventStoreClient: ${error.message}`);
        }
    }
    /**
     * Ping the server to check connectivity
     * @returns Promise<void> Resolves if the server responds successfully
     */
    async ping() {
        // Check if client is disposed
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        this.logger.debug('Pinging server');
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.ping({}, (error, response) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    setTimeout(() => {
                        resolve(response);
                    }, 1000);
                });
            });
            this.logger.debug('Ping successful');
        }
        catch (error) {
            this.logger.error('Ping failed:', error);
            throw new Error(`Ping failed: ${error.message}`);
        }
    }
    /**
     * Return build, backend, node identity, and capability information for the
     * server that handles this call.
     */
    async getServerInfo() {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.getServerInfo({}, (error, value) => {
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
                backend: response.backend,
                nodeId: response.node_id,
                capabilities: (response.capabilities || [])
            };
        }
        catch (error) {
            this.logger.error('Failed to get server info:', error);
            throw new Error(`Failed to get server info: ${error.message}`);
        }
    }
    async createIndex(request) {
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
            await new Promise((resolve, reject) => {
                this.client.createIndex(grpcRequest, (error, response) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });
            this.logger.info(`Successfully created index '${request.name}' for boundary '${request.boundary}'`);
            return {};
        }
        catch (error) {
            this.logger.error(`Failed to create index:`, error);
            throw new Error(`Failed to create index: ${error.message}`);
        }
    }
    async dropIndex(request) {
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
            await new Promise((resolve, reject) => {
                this.client.dropIndex({
                    boundary: request.boundary,
                    name: request.name
                }, (error, response) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });
            this.logger.info(`Successfully dropped index '${request.name}' for boundary '${request.boundary}'`);
            return {};
        }
        catch (error) {
            this.logger.error(`Failed to drop index:`, error);
            throw new Error(`Failed to drop index: ${error.message}`);
        }
    }
    async listIndexes(boundary) {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!boundary) {
            throw new Error('Boundary is required');
        }
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.listIndexes({ boundary }, (error, value) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {
                indexes: (response.indexes || []).map((index) => this.mapIndexDefinition(index))
            };
        }
        catch (error) {
            this.logger.error('Failed to list indexes:', error);
            throw new Error(`Failed to list indexes: ${error.message}`);
        }
    }
    async getIndex(boundary, name) {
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
            const response = await new Promise((resolve, reject) => {
                this.client.getIndex({ boundary, name }, (error, value) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return { index: this.mapIndexDefinition(response.index) };
        }
        catch (error) {
            this.logger.error('Failed to get index:', error);
            throw new Error(`Failed to get index: ${error.message}`);
        }
    }
    mapIndexDefinition(index) {
        return {
            name: index.name,
            fields: this.mapIndexFields(index.fields),
            conditions: (index.conditions || []).map((condition) => ({
                key: condition.key,
                operator: condition.operator,
                value: condition.value
            })),
            conditionCombinator: index.condition_combinator,
            state: index.state
        };
    }
    /**
     * Check if the client is connected to the server
     * @returns Promise<boolean> True if connected, false otherwise
     */
    async healthCheck() {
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
        }
        catch (error) {
            this.logger.warn('Health check failed:', error);
            return false;
        }
    }
}
exports.EventStoreClient = EventStoreClient;
//# sourceMappingURL=client.js.map