import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import * as path from 'path';

// Re-export Logger interface from client
export interface Logger {
    debug(message: string, ...args: any[]): void;
    info(message: string, ...args: any[]): void;
    warn(message: string, ...args: any[]): void;
    error(message: string, ...args: any[]): void;
}

export interface AdminClientOptions {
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

// Domain-specific interfaces matching admin.proto

export interface GetEventCountRequest {
    boundary: string;
}

export interface GetEventCountResponse {
    count: number;
}

export interface BoundaryPlacement {
    backend: string;
    namespace: string;
}

export enum BoundaryStatus {
    PROVISIONING = 'PROVISIONING',
    ACTIVE = 'ACTIVE',
    FAILED = 'FAILED'
}

export interface BoundaryPosition {
    commitPosition: number;
    preparePosition: number;
}

export interface BoundaryInfo {
    name: string;
    description: string;
    placement: BoundaryPlacement;
    status: BoundaryStatus;
    lastError: string;
    definitionPosition?: BoundaryPosition;
    statusPosition?: BoundaryPosition;
}

export interface CreateBoundaryRequest {
    name: string;
    description?: string;
    placement: BoundaryPlacement;
}

export interface CreateBoundaryResponse {
    boundary: BoundaryInfo;
}

export interface ListBoundariesResponse {
    boundaries: BoundaryInfo[];
}

export interface GetBoundaryResponse {
    boundary: BoundaryInfo;
}

/**
 * Validates admin client options and throws errors for invalid configurations
 */
function validateAdminClientOptions(options: AdminClientOptions): void {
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

function parseBoundaryPosition(position: any): BoundaryPosition | undefined {
    if (!position) {
        return undefined;
    }
    return {
        commitPosition: Number(position.commit_position),
        preparePosition: Number(position.prepare_position)
    };
}

function parseBoundaryInfo(boundary: any): BoundaryInfo {
    return {
        name: boundary.name,
        description: boundary.description,
        placement: {
            backend: boundary.placement?.backend || '',
            namespace: boundary.placement?.namespace || ''
        },
        status: String(boundary.status).replace('BOUNDARY_LIFECYCLE_STATUS_', '') as BoundaryStatus,
        lastError: boundary.last_error || '',
        definitionPosition: parseBoundaryPosition(boundary.definition_position),
        statusPosition: parseBoundaryPosition(boundary.status_position)
    };
}

/**
 * AdminClient provides boundary management and event counts
 */
export class AdminClient {
    private client: any;
    private logger: Logger;
    private disposed: boolean = false;

    constructor(options: AdminClientOptions = {}) {
        // Validate options
        validateAdminClientOptions(options);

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
        const PROTO_PATH = path.join(__dirname, '../protos/admin.proto');
        const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
            keepCase: true,
            longs: String,
            enums: String,
            defaults: true,
            oneofs: true,
        });

        const adminProto = grpc.loadPackageDefinition(packageDefinition) as any;

        // Create the client with keep-alive options and load balancing
        const channelOptions: grpc.ChannelOptions = {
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

        this.client = new adminProto.orisun.Admin(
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
            } catch (error) {
                this.logger.error('Initial health check error:', error);
                throw error;
            }
        });
    }

    /**
     * Get event count for a boundary
     */
    async getEventCount(request: GetEventCountRequest): Promise<GetEventCountResponse> {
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
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getEventCount(grpcRequest, (error: any, response: any) => {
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
        } catch (error) {
            this.logger.error(`Failed to get event count:`, error);
            throw new Error(`Failed to get event count: ${(error as Error).message}`);
        }
    }

    /** Record a catalog definition and idempotently provision its physical storage. */
    async createBoundary(request: CreateBoundaryRequest): Promise<CreateBoundaryResponse> {
        return this.writeBoundaryDefinition(request);
    }

    /** List the current event-rebuilt boundary catalog. */
    async listBoundaries(): Promise<ListBoundariesResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.listBoundaries({}, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {boundaries: (response.boundaries || []).map(parseBoundaryInfo)};
        } catch (error) {
            this.logger.error('Failed to list boundaries:', error);
            throw new Error(`Failed to list boundaries: ${(error as Error).message}`);
        }
    }

    /** Get one boundary from the event-rebuilt catalog. */
    async getBoundary(name: string): Promise<GetBoundaryResponse> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }
        if (!name) {
            throw new Error('Boundary name is required');
        }
        try {
            const response = await new Promise<any>((resolve, reject) => {
                this.client.getBoundary({name}, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {boundary: parseBoundaryInfo(response.boundary)};
        } catch (error) {
            this.logger.error(`Failed to get boundary '${name}':`, error);
            throw new Error(`Failed to get boundary: ${(error as Error).message}`);
        }
    }

    private async writeBoundaryDefinition(
        request: CreateBoundaryRequest
    ): Promise<CreateBoundaryResponse> {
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
            const response = await new Promise<any>((resolve, reject) => {
                this.client.createBoundary(grpcRequest, (error: any, value: any) => {
                    if (error) {
                        reject(error);
                        return;
                    }
                    resolve(value);
                });
            });
            return {boundary: parseBoundaryInfo(response.boundary)};
        } catch (error) {
            this.logger.error(`Failed to ${operation}:`, error);
            throw new Error(`Failed to ${operation}: ${(error as Error).message}`);
        }
    }

    /**
     * Close the client connection and clean up resources
     */
    close(): void {
        if (this.disposed) {
            this.logger.debug('AdminClient already disposed');
            return;
        }

        this.logger.debug('Closing AdminClient connection');

        try {
            if (this.client && typeof this.client.close === 'function') {
                this.client.close();
            } else if (this.client && (this.client as any).channel) {
                const channel = (this.client as any).channel;
                if (typeof channel.close === 'function') {
                    channel.close();
                }
            }

            this.disposed = true;
            this.logger.debug('AdminClient connection closed successfully');
        } catch (error) {
            this.logger.error('Error closing AdminClient connection:', error);
            throw new Error(`Failed to close AdminClient: ${(error as Error).message}`);
        }
    }

    /**
     * Check if the client is connected to the server
     */
    async healthCheck(): Promise<boolean> {
        if (this.disposed) {
            throw new Error('Client has been disposed');
        }

        this.logger.debug('Performing health check');

        try {
            // Try to make a simple call to test connectivity
            await this.listBoundaries();
            this.logger.debug('Health check successful');
            return true;
        } catch (error) {
            this.logger.warn('Health check failed:', error);
            return false;
        }
    }
}
