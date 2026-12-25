// Forms with unsaved work that opening a notice would close, by what is about to open. Both destinations are
// reached through navigation params, and React Navigation sends no beforeRemove event for that. So whoever
// is about to navigate asks here first, and the form itself puts the question to the user.
//   rewards  goes back to the first profile screen and closes the profile form
//   review   shows Past bookings and closes an open review, cancellation or queue panel
const forms = {};

export const holdEdits = (ask, opening = 'rewards') => {
  forms[opening] = ask;
  return () => { if (forms[opening] === ask) delete forms[opening]; };
};

export const askToLeave = (leave, opening = 'rewards') => (forms[opening] ? forms[opening](leave) : leave());

// For a form whose request is still on its way: there is nothing to choose yet.
export const STILL_SAVING = ['Your last change is still being saved',
  'Open the notification again from your inbox when it has finished.'];
