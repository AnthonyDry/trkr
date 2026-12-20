// The UI side of the test instrument plugin: one instrument type.
export default {
  activate(host) {
    host.registerInstrument({
      id: 'sine',
      name: 'sine',
      description: 'A sine wave on one SIDE or both, fading out over RELEASE.',
      params: [
        { kind: 'number', id: 'level', name: 'level', min: 0, max: 64, default: 48 },
        { kind: 'number', id: 'release', name: 'release', min: 0, max: 64, default: 8 },
        { kind: 'choice', id: 'side', name: 'side', options: ['both', 'left', 'right'] },
      ],
    });
  },
};
