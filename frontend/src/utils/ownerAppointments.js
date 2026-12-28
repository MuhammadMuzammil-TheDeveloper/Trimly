export const getCustomerName = (item) =>
  item?.customer?.name || item?.customerName || 'Customer';

export const getBarberName = (item) =>
  item?.barber?.name || item?.barberName || 'Barber not assigned';

export const getServiceName = (item) => {
  if (item?.serviceName) return item.serviceName;

  if (Array.isArray(item?.services)) {
    return item.services
      .map((service) => service.name || service.title)
      .filter(Boolean)
      .join(', ');
  }

  return 'Service details unavailable';
};

export const formatDate = (value, length = 'long') => {
  if (!value) return 'Date unavailable';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleDateString([], {
    weekday: length,
    day: 'numeric',
    month: length,
    year: 'numeric',
  });
};

export const formatTime = (value) => {
  if (!value) return 'Time unavailable';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
};
