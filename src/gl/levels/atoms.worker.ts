import { arrange } from './atoms';

self.onmessage = (event: MessageEvent<boolean>) => {
  const atoms = arrange(event.data);
  self.postMessage(atoms, {
    transfer: [atoms.position.buffer, atoms.kind.buffer, atoms.bonds.buffer],
  });
};
