/**
 * What the app asks of the Samsung store package that opened it.
 *
 * Only a page inside that package gets Samsung's own TV functions, so the app
 * runs in a frame there and passes these on (samsung/app/index.html). In a
 * normal browser nobody answers.
 */
type TvRequest = { riftnTv: 'ready' } | { riftnTv: 'exit' } | { riftnTv: 'holdScreen'; on: boolean };

function ask(request: TvRequest): void {
  // A packaged page has no web address to name as the receiver.
  if (window.parent !== window) window.parent.postMessage(request, '*');
}

/** The app is on screen, so the package can take its loading picture away. */
export function appReady(): void {
  ask({ riftnTv: 'ready' });
}

export function closeApp(): void {
  ask({ riftnTv: 'exit' });
}

/** Keeps the TV from starting its screen saver over a playing video. */
export function holdScreen(on: boolean): void {
  ask({ riftnTv: 'holdScreen', on });
}
