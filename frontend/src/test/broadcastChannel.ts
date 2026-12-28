/**
 * A `BroadcastChannel` between the "tabs" of one test: two providers, or a provider and a channel
 * of the test's own. jsdom has none, and the one of Node.js keeps the process alive. As in a
 * browser, everyone with the same name gets a copy except the object it was sent through; unlike
 * there, at once. Wrap what sends in `act()`.
 */
const channels = new Set<FakeBroadcastChannel>();

class FakeBroadcastChannel {
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(readonly name: string) {
    channels.add(this);
  }

  postMessage(message: unknown): void {
    if (!channels.has(this)) throw new DOMException("The channel is closed", "InvalidStateError");
    for (const other of [...channels]) {
      if (other === this || other.name !== this.name) continue;
      other.onmessage?.({ data: structuredClone(message) } as MessageEvent);
    }
  }

  close(): void {
    channels.delete(this);
  }
}

export function installBroadcastChannel(): void {
  globalThis.BroadcastChannel = FakeBroadcastChannel as unknown as typeof BroadcastChannel;
}

export const resetBroadcastChannels = () => channels.clear();
