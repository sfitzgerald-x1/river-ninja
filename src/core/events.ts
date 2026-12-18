// Tiny typed event bus. Owned by the captain.

export type Handler<T> = (payload: T) => void;

export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();
  private anyHandlers = new Set<(type: keyof E, payload: E[keyof E]) => void>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  /** Listen to every event (debug overlays, logging). */
  onAny(fn: (type: keyof E, payload: E[keyof E]) => void): () => void {
    this.anyHandlers.add(fn);
    return () => this.anyHandlers.delete(fn);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (set) for (const fn of set) (fn as Handler<E[K]>)(payload);
    for (const fn of this.anyHandlers) fn(type, payload);
  }

  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
  }
}
