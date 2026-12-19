import { defineConfig } from 'tsup';

export default defineConfig({
  // The audio worker and the worklet processor run in their own threads, so
  // they are separate files next to the CLI bundle.
  entry: {
    cli: 'src/cli.ts',
    'audio-worker': 'src/audio/worker.ts',
    'ring-processor': 'src/audio/ring-processor.ts',
  },
  format: 'esm',
  target: 'node24',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  splitting: false,
  sourcemap: false,
});
