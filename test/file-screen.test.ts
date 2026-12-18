import { describe, expect, it } from 'vitest';
import { serializeSong } from '../src/core/serialize';
import { FILE_ENTRIES } from '../src/tui/screens/file';
import { flush, harness, KEYS, screenText, statusBar, type } from './app-harness';

const F6 = '\x1b[17~';

function onFile(options: Parameters<typeof harness>[0] = {}) {
  const h = harness(options);
  type(h.app, F6);
  expect(h.app.screenName).toBe('File');
  return h;
}

/** Moves the cursor to an entry and presses Enter. */
function choose(app: ReturnType<typeof harness>['app'], id: string) {
  const at = FILE_ENTRIES.findIndex((e) => e.id === id);
  type(app, KEYS.home + KEYS.down.repeat(at) + KEYS.enter);
}

describe('the File screen', () => {
  it('lists the entries with their letters and Ctrl keys, and the file’s state', () => {
    const { app } = onFile();
    const text = screenText(app).join('\n');
    for (const label of ['New song', 'Open…', 'Save', 'Save as…', 'Export WAV…', 'Save and exit', 'Quit', 'Ctrl+O', 'Ctrl+S', 'Ctrl+E', 'Ctrl+Q']) expect(text).toContain(label);
    expect(text).toContain('/songs/tune.json');
    expect(text).toContain('all saved');
    expect(FILE_ENTRIES.every((e) => e.label.toLowerCase().includes(e.letter))).toBe(true);
    expect(new Set(FILE_ENTRIES.map((e) => e.letter)).size).toBe(FILE_ENTRIES.length);
  });

  it('saves with Save, or with S', async () => {
    const { app, files } = onFile();
    type(app, 'z'); // not an entry: nothing happens
    expect(files.text('/songs/tune.json')).toBe('');
    choose(app, 'save');
    await flush();
    expect(files.text('/songs/tune.json')).toBe(serializeSong(app.song));
    app.song.name = 'changed';
    app.dirty = true;
    type(app, 's');
    await flush();
    expect(files.text('/songs/tune.json')).toContain('"changed"');
    expect(app.dirty).toBe(false);
  });

  it('Save as asks for a name, starting from the current one', async () => {
    const { app, files } = onFile();
    type(app, 'a');
    expect(statusBar(app)).toContain('Save as  /songs/tune.json');
    type(app, KEYS.clearLine + '/songs/other' + KEYS.enter);
    await flush();
    expect(app.path).toBe('/songs/other.json');
    expect(files.text('/songs/other.json')).toContain('"version":1');
  });

  it('Open and Export WAV ask for a file, as Ctrl+O and Ctrl+E do', () => {
    const { app } = onFile();
    type(app, 'o');
    expect(statusBar(app)).toContain('Open ');
    type(app, KEYS.escape); // one call each: ESC then F6's sequence would read as Alt+F6
    type(app, F6 + 'e');
    expect(statusBar(app)).toContain('Export WAV');
  });

  it('New song starts over at once when everything is saved', () => {
    const { app } = onFile();
    app.song.name = 'old';
    choose(app, 'new');
    expect(app.song.name).toBe('untitled');
    expect(app.path).toBeNull();
    expect(app.screenName).toBe('Pattern');
    expect(statusBar(app)).toContain('New song');
  });

  it('asks for a second Enter before New song or Quit throws away unsaved changes', () => {
    const { app } = onFile();
    app.song.name = 'work';
    app.dirty = true;
    type(app, 'n');
    expect(app.song.name).toBe('work');
    expect(statusBar(app)).toContain('Press Enter again: starts a new song without saving');
    type(app, KEYS.enter);
    expect(app.song.name).toBe('untitled');

    app.dirty = true;
    type(app, F6);
    choose(app, 'quit');
    expect(app.quit).toBe(false);
    expect(statusBar(app)).toContain('Press Enter again: quits without saving');
    type(app, KEYS.enter);
    expect(app.quit).toBe(true);
  });

  it('forgets the question when anything else is pressed', () => {
    const { app } = onFile();
    app.dirty = true;
    choose(app, 'quit');
    type(app, KEYS.up + KEYS.down + KEYS.enter);
    expect(app.quit).toBe(false); // asked again
    type(app, KEYS.enter);
    expect(app.quit).toBe(true);
  });

  it('quits straight away when everything is saved', () => {
    const { app } = onFile();
    type(app, 'q');
    expect(app.quit).toBe(true);
  });

  it('Save and exit saves, then quits', async () => {
    const { app, files } = onFile();
    app.dirty = true;
    type(app, 'x');
    await flush();
    expect(files.text('/songs/tune.json')).toContain('"version":1');
    expect(app.quit).toBe(true);
  });

  it('Save and exit asks for a name for a new song, and quits only once it is saved', async () => {
    const { app, files } = onFile({ path: null });
    type(app, 'x');
    expect(app.quit).toBe(false);
    type(app, KEYS.clearLine + '/songs/first' + KEYS.enter);
    await flush();
    expect(files.text('/songs/first.json')).toContain('"version":1');
    expect(app.quit).toBe(true);
  });

  it('stays when saving fails', async () => {
    const { app } = onFile({ writeFile: async () => Promise.reject(Object.assign(new Error('nope'), { code: 'EACCES' })) });
    type(app, 'x');
    await flush();
    expect(app.quit).toBe(false);
    expect(statusBar(app)).toContain('Could not save: permission denied');
  });

  it('goes back to Pattern with Esc, and the Ctrl keys still work here', async () => {
    const { app, files } = onFile();
    app.dirty = true;
    type(app, KEYS.save);
    await flush();
    expect(files.text('/songs/tune.json')).not.toBe('');
    type(app, KEYS.escape);
    expect(app.screenName).toBe('Pattern');
  });

  it('is in the help', () => {
    const { app } = onFile();
    type(app, '?');
    expect(screenText(app).join('\n')).toContain('save and exit');
  });
});
