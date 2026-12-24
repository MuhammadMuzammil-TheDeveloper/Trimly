// Bio and specialties a barber can edit (the server accepts a bio up to 500 characters and a list of words).
export const BIO_MAX = 500;
export const SPECIALTY_MAX = 30;
export const SPECIALTIES_LIMIT = 10;

// Adds one specialty to the list. Blank, repeated (any letter case) or too many are refused.
export function addSpecialty(list, text) {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return { error: 'Type a specialty first.' };
  if (value.length > SPECIALTY_MAX) return { error: `Keep it under ${SPECIALTY_MAX + 1} characters.` };
  if (list.some(item => item.toLowerCase() === value.toLowerCase())) return { error: 'That specialty is already added.' };
  if (list.length >= SPECIALTIES_LIMIT) return { error: `You can add up to ${SPECIALTIES_LIMIT} specialties.` };
  return { list: [...list, value] };
}

// The body sent to PUT /api/barber/profile, or an error for the form.
export function profileBody(bio, specialties) {
  const text = String(bio ?? '').trim();
  if (text.length > BIO_MAX) return { error: `The bio can be up to ${BIO_MAX} characters.` };
  if (!Array.isArray(specialties) || specialties.some(item => typeof item !== 'string' || !item.trim())) {
    return { error: 'Check the specialties.' };
  }
  return { body: { bio: text, specialties: specialties.map(item => item.trim()) } };
}

export const sameProfile = (profile, bio, specialties) =>
  String(profile?.bio ?? '').trim() === String(bio ?? '').trim() &&
  JSON.stringify(profile?.specialties ?? []) === JSON.stringify(specialties);
