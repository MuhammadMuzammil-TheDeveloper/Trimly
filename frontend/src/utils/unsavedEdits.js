// The open form with unsaved changes, if any. Opening Rewards goes back to the first profile screen
// through navigation params, and React Navigation sends no beforeRemove event for that. So whoever
// is about to navigate asks here first, and the form itself puts the question to the user.
let form = null;

export const holdEdits = ask => {
  form = ask;
  return () => { if (form === ask) form = null; };
};

export const askToLeave = leave => (form ? form(leave) : leave());
