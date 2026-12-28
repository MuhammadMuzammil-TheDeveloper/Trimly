import { useState } from 'react';
import { formatCardNumber, formatCvv, formatExpiry, validateCard } from '../utils/cardForm';

const empty = { cardholder: '', cardNumber: '', expiry: '', cvv: '' };
const formats = { cardNumber: formatCardNumber, expiry: formatExpiry, cvv: formatCvv };

// Demo values belong only to this mounted form. Submitters get a boolean, never a payload.
export default function usePaymentForm() {
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState({});

  const edit = key => input => {
    const value = formats[key] ? formats[key](input) : input;
    setValues(previous => ({ ...previous, [key]: value }));
    setErrors(previous => previous[key] ? { ...previous, [key]: undefined } : previous);
  };
  const clear = () => {
    setValues(empty);
    setErrors({});
  };
  const validate = () => {
    const issues = validateCard(values);
    setErrors(issues);
    return Object.keys(issues).length === 0;
  };
  return { values, errors, edit, clear, validate };
}
