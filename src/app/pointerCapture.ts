// v2.0.1 R2 (敵対的レビュー M-33): taking or giving back the pointer can throw (a pointer that is
// already gone, a touch that was cancelled, an event made by a script). Callers that require capture can cancel cleanly.

export function capturePointer(element: Element, pointerId: number): boolean {
  try {
    element.setPointerCapture(pointerId);
    return true;
  } catch {
    return false;
  }
}

export function releasePointer(element: Element, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  } catch {
    // Already released.
  }
}
