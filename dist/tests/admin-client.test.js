"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const src_1 = require("../src");
// Mock gRPC and protobuf modules
const mockGetEventCount = jest.fn();
const mockCreateBoundary = jest.fn();
const mockListBoundaries = jest.fn();
const mockGetBoundary = jest.fn();
const mockAdminClient = {
    getEventCount: mockGetEventCount,
    createBoundary: mockCreateBoundary,
    listBoundaries: mockListBoundaries,
    getBoundary: mockGetBoundary,
};
const mockClient = jest.fn().mockImplementation(() => mockAdminClient);
jest.mock('@grpc/grpc-js', () => ({
    credentials: {
        createInsecure: jest.fn(() => 'mock-credentials')
    },
    loadPackageDefinition: jest.fn(() => ({
        orisun: {
            Admin: mockClient
        }
    }))
}));
jest.mock('@grpc/proto-loader', () => ({
    loadSync: jest.fn(() => 'mock-package-definition')
}));
// Setup mock implementations
beforeEach(() => {
    mockGetEventCount.mockImplementation((request, callback) => {
        const mockCall = {
            on: jest.fn()
        };
        callback(null, { count: '100' });
        return mockCall;
    });
    const boundaryResponse = () => ({
        boundary: {
            name: 'sales',
            description: 'Sales domain',
            placement: { backend: 'postgres', namespace: 'tenant_data' },
            status: 'BOUNDARY_LIFECYCLE_STATUS_PROVISIONING',
            last_error: '',
            definition_position: { commit_position: '12', prepare_position: '13' },
            status_position: { commit_position: '12', prepare_position: '13' }
        }
    });
    const boundaryCall = () => ({ on: jest.fn() });
    mockCreateBoundary.mockImplementation((request, callback) => {
        callback(null, boundaryResponse());
        return boundaryCall();
    });
    mockListBoundaries.mockImplementation((request, callback) => {
        callback(null, { boundaries: [boundaryResponse().boundary] });
        return boundaryCall();
    });
    mockGetBoundary.mockImplementation((request, callback) => {
        callback(null, boundaryResponse());
        return boundaryCall();
    });
});
describe('AdminClient', () => {
    let client;
    beforeEach(() => {
        client = new src_1.AdminClient({
            host: 'localhost',
            port: 5005,
        });
    });
    describe('boundary management', () => {
        it('creates a boundary through the admin RPC', async () => {
            const response = await client.createBoundary({
                name: 'sales',
                description: 'Sales domain',
                placement: { backend: 'postgres', namespace: 'tenant_data' }
            });
            expect(mockCreateBoundary).toHaveBeenCalled();
            expect(response.boundary.status).toBe('PROVISIONING');
            expect(response.boundary.definitionPosition).toEqual({ commitPosition: 12, preparePosition: 13 });
        });
        it('records when physical storage predates the catalog', async () => {
            const response = await client.createBoundary({
                name: 'sales',
                placement: { backend: 'postgres', namespace: 'tenant_data' },
            });
            const lastCall = mockCreateBoundary.mock.calls[mockCreateBoundary.mock.calls.length - 1];
        });
        it('validates boundary placement locally', async () => {
            await expect(client.createBoundary({ name: 'sales', placement: { backend: '', namespace: '' } }))
                .rejects.toThrow('Boundary placement backend and namespace are required');
        });
        it('lists boundaries from the catalog', async () => {
            const response = await client.listBoundaries();
            expect(response.boundaries).toHaveLength(1);
            expect(response.boundaries[0].name).toBe('sales');
        });
        it('gets a boundary from the catalog', async () => {
            const response = await client.getBoundary('sales');
            expect(mockGetBoundary.mock.calls[0][0]).toEqual({ name: 'sales' });
            expect(response.boundary.status).toBe('PROVISIONING');
        });
        it('requires a boundary name for get', async () => {
            await expect(client.getBoundary('')).rejects.toThrow('Boundary name is required');
        });
    });
    afterEach(() => {
        client.close();
    });
    describe('constructor', () => {
        it('should create client with default options', () => {
            const defaultClient = new src_1.AdminClient({ host: 'localhost', port: 5005 });
            expect(defaultClient).toBeInstanceOf(src_1.AdminClient);
            defaultClient.close();
        });
        it('should create client with custom options', () => {
            expect(client).toBeInstanceOf(src_1.AdminClient);
        });
        it('should configure high-throughput gRPC channel defaults', () => {
            const tunedClient = new src_1.AdminClient({
                host: 'localhost',
                port: 5005,
            });
            const channelOptions = mockClient.mock.calls[mockClient.mock.calls.length - 1][2];
            expect(channelOptions).toMatchObject({
                'grpc.max_receive_message_length': 100 * 1024 * 1024,
                'grpc.max_send_message_length': 100 * 1024 * 1024,
                'grpc-node.flow_control_window': 1024 * 1024,
                'grpc.lb_policy_name': 'round_robin',
            });
            tunedClient.close();
        });
        it('should allow gRPC channel option overrides', () => {
            const tunedClient = new src_1.AdminClient({
                host: 'localhost',
                port: 5005,
                channelOptions: {
                    'grpc-node.flow_control_window': 2 * 1024 * 1024,
                },
            });
            const channelOptions = mockClient.mock.calls[mockClient.mock.calls.length - 1][2];
            expect(channelOptions['grpc-node.flow_control_window']).toBe(2 * 1024 * 1024);
            tunedClient.close();
        });
        it('should create client with load balancing options', () => {
            const clientWithLoadBalancing = new src_1.AdminClient({
                host: 'localhost',
                port: 5005,
                loadBalancingPolicy: 'round_robin'
            });
            expect(clientWithLoadBalancing).toBeInstanceOf(src_1.AdminClient);
            clientWithLoadBalancing.close();
        });
        it('should create client with comma-separated hosts for load balancing', () => {
            const clientWithMultipleHosts = new src_1.AdminClient({
                host: 'host1.example.com,host2.example.com,host3.example.com',
                port: 5005,
            });
            expect(clientWithMultipleHosts).toBeInstanceOf(src_1.AdminClient);
            clientWithMultipleHosts.close();
        });
        it('should create client with target string for DNS-based load balancing', () => {
            const clientWithTarget = new src_1.AdminClient({
                target: 'dns:///orisun.example.com:5005',
            });
            expect(clientWithTarget).toBeInstanceOf(src_1.AdminClient);
            clientWithTarget.close();
        });
        it('should throw error when neither host nor target is provided', () => {
            expect(() => {
                new src_1.AdminClient({ port: 5005 });
            }).toThrow('Either host or target must be provided');
        });
        it('should throw error when host is provided without port', () => {
            expect(() => {
                new src_1.AdminClient({ host: 'localhost' });
            }).toThrow('Port must be provided when using host without target');
        });
        it('should throw error when port is out of range', () => {
            expect(() => {
                new src_1.AdminClient({ host: 'localhost', port: 99999 });
            }).toThrow('Port must be between 1 and 65535');
        });
        it('should throw error when load balancing policy is invalid', () => {
            expect(() => {
                new src_1.AdminClient({
                    host: 'localhost',
                    port: 5005,
                    loadBalancingPolicy: 'invalid'
                });
            }).toThrow('loadBalancingPolicy must be either "round_robin" or "pick_first"');
        });
    });
    describe('getEventCount', () => {
        it('should get event count successfully', async () => {
            const request = {
                boundary: 'test-boundary'
            };
            const response = await client.getEventCount(request);
            expect(response).toBeDefined();
            expect(response.count).toBe(100);
        });
        it('should throw error when request is null', async () => {
            await expect(client.getEventCount(null)).rejects.toThrow('GetEventCountRequest cannot be null or undefined');
        });
        it('should throw error when boundary is missing', async () => {
            const request = {};
            await expect(client.getEventCount(request)).rejects.toThrow('Boundary is required');
        });
    });
    describe('healthCheck', () => {
        it('should return true for successful connection', async () => {
            const isHealthy = await client.healthCheck();
            expect(isHealthy).toBe(true);
        });
        it('should call listBoundaries for health check', async () => {
            await client.healthCheck();
            expect(mockListBoundaries).toHaveBeenCalled();
        });
        it('should return false when listBoundaries fails', async () => {
            mockListBoundaries.mockImplementationOnce((request, callback) => {
                callback(new Error('Connection failed'), null);
            });
            const isHealthy = await client.healthCheck();
            expect(isHealthy).toBe(false);
        });
    });
    describe('close', () => {
        it('should close client connection', () => {
            expect(() => client.close()).not.toThrow();
        });
        it('should handle multiple close calls', () => {
            client.close();
            expect(() => client.close()).not.toThrow();
        });
        it('should throw error when calling methods after close', async () => {
            client.close();
            await expect(client.listBoundaries()).rejects.toThrow('Client has been disposed');
        });
    });
    describe('disposed state', () => {
        it('should throw error when calling getEventCount after dispose', async () => {
            client.close();
            await expect(client.getEventCount({ boundary: 'test' })).rejects.toThrow('Client has been disposed');
        });
        it('should throw error when calling healthCheck after dispose', async () => {
            client.close();
            await expect(client.healthCheck()).rejects.toThrow('Client has been disposed');
        });
    });
});
//# sourceMappingURL=admin-client.test.js.map