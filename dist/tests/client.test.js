"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const src_1 = require("../src");
// Mock gRPC and protobuf modules
const mockSaveEventsV2 = jest.fn();
const mockGetEvents = jest.fn();
const mockGetWriteContext = jest.fn();
const mockGetLatestByCriteria = jest.fn();
const mockCatchUpSubscribeToEvents = jest.fn();
const mockPing = jest.fn();
const mockGetServerInfo = jest.fn();
const mockEventStoreClient = {
    saveEventsV2: mockSaveEventsV2,
    getEvents: mockGetEvents,
    getWriteContext: mockGetWriteContext,
    getLatestByCriteria: mockGetLatestByCriteria,
    catchUpSubscribeToEvents: mockCatchUpSubscribeToEvents,
    ping: mockPing,
    getServerInfo: mockGetServerInfo,
};
const mockClient = jest.fn().mockImplementation(() => mockEventStoreClient);
jest.mock('@grpc/grpc-js', () => ({
    credentials: {
        createInsecure: jest.fn(() => 'mock-credentials')
    },
    loadPackageDefinition: jest.fn(() => ({
        orisun: {
            EventStore: mockClient
        }
    }))
}));
jest.mock('@grpc/proto-loader', () => ({
    loadSync: jest.fn(() => 'mock-package-definition')
}));
// Setup mock implementations
beforeEach(() => {
    mockSaveEventsV2.mockImplementation((request, callback) => {
        callback(null, {
            log_position: {
                commit_position: '124',
                prepare_position: '124'
            }
        });
    });
    mockGetEvents.mockImplementation((request, callback) => {
        // Return a mock call object with an 'on' method
        const mockCall = {
            on: jest.fn()
        };
        // For health check, return empty events array
        if (request.stream && request.stream.name === 'health-check') {
            callback(null, { events: [] });
        }
        else {
            callback(null, {
                events: [
                    {
                        event_type: 'TestEvent',
                        data: JSON.stringify({ test: 'data' }),
                        metadata: JSON.stringify({ source: 'test' }),
                        stream_id: 'test-stream',
                        position: { commit_position: '0', prepare_position: '0' },
                        date_created: { seconds: '1704067200', nanos: 0 }
                    }
                ]
            });
        }
        return mockCall;
    });
    mockGetLatestByCriteria.mockImplementation((request, callback) => {
        const mockCall = {
            on: jest.fn()
        };
        callback(null, {
            results: [
                {
                    criterion: request.criteria[0],
                    event: {
                        event_type: 'MoneyCredited',
                        data: JSON.stringify({ account_id: 'acct-1', balance: 100 }),
                        metadata: JSON.stringify({ source: 'test' }),
                        position: { commit_position: '12', prepare_position: '12' },
                        date_created: { seconds: '1704067200', nanos: 0 }
                    }
                },
                {
                    criterion: request.criteria[1]
                }
            ],
            context_position: { commit_position: '12', prepare_position: '12' }
        });
        return mockCall;
    });
    mockCatchUpSubscribeToEvents.mockReturnValue({
        on: jest.fn(),
        cancel: jest.fn()
    });
    mockCatchUpSubscribeToEvents.mockReturnValue({
        on: jest.fn(),
        cancel: jest.fn()
    });
    mockPing.mockImplementation((request, callback) => {
        // Return a mock call object with an 'on' method
        const mockCall = {
            on: jest.fn()
        };
        callback(null, {});
        return mockCall;
    });
    mockGetServerInfo.mockImplementation((request, callback) => {
        const mockCall = {
            on: jest.fn()
        };
        callback(null, {
            version: '0.10.0',
            git_commit: 'abc123',
            build_time: '2026-07-25T12:00:00Z',
            backend: 'STORAGE_BACKEND_SQLITE',
            node_id: 'node-1',
            capabilities: [
                'SERVER_CAPABILITY_COMMAND_CONTEXT_CONSISTENCY',
                'SERVER_CAPABILITY_GRPC_HEALTH'
            ]
        });
        return mockCall;
    });
});
describe('EventStoreClient', () => {
    let client;
    beforeEach(() => {
        client = new src_1.EventStoreClient({
            host: 'localhost',
            port: 5005,
        });
    });
    afterEach(() => {
        client.close();
    });
    describe('constructor', () => {
        it('should create client with default options', () => {
            const defaultClient = new src_1.EventStoreClient({ host: 'localhost', port: 5005 });
            expect(defaultClient).toBeInstanceOf(src_1.EventStoreClient);
            defaultClient.close();
        });
        it('should create client with custom options', () => {
            expect(client).toBeInstanceOf(src_1.EventStoreClient);
        });
        it('should create client with keep-alive options', () => {
            const clientWithKeepalive = new src_1.EventStoreClient({
                host: 'localhost',
                port: 5005,
            });
            expect(clientWithKeepalive).toBeInstanceOf(src_1.EventStoreClient);
            clientWithKeepalive.close();
        });
        it('should configure high-throughput gRPC channel defaults', () => {
            const tunedClient = new src_1.EventStoreClient({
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
            const tunedClient = new src_1.EventStoreClient({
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
            const clientWithLoadBalancing = new src_1.EventStoreClient({
                host: 'localhost',
                port: 5005,
                loadBalancingPolicy: 'round_robin'
            });
            expect(clientWithLoadBalancing).toBeInstanceOf(src_1.EventStoreClient);
            clientWithLoadBalancing.close();
        });
        it('should create client with comma-separated hosts for load balancing', () => {
            const clientWithMultipleHosts = new src_1.EventStoreClient({
                host: 'host1.example.com,host2.example.com,host3.example.com',
                port: 5005,
            });
            expect(clientWithMultipleHosts).toBeInstanceOf(src_1.EventStoreClient);
            clientWithMultipleHosts.close();
        });
        it('should create client with target string for DNS-based load balancing', () => {
            const clientWithTarget = new src_1.EventStoreClient({
                target: 'dns:///eventstore.example.com:5005',
            });
            expect(clientWithTarget).toBeInstanceOf(src_1.EventStoreClient);
            clientWithTarget.close();
        });
    });
    var firstSaveResponse;
    describe('saveEvents', () => {
        it('should save events successfully', async () => {
            const request = {
                consistency: [],
                events: [
                    {
                        eventType: 'TestEvent',
                        data: { test: 'data' },
                        metadata: { source: 'test' }
                    }
                ],
                boundary: 'test-boundary'
            };
            firstSaveResponse = await client.saveEventsV2(request);
            expect(firstSaveResponse).toBeDefined();
            expect(firstSaveResponse.logPosition).toBeDefined();
            expect(firstSaveResponse.logPosition.commitPosition).toBe(124);
            expect(firstSaveResponse.logPosition.preparePosition).toBe(124);
        });
        it('should save events with subsetQuery successfully', async () => {
            const request = {
                consistency: [
                    {
                        query: {
                            criteria: [
                                {
                                    tags: [
                                        { key: 'category', value: 'test' }
                                    ]
                                }
                            ]
                        },
                        position: firstSaveResponse.logPosition
                    }
                ],
                events: [
                    {
                        eventType: 'TestEvent',
                        data: { test: 'data' },
                        metadata: { source: 'test' }
                    }
                ],
                boundary: 'test-boundary'
            };
            const result = await client.saveEventsV2(request);
            expect(result).toBeDefined();
            expect(result.logPosition).toBeDefined();
            expect(result.logPosition.commitPosition).toBe(124);
            expect(result.logPosition.preparePosition).toBe(124);
            // Verify that the mock was called with the correct subsetQuery field
            expect(mockSaveEventsV2).toHaveBeenLastCalledWith(expect.objectContaining({
                consistency: [expect.objectContaining({ query: request.consistency[0].query })]
            }), expect.any(Function));
        });
    });
    describe('single-query saveEvents', () => {
        it('keeps the client shape and sends one canonical observation', async () => {
            const query = { criteria: [{ tags: [{ key: 'amount', value: '10', operator: 'gte' }] }] };
            const position = { commitPosition: 7, preparePosition: 3 };
            await client.saveEvents({ boundary: 'orders', events: [{ eventType: 'Created', data: { amount: 10 } }],
                query: { subsetQuery: query, expectedPosition: position } });
            expect(mockSaveEventsV2).toHaveBeenLastCalledWith(expect.objectContaining({
                boundary: 'orders', consistency: [{ query, position: { commit_position: 7, prepare_position: 3 } }]
            }), expect.any(Function));
        });
        it('keeps an absent query as an unconditional append', async () => {
            await client.saveEvents({ boundary: 'orders', events: [{ eventType: 'Created', data: {} }],
                query: { expectedPosition: { commitPosition: 7, preparePosition: 3 } } });
            expect(mockSaveEventsV2).toHaveBeenLastCalledWith(expect.objectContaining({ consistency: [] }), expect.any(Function));
        });
        it('sends each event as type, data and metadata only', async () => {
            await client.saveEventsV2({ boundary: 'orders', events: [{ eventType: 'Created', data: { orderId: 'o-1' } }] });
            expect(mockSaveEventsV2.mock.calls[mockSaveEventsV2.mock.calls.length - 1][0].events).toEqual([
                { event_type: 'Created', data: JSON.stringify({ orderId: 'o-1' }), metadata: '{}' }
            ]);
        });
    });
    describe('saveEventsV2', () => {
        it('sends every query-level consistency observation', async () => {
            const consistency = [
                {
                    query: {
                        criteria: [
                            { tags: [{ key: 'warehouseId', value: 'warehouse-1' }] },
                            { tags: [{ key: 'shipmentId', value: 'shipment-9' }] }
                        ]
                    },
                    position: { commitPosition: 12, preparePosition: 12 }
                },
                {
                    query: { criteria: [{ tags: [{ key: 'carrierId', value: 'carrier-2' }] }] },
                    position: { commitPosition: 8, preparePosition: 8 }
                }
            ];
            const result = await client.saveEventsV2({
                boundary: 'shipping',
                events: [{ eventType: 'ShipmentDispatched', data: { shipmentId: 'shipment-9' } }],
                consistency
            });
            expect(result.logPosition).toEqual({ commitPosition: 124, preparePosition: 124 });
            expect(mockSaveEventsV2).toHaveBeenCalledWith(expect.objectContaining({
                boundary: 'shipping',
                consistency: [
                    expect.objectContaining({
                        query: consistency[0].query,
                        position: { commit_position: 12, prepare_position: 12 }
                    }),
                    expect.objectContaining({
                        query: consistency[1].query,
                        position: { commit_position: 8, prepare_position: 8 }
                    })
                ]
            }), expect.any(Function));
        });
        it('rejects an incomplete observation', async () => {
            await expect(client.saveEventsV2({
                boundary: 'shipping',
                events: [{ eventType: 'ShipmentDispatched', data: {} }],
                consistency: [{ query: { criteria: [] }, position: { commitPosition: -1, preparePosition: -1 } }]
            })).rejects.toThrow('must include at least one criterion');
        });
    });
    describe('getEvents', () => {
        it('should retrieve events successfully', async () => {
            const request = {
                stream: {
                    name: 'test-stream'
                },
                boundary: 'test-boundary'
            };
            const events = await client.getEvents(request);
            expect(events).toHaveLength(1);
            expect(events[0]).toEqual({
                writeId: '',
                eventType: 'TestEvent',
                data: { test: 'data' },
                metadata: { source: 'test' },
                position: {
                    commitPosition: 0,
                    preparePosition: 0
                },
                dateCreated: '2024-01-01T00:00:00.000Z'
            });
        });
        it('should handle position paging parameters', async () => {
            const request = {
                fromPosition: { commitPosition: 1, preparePosition: 1 },
                count: 5,
                direction: 'ASC',
                boundary: 'test-boundary'
            };
            const events = await client.getEvents(request);
            expect(events).toHaveLength(1);
        });
    });
    describe('write contexts', () => {
        it('preserves write IDs and exact int64 positions through save, read, and context reuse', async () => {
            const large = '9223372036854775807';
            const writeId = `${large}:7`;
            const query = { criteria: [{ tags: [{ key: '__eventType', value: 'Created' }] }] };
            mockSaveEventsV2.mockImplementation((request, callback) => {
                callback(null, { write_id: writeId, log_position: { commit_position: large, prepare_position: '7' } });
            });
            const saved = await client.saveEventsV2({ boundary: 'orders', events: [
                    { eventType: 'Created', data: { eventType: 'application value' } }
                ] });
            expect(saved).toEqual({ writeId, logPosition: { commitPosition: large, preparePosition: 7 } });
            mockGetWriteContext.mockImplementation((request, callback) => {
                callback(null, { write_id: writeId, consistency: [{ query,
                            position: { commit_position: large, prepare_position: '7' } }] });
                return { on: jest.fn() };
            });
            const context = await client.getWriteContext({ boundary: 'orders', writeId });
            expect(context).toEqual({ writeId, consistency: [{ query, position: saved.logPosition }] });
            expect(mockGetWriteContext).toHaveBeenLastCalledWith({ boundary: 'orders', write_id: writeId }, expect.any(Function));
            await client.saveEventsV2({ boundary: 'orders', events: [
                    { eventType: 'Updated', data: {} }
                ], consistency: context.consistency });
            expect(mockSaveEventsV2.mock.calls[mockSaveEventsV2.mock.calls.length - 1][0].consistency[0].position.commit_position).toBe(large);
            mockGetEvents.mockImplementation((request, callback) => {
                callback(null, { events: [{ write_id: writeId, event_type: 'Created',
                            data: '{"nested":{"__user":1}}', position: { commit_position: large, prepare_position: '7' } }] });
            });
            const [event] = await client.getEvents({ boundary: 'orders', count: 1 });
            expect(event.writeId).toBe(writeId);
            expect(event.position).toEqual(saved.logPosition);
            expect(event.data).toEqual({ nested: { __user: 1 } });
        });
        it('preserves write IDs and large positions in subscriptions and latest reads', async () => {
            const raw = { write_id: '9007199254740993:2', event_type: 'Created',
                data: '{}', position: { commit_position: '9007199254740993', prepare_position: '2' } };
            mockGetLatestByCriteria.mockImplementation((request, callback) => callback(null, {
                results: [{ criterion: request.criteria[0], event: raw }], context_position: raw.position
            }));
            const latest = await client.getLatestByCriteria({ boundary: 'orders',
                criteria: [{ tags: [{ key: '__eventType', value: 'Created' }] }] });
            expect(latest.results[0].event?.writeId).toBe(raw.write_id);
            expect(latest.contextPosition.commitPosition).toBe('9007199254740993');
            mockCatchUpSubscribeToEvents.mockReturnValue({ on: jest.fn(), cancel: jest.fn(),
                async *[Symbol.asyncIterator]() { yield raw; }
            });
            const received = new Promise((resolve, reject) => {
                client.subscribeToEvents({ boundary: 'orders', subscriberName: 'test' }, async (event) => resolve(event), reject);
            });
            const event = await received;
            expect(event.writeId).toBe(raw.write_id);
            expect(event.position).toEqual(latest.contextPosition);
        });
        it('returns empty observations for unconditional writes', async () => {
            mockGetWriteContext.mockImplementation((request, callback) => {
                callback(null, { write_id: '1:1' });
            });
            await expect(client.getWriteContext({ boundary: 'orders', writeId: '1:1' }))
                .resolves.toEqual({ writeId: '1:1', consistency: [] });
        });
        it('validates required fields and preserves server errors', async () => {
            await expect(client.getWriteContext({ boundary: '', writeId: '1:1' })).rejects.toThrow('Boundary');
            await expect(client.getWriteContext({ boundary: 'orders', writeId: '' })).rejects.toThrow('write ID');
            const error = Object.assign(new Error('write context not found'), { code: 5 });
            mockGetWriteContext.mockImplementation((request, callback) => callback(error));
            await expect(client.getWriteContext({ boundary: 'orders', writeId: '1:1' }))
                .rejects.toMatchObject({ originalError: error, boundary: 'orders', writeId: '1:1' });
        });
    });
    describe('getLatestByCriteria', () => {
        it('should retrieve the latest event per criterion with context position', async () => {
            const response = await client.getLatestByCriteria({
                boundary: 'accounts',
                criteria: [
                    { tags: [{ key: 'account_id', value: 'acct-1' }] },
                    { tags: [{ key: 'account_id', value: 'acct-2' }] }
                ]
            });
            expect(response.contextPosition).toEqual({
                commitPosition: 12,
                preparePosition: 12
            });
            expect(response.results).toHaveLength(2);
            expect(response.results[0].event).toEqual({
                writeId: '',
                eventType: 'MoneyCredited',
                data: { account_id: 'acct-1', balance: 100 },
                metadata: { source: 'test' },
                position: {
                    commitPosition: 12,
                    preparePosition: 12
                },
                dateCreated: '2024-01-01T00:00:00.000Z'
            });
            expect(response.results[1].event).toBeUndefined();
            expect(mockGetLatestByCriteria).toHaveBeenLastCalledWith(expect.objectContaining({
                boundary: 'accounts',
                criteria: [
                    { tags: [{ key: 'account_id', value: 'acct-1' }] },
                    { tags: [{ key: 'account_id', value: 'acct-2' }] }
                ]
            }), expect.any(Function));
        });
        it('should reject empty latest-by-criteria requests', async () => {
            await expect(client.getLatestByCriteria({
                boundary: 'accounts',
                criteria: []
            })).rejects.toThrow('At least one criterion is required');
        });
    });
    describe('subscribeToEvents', () => {
        it('should create subscription successfully', () => {
            const request = {
                subscriberName: 'test-subscriber',
                stream: 'test-stream',
                boundary: 'test-boundary'
            };
            const onEvent = jest.fn();
            const onError = jest.fn();
            const subscription = client.subscribeToEvents({
                subscriberName: 'test-subscriber',
                boundary: 'test-boundary'
            }, onEvent, onError);
            expect(subscription).toBeDefined();
            expect(typeof subscription).toBe('object');
            expect(subscription.cancel).toBeDefined();
            expect(typeof subscription.cancel).toBe('function');
        });
        it('should handle subscription without stream', () => {
            const request = {
                afterPosition: { commitPosition: 100, preparePosition: 100 },
                boundary: 'test-boundary'
            };
            const onEvent = jest.fn();
            const subscription = client.subscribeToEvents({
                subscriberName: 'test-subscriber',
                afterPosition: { commitPosition: 100, preparePosition: 100 },
                boundary: 'test-boundary'
            }, onEvent);
            expect(subscription).toBeDefined();
            expect(subscription.cancel).toBeDefined();
            expect(typeof subscription.cancel).toBe('function');
        });
        it('should allow cancelling subscription', () => {
            const mockStream = {
                on: jest.fn(),
                cancel: jest.fn()
            };
            mockCatchUpSubscribeToEvents.mockReturnValue(mockStream);
            const onEvent = jest.fn();
            const subscription = client.subscribeToEvents({
                subscriberName: 'test-subscriber',
                boundary: 'test-boundary'
            }, onEvent);
            expect(subscription.cancel).toBeDefined();
            // Call cancel
            subscription.cancel();
            // Verify that the stream's cancel method was called
            expect(mockStream.cancel).toHaveBeenCalled();
        });
    });
    describe('ping', () => {
        it('should ping successfully', async () => {
            await expect(client.ping()).resolves.not.toThrow();
            // Check that mock was called (the exact call signature depends on promisify implementation)
            expect(mockPing).toHaveBeenCalled();
        });
    });
    describe('getServerInfo', () => {
        it('maps the server information response', async () => {
            await expect(client.getServerInfo()).resolves.toEqual({
                version: '0.10.0',
                gitCommit: 'abc123',
                buildTime: '2026-07-25T12:00:00Z',
                backend: src_1.StorageBackend.SQLITE,
                nodeId: 'node-1',
                capabilities: [
                    src_1.ServerCapability.COMMAND_CONTEXT_CONSISTENCY,
                    src_1.ServerCapability.GRPC_HEALTH
                ]
            });
            expect(mockGetServerInfo).toHaveBeenCalled();
        });
    });
    describe('healthCheck', () => {
        it('should return true for successful connection', async () => {
            const isHealthy = await client.healthCheck();
            expect(isHealthy).toBe(true);
        });
        it('should use ping for health check', async () => {
            await client.healthCheck();
            expect(mockPing).toHaveBeenCalled();
        });
    });
    describe('close', () => {
        it('should close client connection', () => {
            expect(() => client.close()).not.toThrow();
        });
    });
});
//# sourceMappingURL=client.test.js.map