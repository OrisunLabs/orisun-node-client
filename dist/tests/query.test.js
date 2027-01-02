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
const grpc = __importStar(require("@grpc/grpc-js"));
const protoLoader = __importStar(require("@grpc/proto-loader"));
const path = __importStar(require("path"));
const src_1 = require("../src");
// Runs against a real gRPC server, so that the protocol file is checked too.
describe('query and definitions', () => {
    const calls = {};
    let server;
    let client;
    let ended;
    const query = { criteria: [{ tags: [{ key: '__eventType', value: '$ViewDefined', operator: 'EQUAL' }] }] };
    const definitions = { query, position: { commit_position: '9007199254740993', prepare_position: '7' } };
    const missing_indexes = [{ fields: [{ json_key: 'day', value_type: 'TEXT' }] }];
    beforeAll(async () => {
        const proto = grpc.loadPackageDefinition(protoLoader.loadSync(path.join(__dirname, '../protos/eventstore.proto'), { keepCase: true, longs: String, enums: String, defaults: true, oneofs: true }));
        let end = () => { };
        ended = new Promise(resolve => { end = resolve; });
        const answer = (name, response) => (call, callback) => {
            calls[name] = call.request;
            if (call.request.definition === '{"bad":true}')
                callback({ code: grpc.status.INVALID_ARGUMENT, details: 'bad' });
            else if (call.request.definition !== '{"slow":true}')
                callback(null, response);
        };
        server = new grpc.Server();
        server.addService(proto.orisun.EventStore.service, {
            query: (call) => {
                calls.query = call.request;
                if (call.request.boundary === 'missing') {
                    call.emit('error', { code: grpc.status.NOT_FOUND, details: 'no such view' });
                    return;
                }
                const event = { event_type: 'Ping', data: '{"n":1}', position: { commit_position: 1, prepare_position: 1 } };
                call.write({ event });
                call.write({ latest: { event } });
                call.write({ latest: {} });
                call.write({ row: { data: '{"account":"a"}', cursor: 'c' } });
                call.write({ total: { total: 1, by: 'a', count: 2, sum: '3.00' } });
                call.write({ context_position: { commit_position: -1, prepare_position: -1 } });
                if (call.request.follow)
                    call.on('cancelled', end);
                else
                    call.end();
            },
            saveEventsV2: answer('save', { write_id: '1:1', log_position: { commit_position: 1, prepare_position: 1 } }),
            dryRunRule: answer('dryRunRule', {
                evaluated: 2, rejected: 1, violations: [{ position: { commit_position: 1, prepare_position: 1 }, reason: 'no' }],
                unseen_fields: ['event.x'], missing_indexes
            }),
            previewView: answer('previewView', { rows: ['{"account":"a"}'], count: 3, missing_indexes, definitions }),
            previewReaction: answer('previewReaction', {
                requests: [{ row: '{"a":1}', event_type: 'Charge', data: '{"b":2}' }, { row: '{"a":2}', event_type: 'Charge', problem: 'why' }],
                due: 2, later: 4, definitions
            })
        });
        const port = await new Promise((resolve, reject) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, bound) => error ? reject(error) : resolve(bound)));
        client = new src_1.EventStoreClient({ host: '127.0.0.1', port });
    });
    afterAll(() => {
        client.close();
        server.forceShutdown();
    });
    test('reads every kind of response', async () => {
        const responses = [];
        for await (const response of client.query({
            boundary: 'bank', direction: 'DESC', limit: 5, afterPosition: { commitPosition: '9007199254740993', preparePosition: 1 },
            view: { name: 'accounts', orderBy: [{ field: 'day', descending: true }], reached: { commitPosition: 4, preparePosition: 4 }, totals: [{ sum: 'balance' }] }
        }))
            responses.push(response);
        expect(responses.map(response => response.type)).toEqual(['event', 'latest', 'latest', 'row', 'total', 'contextPosition']);
        expect(responses[0]).toMatchObject({ event: { eventType: 'Ping', data: { n: 1 }, position: { commitPosition: 1 } } });
        expect(responses[2]).toEqual({ type: 'latest', event: undefined });
        expect(responses[3]).toEqual({ type: 'row', data: { account: 'a' }, cursor: 'c' });
        expect(responses[4]).toEqual({ type: 'total', total: 1, by: 'a', count: 2, sum: '3.00' });
        expect(responses[5]).toEqual({ type: 'contextPosition', position: { commitPosition: -1, preparePosition: -1 } });
        expect(calls.query).toMatchObject({
            direction: 'DESC', limit: 5, after_position: { commit_position: '9007199254740993' },
            view: { name: 'accounts', order_by: [{ field: 'day', descending: true }], reached: { commit_position: '4' }, totals: [{ sum: 'balance' }] }
        });
    });
    test('leaving the loop ends the query on the server', async () => {
        for await (const response of client.query({ boundary: 'bank', follow: true })) {
            expect(response.type).toBe('event');
            break;
        }
        await ended;
    });
    test('a signal or a timeout stops a waiting query', async () => {
        const controller = new AbortController();
        const reason = new Error('enough');
        const read = async (options) => {
            for await (const response of client.query({ boundary: 'bank', follow: true }, options)) {
                if (response.type === 'contextPosition')
                    setTimeout(() => controller.abort(reason), 20);
            }
        };
        await expect(read({ signal: controller.signal })).rejects.toBe(reason);
        await expect(read({ signal: controller.signal })).rejects.toBe(reason);
        await expect(read({ timeoutMs: 100 })).rejects.toMatchObject({ originalError: { code: grpc.status.DEADLINE_EXCEEDED } });
    });
    test('reports failures and invalid requests', async () => {
        await expect(client.query({ boundary: 'missing' }).next()).rejects.toMatchObject({
            boundary: 'missing', originalError: { code: grpc.status.NOT_FOUND }
        });
        expect(() => client.query({ boundary: '' })).toThrow('Boundary is required');
        await expect(client.previewView({ boundary: 'bank', definition: undefined })).rejects.toThrow('Definition is required');
        await expect(client.dryRunRule({ boundary: 'bank', definition: { bad: true } })).rejects.toMatchObject({
            originalError: { code: grpc.status.INVALID_ARGUMENT }
        });
        await expect(client.dryRunRule({ boundary: 'bank', definition: { slow: true } }, { timeoutMs: 100 })).rejects.toMatchObject({
            originalError: { code: grpc.status.DEADLINE_EXCEEDED }
        });
    });
    test('tries definitions and adopts a preview', async () => {
        const missingIndexes = [[{ jsonKey: 'day', valueType: 'TEXT' }]];
        expect(await client.dryRunRule({ boundary: 'bank', definition: { rule: 'r' }, limit: 3 })).toEqual({
            evaluated: 2, rejected: 1, violations: [{ position: { commitPosition: 1, preparePosition: 1 }, reason: 'no' }],
            unseenFields: ['event.x'], missingIndexes
        });
        expect(calls.dryRunRule).toEqual({ boundary: 'bank', definition: '{"rule":"r"}', limit: 3 });
        const reaction = await client.previewReaction({ boundary: 'bank', definition: {} });
        expect(reaction).toMatchObject({ due: 2, later: 4 });
        expect(reaction.requests).toEqual([
            { row: { a: 1 }, eventType: 'Charge', data: { b: 2 }, problem: '' }, { row: { a: 2 }, eventType: 'Charge', data: undefined, problem: 'why' }
        ]);
        const preview = await client.previewView({ boundary: 'bank', definition: { view: 'v' } });
        expect(preview).toMatchObject({ rows: [{ account: 'a' }], count: 3, failure: '', missingIndexes });
        await client.saveEventsV2({
            boundary: 'bank', events: [{ eventType: '$ViewDefined', data: { view: 'v' }, needsRule: true }, { eventType: 'Other', data: {} }],
            consistency: [preview.definitions]
        });
        expect(calls.save.consistency[0]).toMatchObject({
            query, position: { commit_position: '9007199254740993', prepare_position: '7' }
        });
        expect(calls.save.events.map((event) => event.needs_rule)).toEqual([true, false]);
    });
    test('names the new capabilities as the protocol does', () => {
        expect(src_1.ServerCapability.QUERY).toBe('SERVER_CAPABILITY_QUERY');
        expect(src_1.ServerCapability.DEFINITIONS).toBe('SERVER_CAPABILITY_DEFINITIONS');
    });
});
//# sourceMappingURL=query.test.js.map