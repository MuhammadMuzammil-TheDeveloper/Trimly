// Barber screens in English or Urdu. The English sentence is the key, so anything not listed here
// is simply shown in English. Common words (booking, service, break) are written as people say them.
const UR = {
  // Tabs, header and menu
  Home: 'ہوم', Bookings: 'بکنگز', Schedule: 'شیڈول', Profile: 'پروفائل', Inbox: 'ان باکس',
  'BARBER PORTAL': 'باربر پورٹل', Menu: 'مینو',
  'All appointments': 'تمام اپائنٹمنٹس', 'Upcoming and completed': 'آنے والی اور مکمل',
  'Weekly hours': 'ہفتے کے اوقات', 'Your working days and times': 'آپ کے کام کے دن اور وقت',
  Statistics: 'اعداد و شمار', 'Earnings and weekly activity': 'کمائی اور ہفتے کا کام',
  Reviews: 'ریویوز', 'What customers say': 'کسٹمر کیا کہتے ہیں',
  'Chats with customers': 'کسٹمرز سے چیٹ',
  Notifications: 'نوٹیفکیشنز', 'Requests and updates': 'درخواستیں اور اپڈیٹس',

  // Dashboard
  'Good morning': 'صبح بخیر', 'Good afternoon': 'سلام', 'Good evening': 'شام بخیر',
  '{n} appointment today': 'آج {n} اپائنٹمنٹ', '{n} appointments today': 'آج {n} اپائنٹمنٹس',
  'On break until {time}': '{time} تک بریک پر', 'Off today': 'آج چھٹی ہے', Unavailable: 'دستیاب نہیں',
  'Working {from} to {to}': 'کام کا وقت {from} سے {to}',
  'Take a break': 'بریک لیں', 'Manage break': 'بریک دیکھیں',
  'Available for bookings': 'بکنگ کے لیے دستیاب', 'Not taking bookings': 'بکنگ بند ہے',
  'Only your salon owner can change this.': 'یہ صرف سیلون کا مالک بدل سکتا ہے۔',
  "Today's schedule": 'آج کا شیڈول', '{n} total': 'کل {n}',
  'No appointments today': 'آج کوئی اپائنٹمنٹ نہیں', 'Your schedule is currently empty.': 'آپ کا شیڈول ابھی خالی ہے۔',
  "Today's hours": 'آج کے اوقات', '{n} booked': '{n} بک ہیں',
  'You are off today.': 'آج آپ کی چھٹی ہے۔', 'No time slots for today.': 'آج کوئی ٹائم سلاٹ نہیں۔',
  Free: 'خالی', Booked: 'بک',
  "Today's appointments could not be loaded": 'آج کی اپائنٹمنٹس لوڈ نہیں ہو سکیں',
  'Try again': 'دوبارہ کوشش کریں', 'Not refreshed: {error}': 'اپڈیٹ نہیں ہوا: {error}', 'Could not refresh: {error}': 'ریفریش نہیں ہو سکا: {error}',
  'Not refreshed: {error}. Try again': 'اپڈیٹ نہیں ہوا: {error}۔ دوبارہ کوشش کریں',
  Expired: 'وقت ختم', 'Review request': 'درخواست دیکھیں', 'Service not available': 'سروس معلوم نہیں',
  Customer: 'کسٹمر', Appointment: 'اپائنٹمنٹ', SERVICE: 'سروس', TIME: 'وقت', 'New booking request': 'نئی بکنگ کی درخواست',

  // Statuses
  Pending: 'انتظار میں', 'Awaiting payment': 'ادائیگی کا انتظار', 'Awaiting customer': 'کسٹمر کا انتظار',
  'Reschedule requested': 'نیا وقت بھیجا گیا', Confirmed: 'کنفرم', 'In progress': 'جاری ہے', Completed: 'مکمل',
  Rejected: 'مسترد', Cancelled: 'منسوخ', Overdue: 'وقت گزر گیا',

  // Appointments list
  Appointments: 'اپائنٹمنٹس', 'Manage your client bookings': 'اپنے کسٹمرز کی بکنگز دیکھیں',
  Upcoming: 'آنے والی', 'Start Service': 'سروس شروع کریں', 'Continue Service': 'سروس جاری رکھیں', Details: 'تفصیل',
  'Off-peak request. Respond before {time}.': 'آف پیک درخواست۔ {time} سے پہلے جواب دیں۔',
  'the visit (1 hour earlier)': 'اپائنٹمنٹ سے 1 گھنٹہ پہلے',
  'Start it or mark a no-show. It is closed as a no-show after 3 hours.': 'سروس شروع کریں یا نو شو لگائیں۔ 3 گھنٹے بعد یہ خود نو شو ہو جائے گی۔',
  'Appointments could not be loaded': 'اپائنٹمنٹس لوڈ نہیں ہو سکیں',
  'No upcoming appointments': 'کوئی آنے والی اپائنٹمنٹ نہیں', 'No completed appointments yet': 'ابھی کوئی مکمل اپائنٹمنٹ نہیں',
  'New bookings from your clients will appear here.': 'کسٹمرز کی نئی بکنگز یہاں نظر آئیں گی۔',
  'Finished services will be listed here.': 'مکمل سروسز یہاں نظر آئیں گی۔',

  // Booking request
  'Booking Request': 'بکنگ کی درخواست', "Review the customer's booking details": 'کسٹمر کی بکنگ کی تفصیل دیکھیں',
  'Request Expired': 'درخواست کا وقت ختم', 'Respond before': 'اس سے پہلے جواب دیں', 'Time Remaining': 'باقی وقت',
  'Off-peak deposit received. Respond at least one hour before the visit.': 'آف پیک ڈپازٹ مل چکا ہے۔ اپائنٹمنٹ سے کم از کم 1 گھنٹہ پہلے جواب دیں۔',
  'Please review this request before the timer expires.': 'وقت ختم ہونے سے پہلے جواب دیں۔',
  'Booking Information': 'بکنگ کی معلومات', 'Customer Information': 'کسٹمر کی معلومات', 'Salon Information': 'سیلون کی معلومات',
  'Selected Services': 'منتخب سروسز', 'Payment Summary': 'ادائیگی', Status: 'حالت', Date: 'تاریخ',
  'Start Time': 'شروع کا وقت', 'End Time': 'ختم کا وقت', Duration: 'دورانیہ', 'Customer Name': 'کسٹمر کا نام',
  'Phone Number': 'فون نمبر', Branch: 'برانچ', Address: 'پتہ', 'Total Amount': 'کل رقم', 'Required Deposit': 'ڈپازٹ',
  'No services found.': 'کوئی سروس نہیں ملی۔', 'Reason if rejecting (shown to customer)': 'مسترد کرنے کی وجہ (کسٹمر کو دکھائی جائے گی)',
  'Accept Request': 'درخواست قبول کریں', 'Reject Request': 'درخواست مسترد کریں',
  'Loading booking details...': 'تفصیل لوڈ ہو رہی ہے...', 'Booking details not available.': 'بکنگ کی تفصیل دستیاب نہیں۔',
  'Try Again': 'دوبارہ کوشش کریں', Back: 'واپس',
  'The response deadline for this booking has passed.': 'جواب دینے کا وقت گزر چکا ہے۔', OK: 'ٹھیک ہے',
  'Reason required': 'وجہ لکھنا ضروری ہے', 'Enter at least three characters for the customer.': 'کسٹمر کے لیے کم از کم تین حروف لکھیں۔',
  'The deposit has already been taken.': 'ڈپازٹ پہلے ہی لیا جا چکا ہے۔',
  'The customer will be asked to pay the deposit.': 'کسٹمر سے ڈپازٹ مانگا جائے گا۔',
  'Reject booking?': 'بکنگ مسترد کریں؟', 'Accept booking?': 'بکنگ قبول کریں؟', Reject: 'مسترد کریں', Accept: 'قبول کریں',
  'Booking updated': 'بکنگ اپڈیٹ ہو گئی',
  'This appointment is confirmed.': 'یہ اپائنٹمنٹ کنفرم ہے۔', 'This service is in progress.': 'سروس جاری ہے۔',
  'This service is completed.': 'سروس مکمل ہو چکی ہے۔', 'This booking was cancelled.': 'یہ بکنگ منسوخ ہو چکی ہے۔',
  'This request was rejected.': 'یہ درخواست مسترد ہو چکی ہے۔', 'This request expired.': 'اس درخواست کا وقت ختم ہو چکا ہے۔',
  'The customer did not arrive.': 'کسٹمر نہیں آیا۔', 'Waiting for the customer to pay the deposit.': 'کسٹمر کے ڈپازٹ کا انتظار ہے۔',
  'Waiting for the customer to answer your new time.': 'نئے وقت پر کسٹمر کے جواب کا انتظار ہے۔',
  'This booking request is no longer pending.': 'اس درخواست پر اب جواب کی ضرورت نہیں۔',

  // Service screen
  'Service Details': 'سروس کی تفصیل', 'Checking service': 'سروس چیک ہو رہی ہے', 'Appointment status': 'اپائنٹمنٹ کی حالت',
  'Service in Progress': 'سروس جاری ہے', 'Ready to Start?': 'شروع کرنے کے لیے تیار؟',
  'Check the current appointment status below.': 'نیچے اپائنٹمنٹ کی حالت دیکھیں۔',
  'Complete the service when you are finished.': 'کام ختم ہونے پر سروس مکمل کریں۔',
  'Confirm that the customer is physically present before starting.': 'شروع کرنے سے پہلے تصدیق کریں کہ کسٹمر موجود ہے۔',
  'Customer Details': 'کسٹمر کی تفصیل', 'Booking Details': 'بکنگ کی تفصیل', Service: 'سروس',
  'Booking reference': 'بکنگ نمبر', Time: 'وقت', 'Checking appointment...': 'اپائنٹمنٹ چیک ہو رہی ہے...',
  'Balance: PKR {amount}': 'باقی رقم: PKR {amount}', 'Balance unavailable': 'باقی رقم معلوم نہیں',
  'Status: {status}': 'حالت: {status}', 'Start available at {time}': '{time} پر شروع کر سکتے ہیں',
  'Ready to start': 'شروع کرنے کے لیے تیار', 'Tick the box below to confirm the customer is here.': 'کسٹمر کی موجودگی کی تصدیق کے لیے نیچے ٹک کریں۔',
  Refresh: 'ریفریش', 'I confirm that the customer is present.': 'میں تصدیق کرتا ہوں کہ کسٹمر موجود ہے۔',
  'Complete Booking': 'بکنگ مکمل کریں', 'Service started': 'سروس شروع ہو گئی', 'Service completed': 'سروس مکمل ہو گئی',
  'Did the customer pay PKR {amount}?': 'کیا کسٹمر نے PKR {amount} دے دیے؟',
  'Confirm the remaining balance paid at the salon. Unpaid visits earn no loyalty points.': 'سیلون پر باقی رقم ملنے کی تصدیق کریں۔ رقم نہ ملنے پر کسٹمر کو پوائنٹس نہیں ملتے۔',
  'No, unpaid': 'نہیں ملی', 'Yes, paid': 'ہاں، مل گئی',
};

let language = 'en';
const listeners = new Set();

export const getLanguage = () => language;

export function setLanguage(next) {
  const value = next === 'ur' ? 'ur' : 'en';
  if (value === language) return;
  language = value;
  listeners.forEach(listener => listener(value));
}

export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(text, values) {
  const found = language === 'ur' && Object.prototype.hasOwnProperty.call(UR, text) ? UR[text] : text;
  return values ? found.replace(/\{(\w+)\}/g, (all, key) => (key in values ? String(values[key]) : all)) : found;
}
