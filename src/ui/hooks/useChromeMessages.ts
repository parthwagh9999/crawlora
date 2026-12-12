import { useEffect } from 'react';
import type { NexoraMessage } from '@/types';

export function useChromeMessages(handler: (message: NexoraMessage) => void): void {
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
      return;
    }

    const listener = (message: unknown) => {
      if (message && typeof message === 'object' && 'type' in message) {
        const msg = message as NexoraMessage;
        if (typeof msg.type === 'string' && msg.type.startsWith('NEXORA_')) {
          handler(msg);
        }
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [handler]);
}
