import { FUEL } from '../core/params.ts';

/**
 * Fuel model. Idling always costs something, throttle costs more, and lugging
 * the engine under load (wheelspin, long climbs) costs the most.
 * Returns units per second.
 */
export function burnRate(throttle: number, load: number, economy: number): number {
  return (FUEL.idleBurn + throttle * FUEL.throttleBurn + load * FUEL.loadBurn) * economy;
}
