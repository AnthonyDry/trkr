// Only workers in this Node process can receive these requests. Negotiate
// before opening so a late worker cannot open a second, orphaned window.
import { randomUUID } from 'node:crypto';
import { clearTimeout, setTimeout } from 'node:timers';
import { BroadcastChannel } from 'node:worker_threads';

const channelName = 'termtrkr.virtual.au';

export function requestEditor(slot, id, signal, state) {
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(channelName);
    const token = randomUUID();
    const send = (type) => channel.postMessage({ token, type, slot, id, state: type === 'open' ? state : undefined });
    const timer = setTimeout(() => finish({}), 500);
    function cancel() {
      send('cancel');
      finish({ error: 'Editor cancelled' });
    }
    function finish({ error, state }) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      channel.close();
      if (error) reject(new Error(error));
      else resolve(state);
    }
    channel.onmessage = ({ data }) => {
      if (data.token !== token) return;
      if (data.type === 'ready') {
        clearTimeout(timer);
        send('open');
      } else if (data.type === 'done') finish(data);
    };
    signal.addEventListener('abort', cancel, { once: true });
    send('find');
  });
}

export function serveEditors(tracks) {
  const channel = new BroadcastChannel(channelName);
  channel.unref();
  channel.onmessage = ({ data: { type, token, slot, id, state } }) => {
    const reply = (result) => channel.postMessage({ token, type: 'done', ...result });
    if (type === 'cancel') {
      for (const track of tracks.values()) if (track.editor?.token === token) track.close();
      return;
    }
    if (type !== 'find' && type !== 'open') return;
    const track = [...tracks.values()].find((t) => t.slot === slot && t.id === id && t.ready && !t.closed && !t.editor);
    if (!track) return reply({});
    if (type === 'find') return channel.postMessage({ type: 'ready', token });
    if (track.state !== state) return reply({});
    track.editor = { token, reply };
    track.worker.postMessage('edit');
  };
}
