// The demo card form used before an off-peak request is sent. Nothing here is sent to a server:
// the deposit is recorded by the backend as a simulated payment.
export const formatCardNumber = value => value.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim();
export const formatExpiry = value => {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
};
export const formatCvv = value => value.replace(/\D/g, '').slice(0, 4);

// Returns an object of messages by field; empty means the form is fine.
export function validateCard({ cardholder, cardNumber, expiry, cvv }, now = new Date()) {
  const errors = {};
  if (!/^[a-zA-Z ]+$/.test(String(cardholder ?? '').trim())) errors.cardholder = 'Enter the name as shown on the card.';
  if (String(cardNumber ?? '').replace(/\s/g, '').length !== 16) errors.cardNumber = 'Enter a 16 digit card number.';
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry ?? '')) errors.expiry = 'Use MM/YY.';
  else {
    const [month, year] = expiry.split('/').map(Number);
    if (new Date(2000 + year, month) <= new Date(now.getFullYear(), now.getMonth())) errors.expiry = 'Card has expired.';
  }
  if (!/^\d{3,4}$/.test(cvv ?? '')) errors.cvv = 'Enter 3 or 4 digits.';
  return errors;
}
