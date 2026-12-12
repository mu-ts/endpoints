import { Constructable } from '../model/Constructable';
import { ObjectFactory } from '../model/ObjectFactory';

export class BasicObjectFactory implements ObjectFactory {
  private readonly instances: WeakMap<Constructable<unknown>, unknown> = new WeakMap();

  /**
   * Basic 'new' on a constructable class. Cached by constructor identity, not `.name`.
   *
   * @param constructable item.
   * @returns
   */
  public resolve<T>(constructable: Constructable<T>): T {
    const cached: unknown = this.instances.get(constructable);
    if (cached !== undefined) return cached as T;
    const created: T = new constructable();
    this.instances.set(constructable, created);
    return created;
  }
}
