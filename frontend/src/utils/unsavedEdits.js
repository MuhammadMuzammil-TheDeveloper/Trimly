// Forms with unsaved work that opening a notice would close, by what is about to open. The destinations are
// reached through navigation params, and React Navigation sends no beforeRemove event for that. So whoever
// is about to navigate asks here first, and the form itself puts the question to the user.
//   rewards       goes back to the first profile screen and closes the profile form
//   review        shows Past bookings and closes an open review, cancellation or queue panel
//   ownerReviews  may switch the owner's salon, which discards forms opened for another one. On an account
//                 that is also a customer, an open customer panel would stay on top, so it is asked as well.
const forms = {};
const alsoAsks = { ownerReviews: ['review'] };

export const holdEdits = (ask, opening = 'rewards') => {
  const held = forms[opening] ??= new Set();
  held.add(ask);
  return () => { held.delete(ask); };
};

// Each form that agrees passes the question on to the next.
export const askToLeave = (leave, opening = 'rewards') => {
  const held = [...(alsoAsks[opening] ?? []), opening].flatMap(kind => [...(forms[kind] ?? [])]);
  held.reduce((next, ask) => () => ask(next), leave)();
};

// For a form whose request is still on its way: there is nothing to choose yet.
export const STILL_SAVING = ['Your last change is still being saved',
  'Open the notification again from your inbox when it has finished.'];
