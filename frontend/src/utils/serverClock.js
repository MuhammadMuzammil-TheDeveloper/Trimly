// Hold timers are absolute server times. A phone clock that is a few seconds off would show a hold
// as already partly used, so countdowns read the server's clock, learned from each response's Date header.
let offset = 0;

export function noteServerDate(header) {
  const sent = Date.parse(header);
  // The header has whole-second resolution: the real time is up to a second later.
  if (Number.isFinite(sent)) offset = sent + 500 - Date.now();
}

export const serverNow = () => Date.now() + offset;
