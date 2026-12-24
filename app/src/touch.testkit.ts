/** Send a touch event with the fingers at these points (the test browser has no touch screen). */
export function touch(target: Element, type: string, ...points: number[][]) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) });
  target.dispatchEvent(e);
  return e;
}
