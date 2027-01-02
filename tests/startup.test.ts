import {spawnSync} from 'child_process';
import * as path from 'path';

// A separate process, because the failure was an unhandled rejection that ends it.
describe('the connection check at startup', () => {
    const run = (script: string) => spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', `
        const {EventStoreClient, AdminClient} = require('./src');
        const logger = {debug() {}, info() {}, warn() {}, error: message => console.log(message)};
        const options = {host: '127.0.0.1', port: 1, logger, enableLogging: true};
        ${script}
    `], {cwd: path.join(__dirname, '..'), env: {...process.env, NODE_ENV: 'production'}, encoding: 'utf8', timeout: 20000});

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
