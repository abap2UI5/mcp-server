/*
 * with-parent - preloaded into the backend child (`node --import`, by
 * startBackend): the backend ends with the server that started it, however
 * that server ended.
 *
 * The server's shutdown stops the backend - when it gets to run. A client
 * that gives the server a moment and then sends SIGKILL (or an out-of-memory
 * kill, or Task Manager) ends it without one, and the backend went on holding
 * the port: every start of the next session failed with "in use by another
 * process", and nothing in that session could stop it. The stdin pipe the
 * server holds closes with the process whatever ended it, so its end is the
 * signal.
 *
 * Watched from a worker thread: an app in an endless loop holds the main
 * thread, and a wedged backend is exactly when a person kills the client by
 * hand. The worker takes none of this process' node options (a --import of
 * this file would recurse), and it is unref'd: it never keeps the backend
 * alive.
 */
import { Worker, isMainThread } from 'node:worker_threads';

const WATCH = `
const net = require('node:net');
const end = () => process.kill(process.pid, 'SIGKILL');
new net.Socket({ fd: 0, readable: true, writable: false }).on('error', end).on('close', end).resume();
`;

if (isMainThread) new Worker(WATCH, { eval: true, execArgv: [], env: {} }).unref();
