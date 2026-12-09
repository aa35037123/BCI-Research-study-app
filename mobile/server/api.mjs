import { createServer } from 'node:http';
import { handle } from './handler.mjs';

createServer(handle).listen(Number(process.env.PORT || 8083), process.env.HOST || '127.0.0.1');
