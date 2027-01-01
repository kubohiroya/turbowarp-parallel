import type {Tasks} from '../../src/tasks/context.js';
import {exposeTasks} from '../../src/worker-kit.js';

/** Looks like a Worker but runs the tasks in this thread. */
export function nodeless(tasks: Tasks) {
  const {port1, port2} = new MessageChannel();
  exposeTasks(tasks, port2);
  const events = new EventTarget();
  port1.addEventListener('message', (event) => events.dispatchEvent(new MessageEvent('message', {data: (event as MessageEvent).data})));
  port1.start();
  return Object.assign(events, {
    ended: false,
    postMessage: (message: unknown, transfer: Transferable[] = []) => port1.postMessage(message, transfer),
    terminate() {
      this.ended = true;
      port1.close();
    }
  });
}
