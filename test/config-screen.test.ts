import { describe, expect, it } from 'vitest';
import { AudioOutputError } from '../src/audio/player';
import { FakePlayer, flush, harness, KEYS, screenText, statusBar, type } from './app-harness';

function configScreen(options: Parameters<typeof harness>[0] = {}) {
  const h = harness(options);
  h.app.screen = 4;
  return h;
}

/** Moves the focus to a setting by its label. */
function focus(app: ReturnType<typeof harness>['app'], id: string) {
  type(app, KEYS.up.repeat(30));
  for (let i = 0; i < 30 && app.configScreen.focus !== id; i++) type(app, KEYS.down);
  expect(app.configScreen.focus).toBe(id);
}

describe('config screen', () => {
  it('walks through all 20 settings, box by box', () => {
    const { app } = configScreen();
    const seen = [app.configScreen.focus];
    for (let i = 0; i < 25; i++) {
      type(app, KEYS.down);
      if (seen.at(-1) !== app.configScreen.focus) seen.push(app.configScreen.focus);
    }
    expect(seen).toEqual(['output', 'rate', 'buffer', 'backend', 'tone', 'theme', 'palette', 'colours', 'follow', 'highlight', 'layout', 'notes', 'preview', 'release', 'step', 'songs', 'export', 'stems', 'autosave', 'kits']);
  });

  it('changes audio settings, saves them, and applies them with Enter', async () => {
    const reopened: number[] = [];
    const next = new FakePlayer('sox');
    const { app, savedConfigs } = configScreen({
      reopenAudio: async (audio) => {
        reopened.push(audio.bufferFrames);
        return next;
      },
      listDevices: async () => ['Speakers', 'Headphones'],
    });
    screenText(app); // drawing asks for the devices
    await flush();
    type(app, KEYS.right);
    expect(app.config.audio.device).toBe('Speakers');
    type(app, KEYS.right + KEYS.right);
    expect(app.config.audio.device).toBeNull();
    expect(screenText(app).join('\n')).toContain('‹ system default ›');
    focus(app, 'rate');
    type(app, KEYS.right);
    expect(app.config.audio.sampleRate).toBe(48000);
    focus(app, 'buffer');
    type(app, KEYS.left);
    expect(app.config.audio.bufferFrames).toBe(1024);
    expect(screenText(app).join('\n')).toContain('1024 frames · 21.3 ms');
    expect(statusBar(app)).toContain('Enter switches to the new audio settings');
    await flush();
    expect(savedConfigs.at(-1)!.audio).toMatchObject({ sampleRate: 48000, bufferFrames: 1024 });
    expect(app.configSaved).toBe(true);
    type(app, KEYS.enter);
    await flush();
    expect(reopened).toEqual([1024]);
    expect(app.audioOutput).toBe('sox');
    expect(screenText(app).join('\n')).toContain('Backend      sox ●');
  });

  it('says when the new audio settings fail, and plays nothing until they work', async () => {
    const { app } = configScreen({
      reopenAudio: async () => {
        throw new AudioOutputError('Could not open an audio output.\n  webaudio: busy');
      },
    });
    type(app, KEYS.enter);
    await flush();
    expect(app.audioOutput).toBeNull();
    expect(screenText(app)[2]).toContain('● NO AUDIO');
    expect(statusBar(app)).toContain('No audio: Could not open an audio output.');
    type(app, ' ');
    expect(app.playing).toBe(false);
  });

  it('plays an A-4 sine as the test tone', () => {
    const { app, player } = configScreen();
    focus(app, 'tone');
    type(app, KEYS.enter);
    expect(player.previews).toHaveLength(1);
    expect(player.previews[0]).toMatchObject({ note: 69, instrument: { kind: 'wave', name: 'test tone' } });
  });

  it('toggles follow, preview and stems, and changes the edit step, export format and autosave', async () => {
    const { app, savedConfigs } = configScreen();
    focus(app, 'follow');
    type(app, KEYS.enter);
    expect(app.follow).toBe(false);
    focus(app, 'preview');
    type(app, KEYS.right);
    expect(app.config.keyboard.preview).toBe(false);
    focus(app, 'step');
    type(app, KEYS.right.repeat(3));
    expect(app.pattern.step).toBe(4);
    expect(screenText(app)[0]).toBeTruthy();
    focus(app, 'export');
    type(app, KEYS.right.repeat(2));
    expect(app.config.files).toMatchObject({ exportRate: 48000, exportBits: 16 });
    expect(screenText(app).join('\n')).toContain('WAV · 48 kHz · 16-bit');
    focus(app, 'stems');
    type(app, KEYS.enter);
    focus(app, 'autosave');
    type(app, KEYS.left.repeat(5));
    expect(screenText(app).join('\n')).toContain('Autosave     off');
    await flush();
    expect(savedConfigs.at(-1)).toMatchObject({
      display: { follow: false },
      keyboard: { preview: false, editStep: 4 },
      files: { stems: true, autosaveMinutes: 0 },
    });
  });

  it('changes the songs folder through a prompt', () => {
    const { app } = configScreen();
    focus(app, 'songs');
    type(app, KEYS.enter + KEYS.clearLine + '~/tunes' + KEYS.enter);
    expect(app.config.files.songs).toBe('~/tunes');
    expect(app.songsFolder).toBe('/home/me/tunes');
  });

  it('explains settings that cannot change yet instead of changing them', () => {
    const { app } = configScreen();
    focus(app, 'theme');
    type(app, KEYS.right);
    expect(app.config.display.theme).toBe('night');
    expect(statusBar(app)).toContain('Dusk, Paper and 256-colour themes arrive with the polish phase');
    focus(app, 'highlight');
    type(app, KEYS.left);
    expect(statusBar(app)).toContain('press B on the Song screen');
  });

  it('shows the terminal’s colour and key support, and the highlight from rows per beat', () => {
    const { app } = configScreen({ trueColour: false });
    app.song.rowsPerBeat = 3;
    const text = screenText(app).join('\n');
    expect(text).toContain('256 colours ●');
    expect(text).toContain('not supported ●');
    expect(text).toContain('every 3 / 12 rows');
  });

  it('says when settings could not be saved', async () => {
    const { app } = configScreen({ saveConfig: async () => Promise.reject(new Error('read-only')) });
    focus(app, 'stems');
    type(app, KEYS.enter);
    await flush();
    expect(statusBar(app)).toContain('Could not save settings: read-only');
    expect(app.configSaved).toBe(false);
  });

  it('goes back to the Pattern screen with Escape', () => {
    const { app } = configScreen();
    type(app, KEYS.escape);
    expect(app.screen).toBe(0);
  });

  it('takes its starting values from the config', () => {
    const { app } = harness({ config: { ...harness().app.config, display: { theme: 'night', follow: false }, keyboard: { layout: 'qwerty', preview: true, editStep: 3 } } });
    expect(app.follow).toBe(false);
    expect(app.pattern.step).toBe(3);
  });
});
