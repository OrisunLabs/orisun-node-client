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
exports.AdminClient = exports.BoundaryStatus = void 0;
const grpc = __importStar(require("@grpc/grpc-js"));
const protoLoader = __importStar(require("@grpc/proto-loader"));
const path = __importStar(require("path"));
var BoundaryStatus;
(function (BoundaryStatus) {
    BoundaryStatus["PROVISIONING"] = "PROVISIONING";
    BoundaryStatus["ACTIVE"] = "ACTIVE";
    BoundaryStatus["FAILED"] = "FAILED";
})(BoundaryStatus || (exports.BoundaryStatus = BoundaryStatus = {}));
/**
 * Validates admin client options and throws errors for invalid configurations
 */
function validateAdminClientOptions(options) {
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
function parseBoundaryPosition(position) {
    if (!position) {
        return undefined;
    }
    return {
        commitPosition: Number(position.commit_position),
        preparePosition: Number(position.prepare_position)
    };
}
function parseBoundaryInfo(boundary) {
    return {
        name: boundary.name,
        description: boundary.description,
        placement: {
            backend: boundary.placement?.backend || '',
            namespace: boundary.placement?.namespace || ''
        },
        status: String(boundary.status).replace('BOUNDARY_LIFECYCLE_STATUS_', ''),
        lastError: boundary.last_error || '',
        definitionPosition: parseBoundaryPosition(boundary.definition_position),
        statusPosition: parseBoundaryPosition(boundary.status_position)
    };
}
/**
 * AdminClient provides boundary management and event counts
 */
class AdminClient {
    constructor(options = {}) {
        this.disposed = false;
        // Validate options
        validateAdminClientOptions(options);
        const { host = 'localhost', port = 5005, target, credentials = grpc.credentials.createInsecure(), loadBalancingPolicy = 'round_robin', channelOptions: userChannelOptions = {}, logger, enableLogging = false } = options;
        // Initialize logger
        this.logger = enableLogging ? (logger || console) : new NoopLogger();
        // Load the protobuf definition
        const PROTO_PATH = path.join(__dirname, '../protos/admin.proto');
        const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
            keepCase: true,
            longs: String,
            enums: String,
            defaults: true,
            oneofs: true,
        });
        const adminProto = grpc.loadPackageDefinition(packageDefinition);
        // Create the client with keep-alive options and load balancing
        const channelOptions = {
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
        this.client = new adminProto.orisun.Admin(targetString, credentials, channelOptions);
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
            this.logger.info('AdminClient initialized');
        }
        // Perform mandatory health check immediately after connection
        setImmediate(async () => {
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
                    const error = new Error('Admin connection health check failed');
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
    /**
     * Get event count for a boundary
     */
    async getEventCount(request) {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!request) {
            throw new Error('GetEventCountRequest cannot be null or undefined');
        }
        if (!request.boundary) {
            throw new Error('Boundary is required');
        }
        this.logger.debug(`Getting event count for boundary '${request.boundary}'`);
        const grpcRequest = {
            boundary: request.boundary
        };
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.getEventCount(grpcRequest, (error, response) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(response);
                });
            });
            this.logger.debug(`Event count for boundary '${request.boundary}': ${response.count}`);
            return {
                count: Number(response.count)
            };
        }
        catch (error) {
            this.logger.error(`Failed to get event count:`, error);
            throw new Error(`Failed to get event count: ${error.message}`);
        }
    }
    /** Record a catalog definition and idempotently provision its physical storage. */
    async createBoundary(request) {
        return this.writeBoundaryDefinition(request);
    }
    /** List the current event-rebuilt boundary catalog. */
    async listBoundaries() {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.listBoundaries({}, (error, value) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return { boundaries: (response.boundaries || []).map(parseBoundaryInfo) };
        }
        catch (error) {
            this.logger.error('Failed to list boundaries:', error);
            throw new Error(`Failed to list boundaries: ${error.message}`);
        }
    }
    /** Get one boundary from the event-rebuilt catalog. */
    async getBoundary(name) {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!name) {
            throw new Error('Boundary name is required');
        }
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.getBoundary({ name }, (error, value) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return { boundary: parseBoundaryInfo(response.boundary) };
        }
        catch (error) {
            this.logger.error(`Failed to get boundary '${name}':`, error);
            throw new Error(`Failed to get boundary: ${error.message}`);
        }
    }
    async writeBoundaryDefinition(request) {
        const operation = 'create boundary';
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!request?.name) {
            throw new Error('Boundary name is required');
        }
        if (!request.placement?.backend || !request.placement?.namespace) {
            throw new Error('Boundary placement backend and namespace are required');
        }
        const grpcRequest = {
            name: request.name,
            description: request.description || '',
            placement: {
                backend: request.placement.backend,
                namespace: request.placement.namespace
            },
        };
        try {
            const response = await new Promise((resolve, reject) => {
                this.client.createBoundary(grpcRequest, (error, value) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return { boundary: parseBoundaryInfo(response.boundary) };
        }
        catch (error) {
            this.logger.error(`Failed to ${operation}:`, error);
            throw new Error(`Failed to ${operation}: ${error.message}`);
        }
    }
    /**
     * Close the client connection and clean up resources
     */
    close() {
        if (this.disposed) {
            this.logger.debug('AdminClient already disposed');
            return;
        }
        this.logger.debug('Closing AdminClient connection');
        try {
            if (this.client && typeof this.client.close === 'function') {
                this.client.close();
            }
            else if (this.client && this.client.channel) {
                const channel = this.client.channel;
                if (typeof channel.close === 'function') {
                    channel.close();
                }
            }
            this.disposed = true;
            this.logger.debug('AdminClient connection closed successfully');
        }
        catch (error) {
            this.logger.error('Error closing AdminClient connection:', error);
            throw new Error(`Failed to close AdminClient: ${error.message}`);
        }
    }
    /**
     * Check if the client is connected to the server
     */
    async healthCheck() {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        this.logger.debug('Performing health check');
        try {
            // Try to make a simple call to test connectivity
            await this.listBoundaries();
            this.logger.debug('Health check successful');
            return true;
        }
        catch (error) {
            this.logger.warn('Health check failed:', error);
            return false;
        }
    }
}
exports.AdminClient = AdminClient;
//# sourceMappingURL=admin-client.js.map