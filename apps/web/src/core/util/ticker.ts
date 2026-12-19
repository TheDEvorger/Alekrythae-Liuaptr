/**
 * Interval that keeps ticking in background tabs. Browsers clamp main-thread
 * timers in hidden tabs to >= 1s; dedicated-worker timers are not clamped as
 * aggressively, which keeps lesson recordings smooth while the teacher works
 * in another window.
 */
export function startTicker(intervalMs: number, onTick: () => void): () => void {
  try {
    const source =
      'let id;onmessage=e=>{clearInterval(id);if(e.data>0)id=setInterval(()=>postMessage(0),e.data)}';
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = () => onTick();
    worker.postMessage(intervalMs);
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
    return () => worker.terminate();
  } catch {
    const id = setInterval(onTick, intervalMs);
    return () => clearInterval(id);
  }
}
