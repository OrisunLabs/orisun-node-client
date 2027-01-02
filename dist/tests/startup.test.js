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
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
// A separate process, because the failure was an unhandled rejection that ends it.
describe('the connection check at startup', () => {
    const run = (script) => (0, child_process_1.spawnSync)(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', `
        const {EventStoreClient, AdminClient} = require('./src');
        const logger = {debug() {}, info() {}, warn() {}, error: message => console.log(message)};
        const options = {host: '127.0.0.1', port: 1, logger, enableLogging: true};
        ${script}
    `], { cwd: path.join(__dirname, '..'), env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8', timeout: 20000 });
    test.each(['EventStoreClient', 'AdminClient'])('%s logs that the server is unreachable and stays usable', name => {
        const result = run(`
            const client = new ${name}(options);
            setTimeout(async () => { console.log('healthy', await client.healthCheck()); client.close(); }, 1000);
        `);
        expect(result.stderr).toBe('');
        expect(result.stdout).toContain('Initial health check failed');
        expect(result.stdout).toContain('healthy false');
        expect(result.status).toBe(0);
    }, 30000);
    test.each(['EventStoreClient', 'AdminClient'])('%s can be closed during the check', name => {
        const result = run(`
            const client = new ${name}(options);
            setImmediate(() => client.close());
        `);
        expect(result.stderr).toBe('');
        expect(result.stdout).not.toContain('Initial health check');
        expect(result.status).toBe(0);
    }, 30000);
});
//# sourceMappingURL=startup.test.js.map