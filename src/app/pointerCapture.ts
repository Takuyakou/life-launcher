// v2.0.1 R2 (敵対的レビュー M-33): taking or giving back the pointer can throw (a pointer that is
// already gone, a touch that was cancelled, an event made by a script). A drag then simply goes on
// without the capture instead of stopping with an error.

export function capturePointer(element: Element, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // The pointer is no longer active; the drag works without the capture.
  }
}

export function releasePointer(element: Element, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  } catch {
    // Already released.
  }
}
