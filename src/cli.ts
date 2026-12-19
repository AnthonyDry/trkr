#!/usr/bin/env node
import { exitOnClosedPipe, main } from './main';

exitOnClosedPipe(process.stdout);
process.exitCode = await main(process.argv.slice(2));
