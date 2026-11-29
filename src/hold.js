// Hold: one switch that stops what the app does by itself, when something looks wrong and you
// want it to stop now (from the phone too). While it is on:
//   nothing starts by itself - backlog and hub backlog items, scheduled playbooks, GitHub
//                              triggers, nightly bug hunts, the assistant's checks, team handoffs
//   nothing lands by itself  - the landing train and autopilot neither push, open nor merge
//   nothing is said for you  - failing checks and reviews aren't sent to agents, and questions
//                              wait for you instead of being answered for you (Without you)
// Agents already running keep working, and whatever you do by hand still works. Released, each
// goes on where it was. Set by you only; kept with the state, so a restart keeps it.
import { EventEmitter } from 'node:events';

export const holdEvents = new EventEmitter();
let state = { on: false, at: null };
let store = null;

/** Whether things are held now. */
export const held = () => state.on;

export const holdView = () => ({ on: state.on, at: state.at });

/** Read from (and later kept in) the store. */
export function initHold(s) {
  store = s;
  state = s.data.hold ??= { on: false, at: null };
}

export function setHold(on) {
  on = Boolean(on);
  if (on === state.on) return holdView();
  Object.assign(state, { on, at: new Date().toISOString() });
  store?.save();
  holdEvents.emit('change', holdView());
  return holdView();
}
