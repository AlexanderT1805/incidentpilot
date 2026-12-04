export function formatDeliveryDate(startsAt) {
  if (startsAt == null) return 'Pickup · no delivery date';
  return new Date(startsAt.trim()).toISOString().slice(0, 10);
}
