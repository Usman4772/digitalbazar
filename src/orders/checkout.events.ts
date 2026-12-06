export const CHECKOUT_PLACED = 'checkout.placed';

export type CheckoutPlacedEvent = {
  checkoutId: string;
  customerId: string;
  total: number;
  businessOrders: { id: string; businessId: string; partnerId: string; total: number }[];
};
