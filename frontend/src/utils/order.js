// Tells which of two things in this app run happened first, without trusting the device clock.
let last = 0;
export const nextOrder = () => ++last;
